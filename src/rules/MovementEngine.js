// BUDALA — Hareket motoru
// Yolcuyu kutu kutu yürütür. Durum GameState.move'da tutulur ve kayda girer; ekran yalnız animasyon yapar.
//
// Kurallar:
// (KESIN)  Hareket puanı kadar kutu yürünür. Kavşaktan geçerken yön seçilir, kalan puanla devam edilir.
// (KESIN)  Köprü adım saymaz. D yolu tek yönlüdür (START -> D15).
// (map.json) Yolda geri dönülmez; kavşakta geldiğin yola dönülmez. Geçilen kavşakta durulmaz.
// (map.json) # noktasına varan yolcunun yolculuğu biter (kalan puan boşa gider).
// (VARSAYILAN, kararlar 6) Dağ geçidi en çok 5, köprü en çok 7 yük; Manevi Yük dahil, Ahal Teke sınırı kaldırır.
//            Sınır yola kavşakta girerken kontrol edilir; aşan yol seçilemez, kavşakta 1 eşya bırakılabilir.
//            Yol ortasındaki köprüye varınca yük fazlaysa fazla eşya köprü başında bırakılır.
// (KESIN, çift mod) İki Budala birlikte yürür: önden giden (sırası gelen) yürür, diğeri hep yanındadır.
//            Yük sınırı ikisine de ayrı ayrı bakar; biri geçemiyorsa o yol kapalıdır.
// (FAZ 7, kullanıcı fikri; sayılar VARSAYILAN) Köye İtibar 3, kasabaya 5, Büyük Kasaba'ya 7 ile girilir; İtibarı yetmeyen
//            o yolu seçemez. Dağ geçidine girmek için İrade en az 4 (Korku 1 düşürür). Kontrol kavşakta, yola girerken.
// (Belge) Kavşağa gelen yolcu hareketini orada bitirebilir ("burada dur"): kalan adımlar kullanılmaz.
// (VARSAYILAN) Bir kavşakta hiçbir yol seçilemiyorsa ve bırakılacak eşya da yoksa önce geldiğin yol,
//            o da olmazsa bütün yollar açılır: yolcu haritada sıkışıp kalmaz.

import { AlignmentPerks } from './AlignmentPerks.js';
import { Errands } from './Errands.js';
import { Quests } from './Quests.js';
import { GameConfig } from '../core/GameConfig.js';
import { ItemCatalog } from '../items/ItemCatalog.js';
import { BurdenEffects } from './BurdenEffects.js';

export const MoveStatus = Object.freeze({
  WALKING: 'yuruyor',
  CHOOSE_EXIT: 'yon_sec',      // kavşakta yön bekleniyor
  BRIDGE_DROP: 'kopru_birak',  // yol ortasındaki köprü: yük fazla, eşya bırakılmalı
  END_CHOICE: 'son_secim',     // son noktaya varıldı: yolculuğu bitir ya da devam et (2026-12-05)
  DONE: 'bitti'                // yürüyüş bitti (kalan puan 0 ya da # noktası)
});

export const LockReason = Object.freeze({ CAME_FROM: 'geri', LOAD: 'yuk', WILL: 'irade', REPUTATION: 'itibar', GARRISON: 'garnizon' });

const MAX_STEPS_PER_CALL = 1000;

export class MovementEngine {
  endScenes = false; // (FAZ 11.5) TurnFlow konuşmalarla kurulunca açılır: bitiş sahneleri ve eve dönüş
  #graph;
  #fog;

  constructor(graph, fog) {
    this.#graph = graph;
    this.#fog = fog;
  }

  // Konumun haritadaki nokta kimliği: düğümde kanonik düğüm, yolda o anki kutu
  static pointIdOf(graph, position) {
    if (position.nodeId) return graph.canonicalId(position.nodeId);
    if (!position.step) return graph.canonicalId(position.fromNodeId);
    return graph.pathFrom(position.roadCode, position.fromNodeId)[position.step - 1];
  }

