// BUDALA — Mekân etkileşimleri (FAZ 7 sonrası, kart destelerinden ayrı)
// Veri: data/locations.json. Yolcu bir özel mekânda (landmark) yürüyüşünü bitirince o mekânın etkileşimi açılır.
// Seçimler kalıcı iz bırakır: karakter tutumu (durum + güven), bayraklar ve Yolculuk Defteri izi PlayerState.story'de durur.
// Bu sonuçlar sonra başka yerlerde "karşılaşma" olarak geri döner (ör. kasabada kaledeki yaşlı adam) ve kartlara seçenek ekleyebilir.
//
// state.locationVisit (kayda girer): { playerIndex, nodeId, interactionId, used: [seçenek], stage: 'secim'|'sonuc', result }
// Diyalog (2026-12-05): bir seçenek "sonraki" ile başka bir etkileşime (konuşmanın bir sonraki adımına) geçer.
//   Etkileşimdeki "konusan" karakter adı balonda görünür; seçenekte "soz": true ise etiket yolcunun ağzından söylenir.
//   visit.seen: { etkileşim: [kullanılan seçenekler] } — konuşmadan ana seçeneklere dönünce kullanılanlar gizli kalır.
// Yolcular (VARSAYILAN): düz yol kutusunda yürüyüşü bitirince gezgin biri çıkabilir (data.yolcular, her biri bir kez).
// Geçiş olayları (VARSAYILAN): üzerinden geçilen şans/tüccar/yönelim kutusunda küçük olay (data.gecis), kart açılmaz.
// player.story (kayda girer):        { flags: {ad: true}, npc: {id: {durum, guven}}, done: {etkileşim: true}, used: {etkileşim: [seçenek]}, log: [...] }

import { Errands } from './Errands.js';
import { Quests } from './Quests.js';
import { AlignmentPerks } from './AlignmentPerks.js';
import { GameConfig } from '../core/GameConfig.js';
import { CardEffectApplier } from './CardEffectApplier.js';
import { MovementEngine } from './MovementEngine.js';
import { Duel } from './Duel.js';
import { MiniGames } from './MiniGames.js';
import { itemBonus, spendFor } from './CardRequirements.js';

export const LocationStage = Object.freeze({ CHOOSE: 'secim', RESULT: 'sonuc' });
const SETTLEMENTS = new Set(['village', 'town', 'bigtown']);
// (FAZ 11.5) Düello elleri: seçenek olarak görünür (anahtarlar A/B/C)
const DUEL_OPTIONS = Object.freeze([
  { id: 'duel_saldir', etiket: 'Saldır', not: "Bekle'yi yener" },
  { id: 'duel_savus', etiket: 'Savuş', not: "Saldır'ı yener" },
  { id: 'duel_bekle', etiket: 'Bekle', not: "Savuş'u yener" }
]);
const DUEL_WORD = Object.freeze({ saldir: 'saldırdı', savus: 'savuştu', bekle: 'bekledi' });

export class LocationEvents {
  #graph;
  #data;
  #rng;
  #applier;

  constructor(graph, data, rng = Math.random, applier = null) {
    this.#applier = applier ?? new CardEffectApplier({ rng });
    this.#graph = graph;
    this.#data = data ?? { mekanlar: {}, etkilesimler: {}, karsilasmalar: [] };
    this.#rng = rng;
  }

  // Bir konuşmanın (sonraki zinciriyle) başlattığı görevler
  #questsOf(id, seen = new Set()) {
    if (seen.has(id)) return [];
    seen.add(id);
    const out = [];
    for (const o of this.interaction(id)?.secenekler ?? []) {
      for (const g of [].concat(o.gorev ?? [])) if (g.islem === 'baslat') out.push(g.id);
      if (o.sonraki) out.push(...this.#questsOf(o.sonraki, seen));
    }
    return out;
  }

