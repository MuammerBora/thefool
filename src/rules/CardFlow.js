// BUDALA — Kart akışı
// Kartı çeker, ekranda gösterilecek seçenekleri (kilitli olanlar dahil) hazırlar, seçimi çözer, etkileri uygular.
// Açılan kartlar GameState.cardQueue'da durur ve kayda girer: sayfa yenilense de kart ve gizli varyant değişmez.
//
// Kurallar:
// - Varyant kart çekilirken seçilir, oyuncuya gizlidir. Aynı yolcu 3 varyantı da görmeden aynı varyant tekrar çıkmaz.
// - Kart, yolcunun bulunduğu bölgeye uygun olanlardan çekilir ("hepsi" + bölge harfi + köprü yakınındaysa "kopru").
// - "Bir sonraki Talihsizlik kartını iptal et" hakkı varsa Talihsizlik kartı açılır ama etkisiz kalır.
// - Bedeli kesin Eşya olan seçenek, bohçada yeterli eşya yoksa kilitlidir.
// - Güç/İrade şartları (CardRequirements) onaylandıysa uygulanır.

import { GameEvent } from '../core/GameEvents.js';
import { MerchantTrade, MerchantAccess } from './MerchantTrade.js';
import { GameConfig } from '../core/GameConfig.js';
import { spendFor } from './CardRequirements.js';
import { AlignmentOptions, ALIGNMENT_OPTION } from '../cards/AlignmentOptions.js';
import { BurdenEffects, Burden } from './BurdenEffects.js';

export const CardStage = Object.freeze({ CHOOSE: 'secim', RESULT: 'sonuc' });

const MISFORTUNE_DECK = 3;
const CHANCE_DECK = 8;
const MERCHANT_DECK = 9;
export const LEAVE_OPTION = 'X'; // tüccar kartında "hiçbir şey alma"
export const REDEEM_OPTION = 'S'; // Kötü Şöhreti 5 Tüccar Dostluğuyla indir (en üstte)
export const DEBT_OPTION = 'O';   // Borç Manevi Yükünü 2 kaynakla öde
export const MYSTERY_OPTION = 'Z'; // Gizem: Bilinmeyenler kartında sırrı çöz (1 Bilgi)

export class CardFlow {
  #deckManager;
  #graph;
  #applier;
  #requirements;
  #events;
  #rng;
  #merchant;
  #story;

  constructor({ deckManager, graph, applier, requirements, events, rng = Math.random, merchant = null, story = null }) {
    this.#story = story; // LocationEvents: hikâye sonucuna bağlı kart seçenekleri
    this.#merchant = merchant ?? new MerchantTrade(graph);
    this.#deckManager = deckManager;
    this.#graph = graph;
    this.#applier = applier;
    this.#requirements = requirements;
    this.#events = events;
    this.#rng = rng;
  }

  // Ekrandaki kartın kart sistemi nesnesi
  cardOf(entry) {
    const card = this.#deckManager.getDeck(entry.deckId).cards.find((c) => c.id === entry.cardId);
    if (!card) throw new Error(`Kart bulunamadı: ${entry.cardId}`);
    return card;
  }

  deckName(deckId) {
    return this.#deckManager.getDeck(deckId).ad;
  }