  pointIdOf(player) {
    return MovementEngine.pointIdOf(this.#graph, player.position);
  }

  // Yolcunun durduğu kutu (düğümdeyse null)
  currentTile(player) {
    if (player.position.nodeId) return null;
    return this.#graph.getTile(this.pointIdOf(player));
  }

  // Zar atıldıktan sonra: bu turun yürüyüşü başlar
  // (FAZ 11.9) "Eve yürü" diyen yolcu varken ev yolu (GameConfig.homeRoad, belgede tek yönlü) geri yürünebilir
  #syncHomeRoad(state) {
    const open = state.players.some((p) => p.story?.flags?.eve_donuyor && !p.finished);
    if (open) this.#graph.openOneWay.add(GameConfig.homeRoad); else this.#graph.openOneWay.delete(GameConfig.homeRoad);
  }

  begin(state) {
    this.#syncHomeRoad(state);
    const player = state.currentPlayer;
    const total = Math.max(0, state.lastRoll?.effectiveMovement ?? 0);
    state.move = {
      playerIndex: player.index,
      total,
      remaining: total,
      status: MoveStatus.WALKING,
      trail: [],          // bu tur basılan noktalar (animasyon ve kutu kartı için)
      dropUsed: false,    // bu kavşakta eşya bırakıldı mı (en çok 1)
      bridge: null,       // { key, limit } köprü başında bekleniyorsa
      passedBridges: [],
      boxDone: false,     // durulan kutunun kartı çekildi mi
      awaitAlignment: false,
      fateDone: false,
      settled: false      // yürüyüş + kartların çekilmesi tamam: tur bitebilir
    };
    if (player.position.nodeId) this.#fog.revealNode(player, player.position.nodeId);
    if (!player.position.nodeId && player.position.roadCode) this.#slowInCity(state, this.#graph.getRoad(player.position.roadCode));
    this.#sync(state);
    if (player.finished) {
      state.move.status = MoveStatus.DONE;
      state.move.remaining = 0;
      return { walked: [] };
    }
    return this.continue(state);
  }