  // (kullanıcı, 2026-12-06) Bir görevi bir kişi yapar: başka bir yolcu bu konuşmanın görevini almışsa (sürüyor ya da bitti)
  // görevi başlatan karşılaşma ötekine çıkmaz. Bırakılan görev yeniden açılır.
  claimedByOther(state, player, id) {
    const quests = this.#questsOf(id);
    if (!quests.length || !state?.players) return false;
    // (kullanıcı, 2026-12-06) Bir görev bitmeden yeni görev açılmaz (çiftte ikisinin görevleri ortak)
    if (Quests.active(player).length) return true;
    return state.players.some((p) => p !== player
      && quests.some((q) => { const rec = Quests.all(p)[q]; return rec && rec.durum !== 'birakildi'; }));
  }

  // Birlikte yürüyenler (çift) ya da yalnız kendisi
  #party(state, player) {
    return GameConfig.modes[state?.modeId]?.together ? state.players : [player];
  }

  // (kullanıcı, 2026-12-06) Görev sürerken yalnız görevin kendi konuşmaları ve mekân olayları: karşılaşma, sokak olayı, yolcu yok
  #questBusy(state, player) {
    return this.#party(state, player).some((p) => Quests.active(p).length > 0);
  }

  static story(player) {
    player.story ??= {};
    const s = player.story;
    s.flags ??= {}; s.npc ??= {}; s.done ??= {}; s.used ??= {}; s.log ??= [];
    return s;
  }

  interaction(id) {
    return this.#data.etkilesimler?.[id] ?? null;
  }

  characterName(id) {
    return this.#data.karakterler?.[id]?.ad ?? id;
  }

  // Yürüyüş bitince: özel mekâna vardıysa ya da kasabada bir karşılaşma çıkarsa ziyaret açılır
  onArrive(state) {
    const move = state.move;
    const player = state.currentPlayer;
    if (!move || !move.trail.length || player.finished || state.locationVisit) return null;
    const nodeId = player.position.nodeId ? this.#graph.canonicalId(player.position.nodeId) : null;
    if (!nodeId) return this.#questBusy(state, player) ? null : this.#roadEvent(state, player);
    const node = this.#graph.getNode(nodeId);
    const story = LocationEvents.story(player);
    let interactionId = null;
    const place = this.#data.mekanlar?.[nodeId];
    if (place) {
      const first = place.giris;
      const repeat = this.#data.tekrarGiris?.[nodeId];
      interactionId = story.done[first] && repeat ? repeat : first;
      if (story.done[interactionId] && this.interaction(interactionId)?.tekrar !== 'her_zaman') interactionId = null;
      // (FAZ 11.5) Etkileşimin kendi koşulu (ör. eve dönüş ancak bir bitişe varınca ya da bir görev bitince açılır)
      if (interactionId && !this.#meets(player, this.interaction(interactionId)?.kosul, this.#party(state, player))) interactionId = null;
    } else if (SETTLEMENTS.has(node.kind) || (this.#data.karsilasmalar ?? []).some((e) => e.yer === nodeId)) {
      // Köy/kasaba ya da kendine özel karşılaşması olan bir kavşak (ör. Taşoluk Tepesi'nde Rıfat Bey)
      interactionId = this.#questBusy(state, player) ? null : this.#pickEncounter(state, player, node);
    }
    if (!interactionId) return null;
    interactionId = this.#banditCheck(state, player, interactionId);
    state.locationVisit = { playerIndex: player.index, nodeId, interactionId, used: [], stage: LocationStage.CHOOSE, result: null };
    state.addLog('mekan', { yer: nodeId, etkilesim: interactionId });
    return state.locationVisit;
  }

  // Dışarıdan açılan konuşma (ör. emaneti bekleyen kişi). Ziyaret varsa açılmaz.
  openVisit(state, playerIndex, interactionId, nodeId = null) {
    if (state.locationVisit || !this.interaction(interactionId)) return null;
    state.locationVisit = { playerIndex, nodeId, interactionId, used: [], stage: LocationStage.CHOOSE, result: null };
    state.addLog('mekan', { yer: nodeId, etkilesim: interactionId });
    return state.locationVisit;
  }

  // Yol olayı (ör. Kapkaççılar Yolu): yolun bir kutusunda yürüyüşü bitirince olasılıkla açılır
  #roadEvent(state, player) {
    const ev = this.#data.yollar?.[player.position.roadCode];
    if (!ev) return this.#wanderer(state, player);
    const story = LocationEvents.story(player);
    if (ev.bayrakVarsaYok && story.flags[ev.bayrakVarsaYok]) return null; // ör. kapkaççılarla dost olan
    let id = ev.etkilesim;
    let chance = ev.olasilik ?? 1;
    if (ev.havuz) {
      // Şehrin iç sokağı (Harita 2.4): düz kutuda durunca, görülmemiş olaylardan biri (kutu kartıyla üst üste binmesin)
      const tile = this.#graph.getTile(MovementEngine.pointIdOf(this.#graph, player.position));
      if (tile && tile.type !== 'plain') return null;
      const open = ev.havuz.filter((x) => this.interaction(x) && !story.done[x] && this.#meets(player, this.interaction(x).kosul)
        && !this.claimedByOther(state, player, x));
      if (!open.length) return ev.yolOlayi ? this.#wanderer(state, player) : null; // (FAZ 11.5) yolun olayları bitti: gezginler sürer
      chance = ev.olasilikAyari ? ev.olasilikAyari.split('.').reduce((o, key) => o?.[key], GameConfig) ?? chance : chance;
      if (this.#rng() >= chance) return ev.yolOlayi ? this.#wanderer(state, player) : null;
      // Yolun kendine özgü olayı (havuzun ilki) önce gelir, sonra bölgenin ortak yolcuları
      id = ev.yolOlayi && open.includes(ev.havuz[0]) ? ev.havuz[0] : open[Math.floor(this.#rng() * open.length) % open.length];
    } else if (this.#rng() >= chance) return null;
    id = this.#banditCheck(state, player, id);
    state.locationVisit = { playerIndex: player.index, nodeId: null, roadCode: player.position.roadCode, interactionId: id,
      used: [], stage: LocationStage.CHOOSE, result: null };
    state.addLog('yol_olayi', { yol: player.position.roadCode, etkilesim: id });
    return state.locationVisit;
  }

  // (FAZ 11.9) Gazinin tüfeği: yolcunun ya da yanındakinin bohçasında tüfek varsa çete yolu kesmez, kaçar
  #banditCheck(state, player, id) {
    const b = GameConfig.bandits;
    if (!b?.interactions.includes(id) || !this.interaction(b.scared)) return id;
    return this.#party(state, player).some((p) => p.bundle.hasItem('tufek')) ? b.scared : id;
  }

  // Yolda gezgin biri: yalnız düz kutuda (özel kutunun kartı varken araya girmez)
  #wanderer(state, player) {
    const tile = this.#graph.getTile(MovementEngine.pointIdOf(this.#graph, player.position));
    if (tile && tile.type !== 'plain') return null;
    const road = this.#graph.getRoad(player.position.roadCode);
    const story = LocationEvents.story(player);
    for (const w of this.#data.yolcular ?? []) {
      if (story.done[w.id]) continue;
      if (w.bolge && !w.bolge.includes(road?.region)) continue;
      if (!this.#meets(player, w.kosul) || this.claimedByOther(state, player, w.id)) continue;
      if (this.#rng() < (w.olasilik ?? 0.1)) {
        state.locationVisit = { playerIndex: player.index, nodeId: null, roadCode: player.position.roadCode, interactionId: w.id,
          used: [], stage: LocationStage.CHOOSE, result: null };
        state.addLog('yolcu', { yol: player.position.roadCode, etkilesim: w.id });
        return state.locationVisit;
      }
    }
    return null;
  }

  // Üzerinden geçilen özel kutular: küçük olay. Dönen: { metin, changes } | null
  onPass(state) {
    const move = state.move;
    const data = this.#data.gecis;
    const player = state.currentPlayer;
    if (!move || !data || move.trail.length < 2 || player.finished) return null;
    const cfg = GameConfig.passing;
    let count = 0;
    for (const id of move.trail.slice(0, -1)) {
      if (count >= cfg.maxPerWalk) break;
      const type = this.#graph.getTile(id)?.type;
      const list = data[type];
      if (!list?.length || this.#rng() >= cfg.chance) continue;
      const ev = list[Math.floor(this.#rng() * list.length) % list.length];
      const { changes } = this.#applier.applyResult({ metin: ev.metin, etkiler: ev.etkiler ?? [] }, player, { deckId: 'gecis', cardId: type });
      count++;
      state.addLog('gecis_olayi', { kutu: id });
      move.passing = { metin: ev.metin, changes };
    }
    return move.passing ?? null;
  }

  // Önce hikâyeye bağlı karşılaşmalar (sırayla, kendi olasılıklarıyla); sonra genel kasaba/köy olayları:
  // tek bir zar (GameConfig.encounters.settlementChance), uygunlar arasından rastgele biri. Her olay bir kez.
  #pickEncounter(state, player, node) {
    const story = LocationEvents.story(player);
    const free = (id) => !this.claimedByOther(state, player, id);
    // "yer": yalnız o düğümde (ör. Şile'deki veteriner); yoksa yer türüne göre
    const eligible = (this.#data.karsilasmalar ?? []).filter((e) => !story.done[e.id]
      && (e.yer ? e.yer === node.id : (e.yerTuru ?? []).includes(node.kind)) && this.#meets(player, e.kosul) && free(e.id));
    for (const e of eligible.filter((x) => !x.genel)) {
      if (this.#rng() < (e.olasilik ?? 1)) return e.id;
    }
    // (kullanıcı, 2026-12-06) Şehre ilk girişte mutlaka bir görev başlatan karşılaşma (hikâyeye bağlı olanlardan sonra)
    if (node.sehir && !story.flags.sehir_ilk_gorev && !Quests.active(player).length) {
      const first = GameConfig.city.firstQuests.filter((id) => this.interaction(id) && !story.done[id] && free(id));
      if (first.length) {
        story.flags.sehir_ilk_gorev = true;
        return first[Math.floor(this.#rng() * first.length) % first.length];
      }
    }
    const general = eligible.filter((x) => x.genel);
    if (!general.length || this.#rng() >= GameConfig.encounters.settlementChance) return null;
    return general[Math.floor(this.#rng() * general.length) % general.length].id;
  }

  // Koşul: { bayrak } | { karakter, durum } | { karakter, guvenEnAz } | { yonelim }
  #meets(player, kosul, party = [player]) {
    if (!kosul) return true;
    const story = LocationEvents.story(player);
    if (kosul.bayrak && !story.flags[kosul.bayrak]) return false;
    if (kosul.bayrakYok && story.flags[kosul.bayrakYok]) return false;
    if (kosul.bayrakHicbiri && kosul.bayrakHicbiri.some((b) => story.flags[b])) return false; // hiçbiri yoksa (ör. evcil hayvanı yok)
    if (kosul.bayrakBiri && !kosul.bayrakBiri.some((b) => story.flags[b])) return false;    // (FAZ 11.9.2) en az biri varsa
    if (kosul.gorevDegil && Quests.all(player)[kosul.gorevDegil]) return false;                // görev hiç başlamadıysa
    if (kosul.bayraklar && !kosul.bayraklar.every((b) => story.flags[b])) return false;      // hepsi varsa
    if (kosul.bayraklarDegil && kosul.bayraklarDegil.every((b) => story.flags[b])) return false; // hepsi birden değilse
    if (kosul.esya && !party.some((p) => p.bundle.hasItem(kosul.esya))) return false;      // bohçada (çiftte ikisinden birinde) şu eşya varsa
    if (kosul.esyaYok && party.some((p) => p.bundle.hasItem(kosul.esyaYok))) return false; // yoksa
    if (kosul.gorevBitti && Quests.all(player)[kosul.gorevBitti]?.durum !== 'bitti') return false;
    if (kosul.gorevYok && Quests.active(player).length) return false;
    if (kosul.cift && party.length < 2) return false;                     // çift modda, yanında yol arkadaşı varken
    if (kosul.evAcik && !party.some((p) => LocationEvents.homeOpen(p))) return false;   // elinde süren görev yoksa (bir görev bitmeden yenisi açılmaz)
    if (kosul.gorevVar && !Quests.active(player).length) return false;
    if (kosul.yonelim && AlignmentPerks.level(player, kosul.yonelim) < GameConfig.alignment.perks.cardOptionAt) return false;
    if (kosul.karakter) {
      const npc = story.npc[kosul.karakter];
      if (kosul.durum && npc?.durum !== kosul.durum) return false;
      if (kosul.guvenEnAz !== undefined && (npc?.guven ?? 0) < kosul.guvenEnAz) return false;
    }
    return true;
  }

  // (FAZ 11.5) Eve dönüş açık mı: en az bir bitiş noktasına varılmış ya da en az bir görev bitmiş
  static homeOpen(player) {
    return MovementEngine.homeOpen(player);
  }

  // Ekrandaki seçenekler (kilitliler dahil)
  options(state) {
    const visit = state.locationVisit;
    if (!visit) return [];
    if (visit.duel && !visit.duel.bitti) return DUEL_OPTIONS.map((o) => ({ ...o, kilit: null, duello: true }));
    if (visit.game && !visit.game.bitti) return MiniGames.options(visit.game).map((o) => ({ ...o, kilit: null, oyunHamle: true }));
    const player = state.players[visit.playerIndex];
    const story = LocationEvents.story(player);
    const inter = this.interaction(visit.interactionId);
    const usedBefore = story.used[visit.interactionId] ?? [];
    const list = (inter?.secenekler ?? [])
      .filter((o) => !visit.used.includes(o.id) || o.tekrar)
      .filter((o) => !(o.tekSefer && usedBefore.includes(o.id)))
      .filter((o) => this.#meets(player, o.kosul, this.#party(state, player)))
      .filter((o) => !o.yonelim || AlignmentPerks.level(player, o.yonelim) >= GameConfig.alignment.perks.cardOptionAt)
      .map((o) => ({ ...o, kilit: this.#lock(player, o), sinavEsik: o.sinav ? this.#testThreshold(o.sinav, visit) : undefined }));
    // (hata düzeltmesi 2026-12-06) Açık seçenek kalmazsa pencere düğmesiz kalıp oyunu kilitlemesin
    if (!list.some((o) => !o.kilit)) list.push({ ...(this.#data.yedekSecenek ?? { id: '__devam', etiket: 'Yoluna devam et', metin: '' }), etkiler: [], kilit: null });
    return list;
  }

  // Sınama eşiği: sayı ya da "rica" (sürtüşme: yere göre Güç, Errands.fightPower)
  #testThreshold(test, visit) {
    if (typeof test.esik === 'number') return test.esik;
    return Errands.fightPower(this.#graph, visit.nodeId);
  }

  // Bedel ödenemiyorsa kilit: { kaynak, gerekli, mevcut }
  #lock(player, option) {
    for (const [k, n] of Object.entries(option.gerekir ?? {})) {
      const have = k === 'Enerji' ? player.energy : player.resources.get(k) + itemBonus(player, k);
      if (have < n) return { ad: k, gerekli: n, mevcut: have };
    }
    for (const b of option.bedel ?? []) {
      const need = -b.delta;
      if (b.islem === 'enerji' && player.energy < need) return { ad: 'Enerji', gerekli: need, mevcut: player.energy };
      if (b.kaynak === 'Eşya' && player.bundle.items.length < need) return { ad: 'Eşya', gerekli: need, mevcut: player.bundle.items.length };
      if (b.kaynak && b.kaynak !== 'Eşya' && player.resources.get(b.kaynak) < need) return { ad: b.kaynak, gerekli: need, mevcut: player.resources.get(b.kaynak) };
    }
    return null;
  }

  // Seçimi uygular. applier: CardEffectApplier. Dönen: sonuç (ekranda gösterilir)
  choose(state, optionId, applier = this.#applier) {
    const visit = state.locationVisit;
    if (!visit || visit.stage !== LocationStage.CHOOSE) throw new Error('Seçim yapılacak mekân yok.');
    if (visit.duel && !visit.duel.bitti) return this.#duelRound(state, visit, optionId, applier);
    if (visit.game && !visit.game.bitti) return this.#gameRound(state, visit, optionId, applier);
    let option = this.options(state).find((o) => o.id === optionId);
    if (!option) throw new Error(`Geçersiz seçenek: ${optionId}`);
    if (option.kilit) throw new Error('Bu seçenek kilitli.');
    const player = state.players[visit.playerIndex];
    const story = LocationEvents.story(player);
    // Çift: koşuldaki eşya yanındakinin bohçasındaysa konuşan yolcuya geçer (ör. Rıza'ya verilecek tablo)
    if (option.kosul?.esya && !player.bundle.hasItem(option.kosul.esya)) {
      const holder = this.#party(state, player).find((p) => p.bundle.hasItem(option.kosul.esya));
      const item = holder?.bundle.removeItem(option.kosul.esya);
      if (item) player.bundle.addItem(item);
    }
    // Sınama (ör. sürtüşmede Güç): eşiğe ulaşamazsan "basarisiz" kolu geçerli olur
    let test = null;
    if (option.sinav) {
      const have = player.resources.get(option.sinav.kaynak) + itemBonus(player, option.sinav.kaynak); // Bıçak/Silah/Fener sayılır
      test = { kaynak: option.sinav.kaynak, esik: option.sinavEsik, mevcut: have, basari: have >= option.sinavEsik };
      if (!test.basari) option = { ...option, ...option.sinav.basarisiz, id: option.id, etiket: option.etiket, soz: option.soz };
    }
    const { changes, choices } = applier.applyResult({ metin: option.metin, etkiler: option.etkiler ?? [] }, player, { deckId: 'mekan', cardId: visit.interactionId });
    // (FAZ 11.9, kullanıcı) "İrade 4 gerekir" gibi şartlı seçenek seçilince o kaynak harcanır
    if (option.gerekir) changes.push(...applier.applyResult({ metin: '', etkiler: spendFor(option.gerekir, player) }, player, null).changes);
    // (FAZ 12, kullanıcı) Sınamayı geçince de eşik kadar kaynak harcanır ("İrade 4 gerekir" dendiyse 4 İrade gider;
    // eşyanın kattığı kısım harcanmaz). Geçemeyen bir şey ödemez, başarısız kolun sonucunu yaşar.
    if (test?.basari && test.esik > 0) changes.push(...applier.applyResult({ metin: '', etkiler: spendFor({ [test.kaynak]: test.esik }, player) }, player, null).changes);
    // Rastgele eşya kaybı (kapkaç): seçim sorulmaz
    for (let i = 0; i < (option.rastgeleKayip ?? 0) && player.bundle.items.length; i++) {
      const item = player.bundle.items[Math.floor(this.#rng() * player.bundle.items.length)];
      const removed = player.bundle.removeItem(item.id);
      if (removed) { player.lostItems.push(removed); changes.push({ tur: 'esya_gitti', ad: removed.name }); }
    }
    // Kalıcı sonuçlar
    if (option.bayrak) story.flags[option.bayrak] = true;
    if (option.tutum) {
      const npc = (story.npc[option.tutum.karakter] ??= { durum: null, guven: 0 });
      if (option.tutum.durum) npc.durum = option.tutum.durum;
      npc.guven += option.tutum.guven ?? 0;
      changes.push({ tur: 'tutum', karakter: this.characterName(option.tutum.karakter), guven: option.tutum.guven ?? 0, durum: option.tutum.durum ?? null });
    }
    if (option.gorev) {
      // Bir seçenek birden çok görev işlemi yapabilir (ör. bir işi bitir, sıradakini başlat)
      const here = visit.nodeId ?? this.#graph.canonicalId(player.position.nodeId);
      for (const gorev of [].concat(option.gorev)) {
        const change = Quests.apply({ graph: this.#graph, defs: this.#data.gorevler, player, gorev, here, rng: this.#rng });
        if (change) changes.push(change);
      }
    }
    if (option.iz) {
      // izOrtak: çift modda yol arkadaşının defterine de yazılır (ör. bitişte bırakılan hatıra)
      for (const p of option.izOrtak ? this.#party(state, player) : [player]) if (!p.journal.includes(option.iz)) p.journal.push(option.iz);
      changes.push({ tur: 'defter', iz: option.iz });
    }
    if (option.gorunum) { // (FAZ 11.5) görünüm açar: ör. Liman'da kasket, Kaynak'ta çiçek tacı (yalnız görsel)
      for (const p of this.#party(state, player).filter((x) => x === player || option.gorunumOrtak)) p.look = { ...(p.look ?? {}), ...option.gorunum };
      changes.push({ tur: 'gorunum', ad: option.gorunumAd ?? '' });
    }
    (story.used[visit.interactionId] ??= []).includes(option.id) || story.used[visit.interactionId].push(option.id);
    story.log.push({ tur: state.round, yer: visit.nodeId, etkilesim: visit.interactionId, secim: option.id });
    let moved = null;
    if (option.tasi) moved = this.#moveParty(state, option.tasi);
    visit.used.push(option.id);
    visit.stage = LocationStage.RESULT;
    const next = !moved && option.sonraki ? option.sonraki : null;
    visit.result = { optionId: option.id, label: option.etiket, soz: Boolean(option.soz), text: option.metin, changes, choices,
      devam: (Boolean(option.devam) || Boolean(next)) && !moved, sonraki: next, moved, emanet: option.emanet ?? null, sinav: test,
      son: option.son ?? null };
    if (option.oyun) { // (FAZ 11.9.2) mini oyun başlar: sonuçtan sonra hamleler sorulur
      visit.game = MiniGames.start(option.oyun);
      visit.result.devam = true;
      visit.result.sonraki = null;
    }
    if (option.duello) { // (FAZ 11.5) mini düello başlar: sonuçtan sonra üç el sorulur
      visit.duel = Duel.start(option.duello);
      visit.result.devam = true;
      visit.result.sonraki = null;
    }
    if (!visit.result.devam && this.interaction(visit.interactionId)?.tekrar !== 'her_zaman') {
      story.done[visit.interactionId] = true;
      // Konuşma bittiyse başladığı etkileşim de biter (ör. kale_konus → kale_ilk)
      for (const id of Object.keys(visit.seen ?? {})) if (this.interaction(id)?.tekrar !== 'her_zaman') story.done[id] = true;
    }
    state.addLog('mekan_secim', { etkilesim: visit.interactionId, secim: option.id });
    return visit.result;
  }

  // Düellonun bir eli. Son elde düello tanımındaki kazan / kaybet / berabere sonucu uygulanır.
  #duelRound(state, visit, optionId, applier) {
    const move = String(optionId).replace(/^duel_/, '');
    const player = state.players[visit.playerIndex];
    const story = LocationEvents.story(player);
    const d = visit.duel;
    const r = Duel.round(d, player, move, this.#rng);
    const who = r.kazanan === 'biz' ? 'Eli sen aldın.' : r.kazanan === 'onlar' ? `Eli ${d.rakip} aldı.` : 'El berabere.';
    let text = `${r.el}. el: sen ${DUEL_WORD[r.hamle]} (${r.bizim}), ${d.rakip} ${DUEL_WORD[r.rakipHamle]} (${r.onlarin}). ${who} (${d.biz}–${d.onlar})`;
    let changes = [], choices = [];
    if (r.bitti) {
      const out = d.def[r.sonuc] ?? (r.sonuc === 'berabere' ? { metin: 'Berabere. İkiniz de güldünüz.', etkiler: [] } : d.def.kaybet);
      ({ changes, choices } = applier.applyResult({ metin: out.metin, etkiler: out.etkiler ?? [] }, player, { deckId: 'mekan', cardId: visit.interactionId }));
      text += `\n${out.metin}`;
      if (out.bayrak) story.flags[out.bayrak] = true;
      if (out.iz) { if (!player.journal.includes(out.iz)) player.journal.push(out.iz); changes.push({ tur: 'defter', iz: out.iz }); }
    }
    visit.stage = LocationStage.RESULT;
    visit.result = { optionId, label: DUEL_OPTIONS.find((o) => o.id === optionId)?.etiket ?? move, soz: false, text, changes, choices,
      devam: true, sonraki: null, moved: null, emanet: null, sinav: null, son: null,
      duello: { el: r.el, biz: d.biz, onlar: d.onlar, bitti: r.bitti, sonuc: r.sonuc, rakip: d.rakip } };
    state.addLog('duello', { etkilesim: visit.interactionId, el: r.el, sonuc: r.sonuc });
    return visit.result;
  }

  // (FAZ 11.9.2) Mini oyunun bir hamlesi. Bitince: oynandı bayrağı (ör. Ozan'la üç oyun), kazanana küçük keyif.
  #gameRound(state, visit, optionId, applier) {
    const player = state.players[visit.playerIndex];
    const story = LocationEvents.story(player);
    const g = visit.game;
    const label = MiniGames.options(g).find((o) => o.id === optionId)?.etiket ?? optionId;
    const r = MiniGames.play(g, optionId, this.#rng);
    let text = r.metin;
    let changes = [], choices = [];
    if (r.bitti) {
      text += `\n${MiniGames.ending(g)}`;
      if (g.bayrak) story.flags[g.bayrak] = true;
      const reward = r.sonuc === 'kazan' ? GameConfig.miniGames.winReward : [];
      ({ changes, choices } = applier.applyResult({ metin: '', etkiler: reward }, player, { deckId: 'mekan', cardId: visit.interactionId }));
      story.oyunSayisi = (story.oyunSayisi ?? 0) + 1;
    }
    visit.stage = LocationStage.RESULT;
    visit.result = { optionId, label, soz: false, text, changes, choices, devam: true, sonraki: null, moved: null, emanet: null, sinav: null, son: null,
      oyun: { tur: g.tur, biz: g.biz, onlar: g.onlar, rakip: g.rakip, bitti: r.bitti, sonuc: r.sonuc, el: g.el } };
    state.addLog('mini_oyun', { etkilesim: visit.interactionId, tur: g.tur, sonuc: r.sonuc });
    return visit.result;
  }

  // Sonuçtaki seçim sorusu (ör. "hangi eşyayı vereceksin")
  answerChoice(state, choiceIndex, optionIndex) {
    const visit = state.locationVisit;
    const choice = visit?.result?.choices?.[choiceIndex];
    if (!choice) throw new Error('Cevaplanacak seçim yok.');
    const player = state.players[visit.playerIndex];
    const { changes, choices } = this.#applier.applyChoice(choice, optionIndex, player);
    visit.result.choices.splice(choiceIndex, 1, ...choices);
    visit.result.changes.push(...changes);
  }

  // Sonuç okundu: "devam" ise aynı mekânda başka seçeneğe dön, değilse ziyaret kapanır
  finish(state) {
    const visit = state.locationVisit;
    if (!visit || visit.stage !== LocationStage.RESULT) return;
    if (visit.result.choices?.length) return; // önce soru cevaplanmalı
    if (visit.result.sonraki) {
      (visit.seen ??= {})[visit.interactionId] = visit.used;
      visit.interactionId = visit.result.sonraki;
      visit.used = visit.seen[visit.interactionId] ?? [];
      visit.stage = LocationStage.CHOOSE;
      visit.result = null;
      if (!this.options(state).some((o) => !o.kilit)) state.locationVisit = null;
      return;
    }
    const more = visit.result.devam && this.options(state).some((o) => !o.kilit);
    if (more) {
      visit.stage = LocationStage.CHOOSE;
      visit.result = null;
    } else {
      state.locationVisit = null;
    }
  }

  // Tünel gibi: birlikte yürüyenleri başka bir düğüme taşır
  #moveParty(state, nodeId) {
    const together = GameConfig.modes[state.modeId]?.together;
    const party = together ? state.players : [state.players[state.locationVisit.playerIndex]];
    for (const p of party) {
      p.position = { nodeId };
      p.lastRoadCode = null;
      if (!p.fog.nodes.includes(nodeId)) p.fog.nodes.push(nodeId);
    }
    return nodeId;
  }

  // Yolculuk dilekleri (Wishes)
  get wishes() {
    return this.#data.dilekler ?? [];
  }

  // Hikâye sonucuna bağlı kart seçenekleri (ör. yaşlı adamın öğüdü)
  cardOptionFor(deckId, player) {
    for (const k of this.#data.kart_secenekleri ?? []) {
      if (k.deste === deckId && this.#meets(player, k.kosul)) return k;
    }
    return null;
  }
}