  // Yolcunun konumuna göre kart bölge etiketleri
  regionTagsFor(player) {
    const tags = new Set(['hepsi']);
    const { nodeId, roadCode } = player.position;
    if (nodeId) {
      const node = this.#graph.getNode(nodeId);
      if (node?.region && node.region !== 'D') tags.add(node.region);
      // Köprü kartları: köprü bağlantısı olan düğüm ya da teması köprü olan yer (Köprübaşı Kasabası)
      if (node && (this.#graph.roadsAt(node.id).some((code) => this.#graph.getRoad(code)?.kind === 'bridge') || /köprü/i.test(node.theme ?? ''))) tags.add('kopru');
    } else if (roadCode) {
      const road = this.#graph.getRoad(roadCode);
      if (road?.region && road.region !== 'D') tags.add(road.region);
      if (road?.bridgesAfterTile?.length) tags.add('kopru');
    }
    // (FAZ 11.5, A2) Geniş etiketler: orman, nehir, dag, koy, sehir (Mibo), kanyon, deniz. Eski L/S/R/kopru aynen kalır.
    const node = nodeId ? this.#graph.getNode(nodeId) : null;
    const road = !nodeId && roadCode ? this.#graph.getRoad(roadCode) : null;
    const region = node?.region ?? road?.region;
    const city = Boolean(node?.sehir || road?.street || road?.inner || (road && this.#graph.getNode(road.from)?.sehir && this.#graph.getNode(road.to)?.sehir));
    if (city) tags.add('sehir');
    else if (region === 'S') tags.add('orman');
    if (region === 'L' && !city) tags.add('nehir');
    if (region === 'R' || road?.kind === 'mountain') tags.add('dag');
    if (node && ['village', 'town'].includes(node.kind)) tags.add('koy');
    for (const [tag, place] of Object.entries(GameConfig.cardPlaces ?? {})) {
      if ((node && place.nodes.includes(node.id)) || (road && place.roads.includes(road.code))) tags.add(tag);
    }
    return tags;
  }

  // Desteden kart çekip kuyruğa ekler (source: 'zar' | 'kutu')
  draw(state, deckId, source = 'zar') {
    const player = state.currentPlayer;
    const tags = this.regionTagsFor(player);
    const deck = this.#deckManager.getDeck(deckId);
    const eligible = deck.cards.filter((c) => tags.has(c.region));
    if (eligible.length === 0) return null;
    // (FAZ 11.5) Kart hafızası: önce hiç görülmemiş kartlar, sonra en az görülenler; son çekilen
    // GameConfig.cards.memory kart (seçenek kaldıkça) yeniden gelmez. Havuz hiç kurumaz.
    const recent = player.recentCards ?? [];
    const counts = player.cardCounts ?? {};
    const notRecent = eligible.filter((c) => !recent.includes(c.id));
    const base = notRecent.length ? notRecent : eligible;
    const least = Math.min(...base.map((c) => counts[c.id] ?? 0));
    const pool = base.filter((c) => (counts[c.id] ?? 0) === least);
    const card = pool[Math.floor(this.#rng() * pool.length)];
    player.cardCounts = { ...counts, [card.id]: (counts[card.id] ?? 0) + 1 };
    player.recentCards = [...recent.filter((id) => id !== card.id), card.id].slice(-(GameConfig.cards?.memory ?? 8));
    const variant = this.#pickVariant(card, player);
    const entry = {
      deckId,
      cardId: card.id,
      variant,
      playerIndex: player.index,
      source,
      stage: CardStage.CHOOSE,
      cancelled: false,
      outcome: null
    };

    // Tüccar: seviye (oyuncuya gösterilmez) ve giriş durumu (Kötü Şöhret yasağı burada harcanır)
    if (deckId === MERCHANT_DECK) {
      entry.merchant = { level: this.#merchant.levelAt(player.position), access: this.#merchant.encounter(player) };
    }

    // (FAZ 11.9) Gazinin tüfeği: yol kesen çete kartı tüfeği görünce etkisiz kalır
    if ((GameConfig.bandits?.cards ?? []).includes(card.id) && player.bundle.hasItem('tufek')) {
      entry.cancelled = true;
      entry.cancelReason = 'tufek';
    }
    if (deckId === MISFORTUNE_DECK && player.flags.skipNextMisfortune && !entry.cancelled) {
      entry.cancelled = true;
      player.flags.skipNextMisfortune = false;
    }

    state.cardQueue.push(entry);
    state.addLog('kart_cekildi', { deckId, cardId: card.id });
    this.#events.emit(GameEvent.CARD_DRAWN, { state, entry });
    return entry;
  }

  // Oyuncu başına varyant geçmişi: 3'ü de görülmeden aynısı gelmez
  #pickVariant(card, player) {
    const total = Math.max(1, card.variances.variantCount);
    let seen = player.seenVariants[card.id] ?? [];
    if (seen.length >= total) seen = [];
    const unseen = [];
    for (let v = 1; v <= total; v++) if (!seen.includes(v)) unseen.push(v);
    const picked = unseen[Math.floor(this.#rng() * unseen.length)];
    player.seenVariants[card.id] = [...seen, picked];
    return picked;
  }

  // Ekranda gösterilecek seçenekler: [{ anahtar, etiket, gizli, kilit: null | { sebep, ... } }]
  optionsFor(state, entry = state.activeCard) {
    const card = this.cardOf(entry);
    const player = state.players[entry.playerIndex];
    if (entry.cancelled || entry.deckId === CHANCE_DECK) return [];
    if (entry.merchant) return this.#merchantOptions(card, entry, player);

    const options = card.getAvailableOptions(player.cardView()).map((opt) => this.#withWatched(card, entry, player, {
      ...opt,
      kilit: this.#lockReason(card, opt.anahtar, player)
    }));
    // Yönelime özel seçenek (bar o tarafta 6+): en sonda "Y"
    const own = AlignmentOptions.for(entry.deckId, player);
    if (own && !entry.cancelled) options.push({ anahtar: own.anahtar, etiket: own.etiket, yonelim: own.yonelim, kilit: null });
    // Hikâyeden gelen seçenek (ör. kaledeki yaşlı adamın öğüdü): "H"
    const tale = this.#story?.cardOptionFor(entry.deckId, player);
    if (tale && !entry.cancelled) options.push({ anahtar: tale.anahtar, etiket: tale.etiket, hikaye: true, kilit: null });
    // Gizem Manevi Yükü: Bilinmeyenler kartında "sırrı çöz" (1 Bilgi verince yük kalkar)
    if (BurdenEffects.canSolveMystery(player, entry.deckId)) {
      options.push({ anahtar: MYSTERY_OPTION, etiket: null, ozel: 'gizem', bedel: GameConfig.burdens.mysterySolveCost, kilit: null });
    }
    // Hiçbir seçenek açık kalmazsa yolcu kartta sıkışmasın: kilitler kalkar
    if (options.length > 0 && options.every((o) => o.kilit)) {
      return options.map((o) => ({ ...o, kilit: null, zorunluAcildi: true }));
    }
    return options;
  }

  // Tüccar kartı: her seçenekte gerçek teklif (seviye + indirim uygulanmış), ödenemiyorsa kilit, Kurt'a "çal", en sonda "ayrıl"
  #merchantOptions(card, entry, player) {
    if (entry.merchant.access !== MerchantAccess.OPEN) return [];
    const view = player.cardView();
    const special = [];
    if (this.#merchant.canRedeem(player)) special.push({ anahtar: REDEEM_OPTION, etiket: null, ozel: 'sohret', kilit: null });
    if (this.#merchant.canPayDebt(player)) special.push({ anahtar: DEBT_OPTION, etiket: null, ozel: 'borc', kilit: null });
    const options = card.getAvailableOptions(view).map((opt) => {
      const result = card.resolve(opt.anahtar, entry.variant, view).result;
      if (!result.takas) return this.#withWatched(card, entry, player, { ...opt, kilit: this.#lockReason(card, opt.anahtar, player) });
      const { verir, surcharge, discount } = this.#merchant.adjustCost(player, result.takas.verir ?? [], entry.merchant.level);
      const eksik = this.#merchant.missing(player, verir);
      // (kullanıcı, 2026-12-06) Atın varken yeni at alınamaz
      const horseBuy = this.#merchant.gainEffects(result.takas.alir ?? []).some((e) => e.islem === 'at_al');
      return {
        ...opt,
        teklif: MerchantTrade.describe(verir, result.takas.alir ?? []),
        indirim: discount > 0,
        kilit: horseBuy && player.horse ? { sebep: 'at_var' } : eksik.length ? { sebep: 'bedel', eksik } : null,
        // (FAZ 11.9.2, kullanıcı) Atın varken at çalınamaz da (yalnız satın alma değil)
        calinabilir: this.#merchant.canSteal(player) && (result.takas.alir ?? []).length > 0 && !(horseBuy && player.horse),
        _surcharge: surcharge
      };
    });
    options.push({ anahtar: LEAVE_OPTION, etiket: null, ayril: true, kilit: null });
    return [...special, ...options];
  }

  // Gözetlenme: gizli seçeneğe ek bedel yazar, ödenemiyorsa kilitler
  #withWatched(card, entry, player, opt) {
    if (!opt.gizli) return opt;
    const cost = BurdenEffects.watchedCost(player, entry.deckId, card.hiddenOption?.sonuc);
    if (!cost) return opt;
    let kilit = opt.kilit;
    if (!kilit && cost.kaynak === 'Eşya') {
      const base = (card.hiddenOption.sonuc.etkiler ?? []).filter((e) => e.kaynak === 'Eşya' && e.delta < 0).reduce((s, e) => s - e.delta, 0);
      const have = player.bundle.items.length;
      if (base + cost.miktar > have) kilit = { sebep: 'gozetlenme', ad: 'Eşya', gerekli: base + cost.miktar, mevcut: have };
    } else if (!kilit && player.resources.get(cost.kaynak) < cost.miktar) {
      kilit = { sebep: 'gozetlenme', ad: cost.kaynak, gerekli: cost.miktar, mevcut: player.resources.get(cost.kaynak) };
    }
    return { ...opt, gozetlenme: cost, kilit };
  }

  #lockReason(card, optionKey, player) {
    const unmet = this.#requirements.unmet(card.id, optionKey, player);
    if (unmet) return { sebep: 'sart', ...unmet };

    // Bütün varyantlarda Eşya kaybı varsa bu kesin bir bedeldir
    const option = card.options.find((o) => o.anahtar === optionKey);
    if (option) {
      const costs = option.sonuclar.map((r) =>
        (r.etkiler ?? []).filter((e) => e.kaynak === 'Eşya' && e.delta < 0).reduce((s, e) => s - e.delta, 0));
      const sure = costs.length > 0 && costs.every((c) => c > 0) ? Math.min(...costs) : 0;
      const have = player.bundle.items.length;
      if (sure > have) return { sebep: 'esya', gerekli: sure, mevcut: have };
    }
    return null;
  }

  // Seçenek seçildi (şans kartında ve iptal edilmiş kartta optionKey null). steal: Kurt tüccardan çalar.
  choose(state, optionKey, { steal = false } = {}) {
    const entry = state.activeCard;
    if (!entry || entry.stage !== CardStage.CHOOSE) throw new Error('Seçim yapılacak kart yok.');
    const player = state.players[entry.playerIndex];
    const card = this.cardOf(entry);

    if (entry.merchant && this.#chooseMerchant(state, entry, card, player, optionKey, steal)) {
      entry.stage = CardStage.RESULT;
      state.addLog('kart_secildi', { cardId: entry.cardId, optionKey, variant: entry.variant, calindi: steal || undefined });
      this.#events.emit(GameEvent.CARD_RESOLVED, { state, entry });
      return entry.outcome;
    }

    if (entry.cancelled) {
      entry.outcome = { optionKey: null, optionLabel: null, variantName: null, text: null, changes: [{ tur: 'iptal' }], choices: [] };
    } else {
      let option = null;
      if (entry.deckId !== CHANCE_DECK) {
        option = this.optionsFor(state, entry).find((o) => o.anahtar === optionKey);
        if (!option) throw new Error(`Geçersiz seçenek: ${optionKey}`);
        if (option.kilit) throw new Error('Bu seçenek kilitli.');
      }
      if (option?.ozel === 'gizem') {
        const olan = BurdenEffects.solveMystery(player);
        entry.outcome = {
          optionKey, optionLabel: null, variantName: null, text: null, choices: [],
          changes: [{ tur: 'kaynak', ad: 'Bilgi', istenen: olan, olan }, { tur: 'manevi_yuk_silindi', ad: Burden.MYSTERY }]
        };
        entry.stage = CardStage.RESULT;
        state.addLog('kart_secildi', { cardId: entry.cardId, optionKey, variant: entry.variant });
        this.#events.emit(GameEvent.CARD_RESOLVED, { state, entry });
        return entry.outcome;
      }
      const taleOpt = this.#story?.cardOptionFor(entry.deckId, player);
      const own = optionKey === ALIGNMENT_OPTION ? AlignmentOptions.for(entry.deckId, player)
        : (taleOpt && optionKey === taleOpt.anahtar ? taleOpt : null);
      const resolved = own
        ? { variantName: null, result: { metin: own.metin, etkiler: own.etkiler } }
        : entry.deckId === CHANCE_DECK
          ? card.resolve(entry.variant)
          : card.resolve(optionKey, entry.variant, player.cardView());
      const { changes, choices } = this.#applier.applyResult(resolved.result, player, { deckId: entry.deckId, cardId: entry.cardId });
      // (FAZ 11.9) Şartlı seçenek: istenen kaynak harcanır
      const rule = own ? null : this.#requirements?.rule?.(entry.cardId, optionKey);
      if (rule) changes.push(...this.#applier.applyResult({ metin: '', etkiler: spendFor(rule, player) }, player, null).changes);
      if (resolved.result.takas) changes.push({ tur: 'takas_sonra' }); // tüccar takası FAZ 6'da
      // Gözetlenme: gizli seçeneğin ek bedeli (yük düzeltmesi yok: bağlamsız uygulanır)
      if (option?.gozetlenme) {
        const extra = this.#applier.applyResult({ metin: '', etkiler: [{ kaynak: option.gozetlenme.kaynak, delta: -option.gozetlenme.miktar }] }, player, null);
        changes.push({ tur: 'gozetlenme_bedeli' }, ...extra.changes);
        choices.push(...extra.choices);
      }
      // Fısıldayan Kuyu / Sis Perdesi: Gözetlenme kalkar
      if (BurdenEffects.clearWatchedByCard(player, entry.cardId)) changes.push({ tur: 'manevi_yuk_silindi', ad: Burden.WATCHED });
      const optionLabel = own ? own.etiket : optionKey
        ? (card.options.find((o) => o.anahtar === optionKey)?.etiket ?? card.hiddenOption?.etiket ?? null)
        : null;
      entry.outcome = {
        optionKey,
        optionLabel,
        variantName: resolved.variantName,
        text: resolved.result.metin,
        changes,
        choices
      };
    }

    entry.stage = CardStage.RESULT;
    state.addLog('kart_secildi', { cardId: entry.cardId, optionKey, variant: entry.variant });
    this.#events.emit(GameEvent.CARD_RESOLVED, { state, entry });
    return entry.outcome;
  }

  // Tüccar kartının seçimi. Takas sonucuysa işler ve true döner; değilse (gizli seçenek gibi) false: normal akış.
  #chooseMerchant(state, entry, card, player, optionKey, steal) {
    const access = entry.merchant.access;
    if (access !== MerchantAccess.OPEN || optionKey === LEAVE_OPTION || optionKey === null) {
      const tur = access !== MerchantAccess.OPEN ? `tuccar_${access}` : 'tuccar_ayril';
      entry.outcome = { optionKey, optionLabel: null, variantName: null, text: null, changes: [{ tur }], choices: [] };
      return true;
    }
    const option = this.optionsFor(state, entry).find((o) => o.anahtar === optionKey);
    if (!option) throw new Error(`Geçersiz seçenek: ${optionKey}`);
    if (option.ozel === 'sohret') {
      const sohret = this.#merchant.redeem(player);
      entry.outcome = { optionKey, optionLabel: null, variantName: null, text: null, changes: [{ tur: 'sohret_temizlendi', sohret }], choices: [] };
      return true;
    }
    if (option.ozel === 'borc') {
      const paid = this.#merchant.payDebt(player);
      entry.outcome = { optionKey, optionLabel: null, variantName: null, text: null, changes: [{ tur: 'borc_odendi', ad: paid.join(' + ') }, { tur: 'manevi_yuk_silindi', ad: 'Borç' }], choices: [] };
      return true;
    }
    const resolved = card.resolve(optionKey, entry.variant, player.cardView());
    if (!resolved.result.takas) return false;

    const alir = resolved.result.takas.alir ?? [];
    let effects;
    const extra = [];
    if (steal) {
      if (!option.calinabilir) throw new Error('Bu tüccardan çalamazsın.');
      effects = this.#merchant.gainEffects(alir);
      const sohret = this.#merchant.recordTheft(player);
      extra.push({ tur: 'calindi', sohret });
    } else {
      if (option.kilit) throw new Error('Bu teklifin bedelini ödeyemezsin.');
      const { verir } = this.#merchant.adjustCost(player, resolved.result.takas.verir ?? [], entry.merchant.level);
      effects = [...this.#merchant.payEffects(verir), ...this.#merchant.gainEffects(alir)];
      if (option.indirim) extra.push({ tur: 'indirim' });
    }
    const { changes, choices } = this.#applier.applyResult({ metin: '', etkiler: effects }, player, { deckId: entry.deckId, cardId: entry.cardId });
    if (!steal) this.#merchant.addFriendship(player, GameConfig.merchant.friendshipPerTrade);
    entry.outcome = {
      optionKey,
      optionLabel: option.etiket,
      variantName: resolved.variantName,
      text: steal ? null : option.teklif,
      changes: [...extra, ...changes],
      choices,
      calindi: steal
    };
    return true;
  }

  // Sonuçtaki bir seçim sorusunu cevapla
  answerChoice(state, choiceIndex, optionIndex) {
    const entry = state.activeCard;
    const choice = entry?.outcome?.choices?.[choiceIndex];
    if (!choice) throw new Error('Cevaplanacak seçim yok.');
    const player = state.players[entry.playerIndex];
    const { changes, choices } = this.#applier.applyChoice(choice, optionIndex, player);
    entry.outcome.choices.splice(choiceIndex, 1, ...choices);
    entry.outcome.changes.push(...changes);
    this.#events.emit(GameEvent.CARD_RESOLVED, { state, entry });
  }

  canFinish(state) {
    const entry = state.activeCard;
    return Boolean(entry && entry.stage === CardStage.RESULT && entry.outcome.choices.length === 0);
  }

  // Kart kapandı: kuyruktan çıkar
  finish(state) {
    if (!this.canFinish(state)) throw new Error('Kart henüz kapanamaz.');
    state.cardQueue.shift();
    this.#events.emit(GameEvent.CARD_FINISHED, { state });
  }
}