  // Karar gerekene ya da puan bitene kadar yürür. Dönen: { walked: [nokta kimlikleri] }
  continue(state) {
    const move = state.move;
    const player = state.players[move.playerIndex];
    const walked = [];
    let guard = 0;

    while (move.status === MoveStatus.WALKING && guard++ < MAX_STEPS_PER_CALL) {
      const pos = player.position;

      if (pos.nodeId) {
        const node = this.#graph.getNode(pos.nodeId);
        // Son noktaya bu tur varıldıysa yolcu seçer: bitir ya da devam et (geri dön). Turu orada başlatan normal yürür.
        // (FAZ 11.5) Sahnesi olan bitiş noktası (map.json "sahne"): yürüyüş durur, karar sahnenin sonunda verilir
        if (node.kind === 'end' && node.sahne && this.endScenes && move.trail.length > 0) {
          move.remaining = 0;
          move.status = MoveStatus.DONE;
          state.addLog('varis', { yer: node.id });
          break;
        }
        // (FAZ 11.9) "Eve yürü ve orada bitir" diyen yolcu eve varınca durur; evine girer (konuşma, sonra yolculuk biter)
        if (node.kind === 'start' && this.endScenes && move.trail.length > 0 && this.#party(state).some((m) => m.story?.flags?.eve_donuyor)) {
          move.remaining = 0;
          move.status = MoveStatus.DONE;
          state.addLog('eve_vardi', {});
          break;
        }
        if (node.kind === 'end' && move.trail.length > 0) {
          move.remaining = 0;
          move.status = MoveStatus.END_CHOICE;
          state.addLog('varis', { yer: node.id });
          break;
        }
        // (kullanıcı, 2026-12-06) Bozkurt Ormanı gibi çıkmaz yerler: varınca yürüyüş durur (orada bir yer var; geri dönülür)
        if (node.cikmaz && move.trail.length > 0) {
          move.remaining = 0;
          move.status = MoveStatus.DONE;
          break;
        }
        if (move.remaining <= 0) {
          move.status = MoveStatus.DONE;
          break;
        }
        // Emaneti bekleyen (ya da açılmış emanetin sahibi) buradaysa yürüyüş durur: konuşma açılacak
        if (move.trail.length > 0 && this.#party(state).some((m) => [...Errands.stopNodes(m), ...Quests.stopNodes(m)].includes(this.#graph.canonicalId(pos.nodeId)))) {
          move.remaining = 0;
          move.status = MoveStatus.DONE;
          move.errandStop = true;
          state.addLog('emanet_durak', { yer: pos.nodeId });
          break;
        }
        const options = this.exitOptions(state);
        let candidates = options.filter((o) => !o.back && o.lock?.sebep !== LockReason.CAME_FROM); // geri dönüş ayrıca sorulmaz
        if (!candidates.length) candidates = options.filter((o) => o.back); // çıkmaz (ör. son noktadan devam): geri dön
        if (candidates.length === 1 && !candidates[0].lock) {
          this.#enter(state, player, candidates[0], walked); // tek yol: sormadan devam
          continue;
        }
        move.status = MoveStatus.CHOOSE_EXIT;
        break;
      }

      if (move.remaining <= 0) {
        move.status = MoveStatus.DONE;
        break;
      }

      const road = this.#graph.getRoad(pos.roadCode);
      const bridge = this.#bridgeAhead(road, pos);
      if (bridge && !move.passedBridges.includes(bridge.key)) {
        const blocked = this.#party(state)
          .map((member) => ({ member, limit: this.#bridgeBlock(member, pos) }))
          .find((b) => b.limit !== null);
        if (blocked) {
          move.status = MoveStatus.BRIDGE_DROP;
          move.bridge = { key: bridge.key, limit: blocked.limit, playerIndex: blocked.member.index };
          break;
        }
        move.passedBridges.push(bridge.key);
      }
      this.#stepForward(state, player, road, walked);
    }

    this.#sync(state);
    if (move.status !== MoveStatus.WALKING) this.#fog.share(state);
    if (walked.length) state.addLog('yurudu', { noktalar: walked.length, son: walked[walked.length - 1] });
    return { walked };
  }

  // Kavşaktaki çıkışlar: [{ code, toward, towardName, steps, kind, hasBridge, limit, lock, waiver }]
  exitOptions(state) {
    this.#syncHomeRoad(state);
    const move = state.move;
    const player = state.players[move?.playerIndex ?? state.currentPlayerIndex];
    const nodeId = this.#graph.canonicalId(player.position.nodeId);
    if (!nodeId) return [];
    const party = move ? this.#party(state) : [player];

    const options = this.#graph.exitsFrom(nodeId).map(({ code, toward }) => {
      const road = this.#graph.getRoad(code);
      const hasBridge = road.kind === 'bridge' || road.bridgesAfterTile.length > 0;
      const limit = this.limitFor(player, road);
      const option = {
        code,
        toward,
        towardName: this.#graph.getNode(toward)?.name ?? toward,
        steps: road.steps,
        kind: road.kind,
        inner: road.inner, // şehrin iç sokağı (−1 hareket)
        hasBridge,
        limit,
        lock: null,
        waiver: false
      };
      if (code === player.lastRoadCode) {
        option.back = true; // geldiğin yol
        // (kullanıcı, 2026-12-05) Geldiğin yola dönmek serbest; tek yönlü yollar yine dönülmez (yukarıda elenir)
        if (!GameConfig.map.backAllowed && !player.mapRights.returnOnce) {
          option.lock = { sebep: LockReason.CAME_FROM };
          return option;
        }
      }
      // Yük: birlikte yürüyenlerin her biri kendi sınırına göre geçebilmeli
      const waivers = [];
      for (const member of party) {
        const memberLimit = this.limitFor(member, road);
        if (memberLimit === null || member.bundle.load <= memberLimit) continue;
        if (hasBridge && road.kind !== 'mountain' && member.mapRights.bridgeFree) {
          waivers.push(member.index);
        } else {
          option.lock = { sebep: LockReason.LOAD, limit: memberLimit, load: member.bundle.load, ad: member.name, playerIndex: member.index };
          break;
        }
      }
      if (!option.lock && waivers.length) option.waiver = waivers;
      if (!option.lock) option.lock = this.#gateLock(party, road, toward);
      if (!option.lock && !option.back) option.lock = this.#garrisonLock(party, nodeId);
      return option;
    });

    options.sort((a, b) => Number(Boolean(a.back)) - Number(Boolean(b.back))); // geldiğin yol en sonda
    // Sıkışma önleme: hiçbir yol açık değilse ve eşya bırakarak çözülemiyorsa kilitler kalkar
    if (options.length && options.every((o) => o.lock)) {
      // Eşya bırakmak ancak tek bir eşya yükü sınıra indirebiliyorsa çözümdür (kavşakta tur başına 1 eşya):
      // 14 yükle 7'lik köprüde beklemek çözüm değil, o zaman geldiğin yol açılır.
      const canDrop = !move?.dropUsed && options.some((o) => o.lock?.sebep === LockReason.LOAD
        && party.every((m) => {
          const l = this.limitFor(m, this.#graph.getRoad(o.code));
          if (l === null || m.bundle.load <= l) return true;
          const heaviest = Math.max(0, ...m.bundle.items.map((i) => i.weight));
          return m.bundle.load - heaviest <= l;
        }));
      if (!canDrop) {
        // 0 adımlı köprü bağlantısı zorla açılmaz: ileri geri gidip gelip aynı turda sonsuz döngü yaratıyordu
        const walkable = options.filter((o) => o.steps > 0);
        const back = walkable.filter((o) => o.lock.sebep === LockReason.CAME_FROM
          && !party.some((m) => { const l = this.limitFor(m, this.#graph.getRoad(o.code)); return l !== null && m.bundle.load > l; }));
        const unlock = back.length ? back : walkable;
        unlock.forEach((o) => { o.lock = null; o.forced = true; });
      }
    }
    return options;
  }

  // Yolun yük sınırı (yoksa null). Ahal Teke bütün sınırları kaldırır.
  limitFor(player, road) {
    if (player.horse === 'ahalTeke' && GameConfig.horses.ahalTeke.ignoresRoadLimits) return null;
    if (road.kind === 'mountain') {
      const bonus = player.mapRights.mountainBonusTurns > 0 ? player.mapRights.mountainBonus : 0;
      return GameConfig.roadLimits.mountainPass + bonus + ItemCatalog.passiveOf(player, 'dag_siniri'); // Halat
    }
    if (road.kind === 'bridge' || road.bridgesAfterTile.length > 0) return GameConfig.roadLimits.bridge;
    return null;
  }

  // Yüksek Geçit garnizonu: geldiğin yol hariç çıkışlar için yanındakilerden birinde belge (ya da bir kerelik kaçış)
  #garrisonLock(party, nodeId) {
    const g = GameConfig.garrison;
    if (!g || nodeId !== g.node) return null;
    if (party.some((m) => g.documents.some((d) => m.bundle.hasItem(d)))) return null;
    if (party.some((m) => m.story?.flags?.[g.escapeFlag])) return null;
    return { sebep: LockReason.GARRISON };
  }

  // Kapılar: dağ geçidine İrade, yerleşime İtibar (birlikte yürüyenlerin her biri)
  #gateLock(party, road, toward) {
    const cfg = GameConfig.character;
    if (road.kind === 'mountain') {
      for (const m of party) {
        const will = BurdenEffects.effectiveWill(m);
        if (will < cfg.mountainWill) return { sebep: LockReason.WILL, gerekli: cfg.mountainWill, mevcut: will, ad: m.name, playerIndex: m.index };
      }
    }
    // Şehir sokağından mahalleye geçerken kapı yok: İtibar şehre dışarıdan girerken bakılır (Harita 2.3, VARSAYILAN)
    // (FAZ 11.9.2) Şehrin kenar kavşağına (ör. Parseller Camii) dışarıdan gelen yol da şehir kapısıdır
    const target = this.#graph.getNode(toward);
    const kind = target?.sehir && !road.street ? 'bigtown' : target?.kind;
    // Kasaba Mührü taşıyan Mibo'ya İtibar sorulmadan girer (görev ödülü)
    const sealed = kind === 'bigtown' && party.every((m) => m.bundle.hasItem('muhur'));
    const need = road.street || sealed ? 0 : cfg.entryReputation[kind];
    if (need) {
      const lacking = party.find((m) => AlignmentPerks.entryStanding(m) < need); // Kurt 17+: Güç de sayılır
      if (lacking) {
        return { sebep: LockReason.REPUTATION, gerekli: need, mevcut: AlignmentPerks.entryStanding(lacking), ad: lacking.name, playerIndex: lacking.index };
      }
    }
    return null;
  }

  // Kavşakta hareketi bitir (Belge: "hareketini orada bitirebilir"). Kalan adımlar kullanılmaz.
  stopHere(state) {
    const move = state.move;
    if (move?.status !== MoveStatus.CHOOSE_EXIT) throw new Error('Şu an durulacak bir kavşakta değilsin.');
    move.stoppedEarly = move.remaining;
    move.remaining = 0;
    move.status = MoveStatus.DONE;
    this.#fog.share(state);
    state.addLog('kavsakta_durdu');
  }

  // Yön seçildi
  chooseExit(state, code) {
    const move = state.move;
    if (move?.status !== MoveStatus.CHOOSE_EXIT) throw new Error('Şu an yön seçilmiyor.');
    const option = this.exitOptions(state).find((o) => o.code === code);
    if (!option) throw new Error(`Bu kavşaktan ${code} yoluna çıkılmaz.`);
    if (option.lock) throw new Error('Bu yol şu an seçilemez.');
    const player = state.players[move.playerIndex];
    move.status = MoveStatus.WALKING;
    const walked = [];
    this.#enter(state, player, option, walked);
    const rest = this.continue(state);
    return { walked: [...walked, ...rest.walked] };
  }

  // (kullanıcı, 2026-12-05) Şehrin iç sokağı kalabalık: girince ya da turu orada başlatınca o tur 1 hareket az (bir kez)
  #slowInCity(state, road) {
    const move = state.move;
    if (!road?.inner || !move || move.slowed) return;
    move.slowed = true;
    if (move.remaining > 0) {
      move.remaining -= GameConfig.city.innerSlow;
      move.remaining = Math.max(0, move.remaining);
      state.addLog('sehir_ici_yavas', { yol: road.code });
    }
  }

  // Kavşakta (yön seçerken ya da yürüyüş bitince düğümdeyse) 1 eşya bırakılır
  canDropAtNode(state) {
    const move = state.move;
    if (!move || move.dropUsed) return false;
    const player = state.players[move.playerIndex];
    if (!player.position.nodeId || !this.#party(state).some((m) => m.bundle.items.length > 0)) return false;
    return move.status === MoveStatus.CHOOSE_EXIT || move.status === MoveStatus.DONE;
  }

  // Birlikte yürüyenler (çift modda ikisi, önden giden başta; diğer modlarda yalnız sırası gelen)
  party(state) {
    return this.#party(state);
  }

  // ownerIndex: eşyayı bırakan yolcu (çift modda ikisinden biri; verilmezse önden giden)
  dropAtNode(state, itemId, ownerIndex = state.move?.playerIndex) {
    if (!this.canDropAtNode(state)) throw new Error('Burada eşya bırakılamaz.');
    const player = state.players[state.move.playerIndex];
    const owner = this.#party(state).find((m) => m.index === ownerIndex);
    if (!owner) throw new Error('Bu yolcu burada değil.');
    if (!Errands.droppable(owner, itemId, { voluntary: true })) throw new Error('Emanet kavşağa bırakılamaz.');
    const item = owner.bundle.removeItem(itemId);
    if (!item) throw new Error('Bohçada böyle bir eşya yok.');
    const place = this.#graph.canonicalId(player.position.nodeId);
    (state.groundItems[place] ??= []).push(item);
    state.move.dropUsed = true;
    state.addLog('esya_birakildi', { yer: place, esya: item.name, yolcu: owner.index });
    return item;
  }

  // Köprü başında fazla yük: eşya bırak; yük sınıra inince (ya da eşya kalmayınca) yürüyüş sürer
  dropAtBridge(state, itemId) {
    const move = state.move;
    if (move?.status !== MoveStatus.BRIDGE_DROP) throw new Error('Köprü başında değilsin.');
    const owner = state.players[move.bridge.playerIndex ?? move.playerIndex];
    if (!Errands.droppable(owner, itemId)) throw new Error('Emanet bırakılamaz: önce başka eşya bırak.');
    const item = owner.bundle.removeItem(itemId);
    if (!item) throw new Error('Bohçada böyle bir eşya yok.');
    (state.groundItems[move.bridge.key] ??= []).push(item);
    state.addLog('esya_birakildi', { yer: move.bridge.key, esya: item.name, yolcu: owner.index });
    if (owner.bundle.load <= move.bridge.limit || owner.bundle.items.length === 0) {
      // Bu yolcu tamam; yanındakinin yükü de fazlaysa sıra ona gelir (continue yeniden bakar)
      if (owner.bundle.items.length === 0 && owner.bundle.load > move.bridge.limit) move.passedBridges.push(move.bridge.key);
      move.bridge = null;
      move.status = MoveStatus.WALKING;
      return { item, ...this.continue(state) };
    }
    return { item, walked: [] };
  }

  #party(state) {
    const leader = state.players[state.move?.playerIndex ?? state.currentPlayerIndex];
    if (!GameConfig.modes[state.modeId]?.together) return [leader];
    return [leader, ...state.players.filter((p) => p !== leader)];
  }

  // Çift mod: yanındaki yolcu önden gidenle aynı yerde durur
  #sync(state) {
    const [leader, ...followers] = this.#party(state);
    for (const f of followers) {
      f.position = { ...leader.position };
      f.lastRoadCode = leader.lastRoadCode;
    }
  }

  // Yola gir (köprü bağlantısı 0 adım: doğrudan karşı düğüme geçilir)
  #enter(state, player, option, walked) {
    const road = this.#graph.getRoad(option.code);
    const from = this.#graph.canonicalId(player.position.nodeId);
    // Garnizondan kaçış bir kerelik: belgesiz çıkınca harcanır
    const g = GameConfig.garrison;
    if (g && from === g.node && !option.back) {
      const party = this.#party(state);
      if (!party.some((m) => g.documents.some((d) => m.bundle.hasItem(d)))) for (const m of party) if (m.story?.flags?.[g.escapeFlag]) delete m.story.flags[g.escapeFlag];
    }
    if (option.code === player.lastRoadCode) player.mapRights.returnOnce = false; // geri dönüş hakkı kullanıldı
    for (const index of option.waiver || []) state.players[index].mapRights.bridgeFree = false; // köprü hakkı kullanıldı
    this.#fog.revealWindow(player, option.code, from, 0); // önündeki 6 kutu (Harita +1)
    state.addLog('yon', { yol: option.code, hedef: option.toward });

    if (road.steps === 0) {
      this.#arrive(state, player, road, option.toward, walked);
      return;
    }
    player.position = { nodeId: null, roadCode: road.code, fromNodeId: from, step: 0, limitWaived: option.waiver || undefined };
    this.#slowInCity(state, road);
    this.#sync(state);
  }

  #stepForward(state, player, road, walked) {
    const move = state.move;
    const pos = player.position;
    move.remaining -= 1;
    const step = pos.step + 1;
    if (step >= road.steps) {
      const to = road.from === pos.fromNodeId ? road.to : road.from;
      this.#arrive(state, player, road, to, walked);
      return;
    }
    player.position = { ...pos, step };
    this.#fog.revealWindow(player, road.code, pos.fromNodeId, step); // pencere kayar
    const tileId = MovementEngine.pointIdOf(this.#graph, player.position);
    walked.push(tileId);
    move.trail.push(tileId);
    // (kullanıcı, 2026-12-05) Mimar Selim Bey: yeni sokakta ilk geçişte "HOOOOPP!" diye durdurur (yolun 2. kutusunda)
    if (road.hoop && step >= 2 && move.remaining > 0 && !state.players.some((p) => p.story?.flags?.[`hoop_${road.hoop}`])
      && !this.#party(state).some((p) => Quests.active(p).length)) { // görev sürerken Mimar Selim çıkmaz // bir kez, tek yolcuya (kullanıcı, 2026-12-06)
      move.remaining = 0;
      move.hoop = road.hoop;
      state.addLog('hoop', { yol: road.code });
    }
  }

  #arrive(state, player, road, nodeId, walked) {
    player.position = { nodeId, roadCode: null, fromNodeId: null, step: 0 };
    player.lastRoadCode = road.code;
    this.#fog.revealNode(player, nodeId);
    state.move.dropUsed = false; // yeni kavşak
    walked.push(nodeId);
    state.move.trail.push(nodeId);
  }

  // Sıradaki adımda yol ortasındaki bir köprü geçiliyor mu? ({ key } ya da null)
  #bridgeAhead(road, pos) {
    if (!road.bridgesAfterTile.length) return null;
    const forward = road.from === pos.fromNodeId;
    for (const after of road.bridgesAfterTile) {
      const crossingStep = forward ? after : road.steps - after - 1;
      if (pos.step === crossingStep) return { key: `${road.code}~${after}` };
    }
    return null;
  }

  // Köprüde yük fazlaysa sınır döner (eşya bırakılmalı); sorun yoksa null.
  // "Sonraki köprüde sınır yok" hakkı yalnız gerçekten gerekince harcanır.
  #bridgeBlock(player, pos) {
    if (pos.limitWaived === true || (Array.isArray(pos.limitWaived) && pos.limitWaived.includes(player.index))) return null;
    if (player.horse === 'ahalTeke' && GameConfig.horses.ahalTeke.ignoresRoadLimits) return null;
    const limit = GameConfig.roadLimits.bridge;
    if (player.bundle.load <= limit || player.bundle.items.length === 0) return null;
    if (player.mapRights.bridgeFree) {
      player.mapRights.bridgeFree = false;
      return null;
    }
    return limit;
  }

  // Son noktada karar: finish = true ise yolculuk biter; değilse orada kalır ve bir kez geldiği yoldan dönebilir
  decideEnd(state, finish) {
    const move = state.move;
    if (move?.status !== MoveStatus.END_CHOICE) throw new Error('Son nokta kararı beklenmiyor.');
    const player = state.players[move.playerIndex];
    const node = this.#graph.getNode(player.position.nodeId);
    if (finish) return this.#finishJourney(state, player, node);
    for (const member of this.#party(state)) {
      member.mapRights.returnOnce = true; // tek yol: geldiği yoldan geri dönebilsin
      member.story ??= {};
      member.story.flags ??= {};
      member.story.flags[`varis_${node.id}`] = true;
    }
    move.status = MoveStatus.DONE;
    state.addLog('varis_devam', { yer: node.id });
  }

  // (FAZ 11.5) Eve dönüş açık mı: en az bir bitiş noktasına varılmış ya da en az bir görev bitmiş (kullanıcı onayı)
  static homeOpen(player) {
    const flags = player.story?.flags ?? {};
    return Object.keys(flags).some((k) => k.startsWith('varis_') && flags[k]) || Quests.finishedCount(player) >= 1;
  }

  // (FAZ 11.9) Üstteki "Yolculuğu Bitir": 'burada' (olduğu yerde biter) ya da 'eve' (eve yürüyüp evde bitirecek)
  endJourney(state, playerIndex, mode) {
    const player = state.players[playerIndex];
    const party = this.#party(state).includes(player) ? this.#party(state) : [player];
    if (mode === 'eve') {
      for (const m of party) { m.story ??= {}; m.story.flags ??= {}; m.story.flags.eve_donuyor = true; }
      this.#syncHomeRoad(state);
      state.addLog('eve_donuyor', {});
      return;
    }
    const pos = player.position;
    let here = pos.nodeId ? this.#graph.canonicalId(pos.nodeId) : null;
    if (!here) { // yolun ortasında: yakın uç (ev değilse)
      const road = this.#graph.getRoad(pos.roadCode);
      const from = this.#graph.canonicalId(pos.fromNodeId);
      const other = road.from === from ? road.to : road.from;
      here = pos.step < road.steps / 2 ? from : other;
      if (here === 'START') here = here === from ? other : from;
    }
    this.#finishParty(state, party, here, null);
  }

  // Bitenlerin haritası tamamen açılır (kullanıcı: oyun bitince bütün harita görünsün)
  #finishParty(state, party, endId, fromEnd) {
    const roads = this.#graph.allRoads().map((r) => r.code), nodes = this.#graph.allNodeIds();
    for (const m of party) {
      m.finished = true;
      m.endNodeId = endId;
      m.story ??= {}; m.story.flags ??= {};
      if (fromEnd) m.story.flags.donus_yeri = fromEnd;
      if (endId === 'START' && (fromEnd || m.story.flags.eve_donuyor)) m.story.flags.eve_girdi = true; // haritada görünmez: evine girdi
      m.fog = { roads: [...roads], nodes: [...nodes], partial: {} };
    }
    if (state.move) { state.move.remaining = 0; state.move.status = MoveStatus.DONE; }
    this.#syncHomeRoad(state);
    state.addLog('yolculuk_bitti', { yer: endId });
  }

  // (FAZ 11.5) Bitiş sahnesinin ya da evin kararı: 'bitir' (burada biter), 'eve' (bitişten eve dönüş sonu), 'devam'
  settleEnd(state, playerIndex, mode) {
    const player = state.players[playerIndex];
    const node = this.#graph.getNode(player.position.nodeId);
    if (!node) return;
    const party = this.#party(state).includes(player) ? this.#party(state) : [player];
    for (const m of party) {
      m.story ??= {}; m.story.flags ??= {};
      if (node.kind === 'end') m.story.flags[`varis_${node.id}`] = true;
    }
    if (mode === 'devam') {
      for (const m of party) m.mapRights.returnOnce = true;
      state.addLog('varis_devam', { yer: node.id });
      return;
    }
    // Evde: yürüyerek dönen yolcu; nereden döndüğü, vardığı son bitiş noktasıdır
    const lastEnd = Object.keys(player.story.flags).filter((k) => k.startsWith('varis_')).pop()?.slice(6) ?? null;
    if (node.kind === 'start') return this.#finishParty(state, party, 'START', lastEnd);
    this.#finishParty(state, party, mode === 'eve' ? 'START' : node.id, mode === 'eve' ? node.id : null);
  }

  #finishJourney(state, player, node) {
    for (const member of this.#party(state)) {
      member.finished = true;
      member.endNodeId = node.id;
    }
    state.move.remaining = 0;
    state.move.status = MoveStatus.DONE;
    state.addLog('yolculuk_bitti', { yer: node.id });
  }
}
