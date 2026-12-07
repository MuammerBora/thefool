// BUDALA — Tur akışı (FAZ 4)
// Bir turun parçalarını kurallardaki sırayla birleştirir (KESIN):
//   1) zarlar  2) hareket (kavşakta yön seçimi)  3) durulan kutunun kartı  4) kart zarı destesi.
// Kartlar aynı kuyruğa sırayla girer; kutu kartı önce açılır. Bir kart kapanınca bekleyen harita etkileri uygulanır.
// # noktasına varan yolcuya o tur kart açılmaz (yolculuğu bitti).
// Ekran yalnız bu sınıfı çağırır; kayıt olaylarla (GameEvents) kendiliğinden olur.

import { Quests } from './Quests.js';
import { Wishes } from './Wishes.js';
import { ItemCatalog } from '../items/ItemCatalog.js';
import { GameEvent } from '../core/GameEvents.js';
import { TurnPhase } from '../core/state/GameState.js';
import { MoveStatus } from './MovementEngine.js';
import { TileCards } from './TileCards.js';
import { GameConfig } from '../core/GameConfig.js';
import { BurdenEffects } from './BurdenEffects.js';
import { Energy } from './Energy.js';
import { AlignmentPerks } from './AlignmentPerks.js';
import { Errands } from './Errands.js';
import { SharedStory } from './SharedStory.js';

export class TurnFlow {
  #turns;
  #movement;
  #cards;
  #mapEffects;
  #graph;
  #events;

  #inventory;
  #shop;
  #trade;
  #errands;
  #locations;

  constructor({ turns, movement, cards, mapEffects, graph, events, inventory = null, shop = null, trade = null, errands = null, locations = null }) {
    this.#errands = errands ?? new Errands(graph);
    this.#locations = locations;
    movement.endScenes = Boolean(locations); // (FAZ 11.5) bitiş sahneleri ve ev ancak konuşmalar varken
    this.#inventory = inventory;
    this.#shop = shop;
    this.#trade = trade;
    this.#turns = turns;
    this.#movement = movement;
    this.#cards = cards;
    this.#mapEffects = mapEffects;
    this.#graph = graph;
    this.#events = events;
  }

  get movement() {
    return this.#movement;
  }

  get inventory() {
    return this.#inventory;
  }

  get shop() {
    return this.#shop;
  }

  get trade() {
    return this.#trade;
  }

  // Son noktada: yolculuğu bitir (true) ya da devam et (false)
  finishJourney(state, finish) {
    this.#movement.decideEnd(state, finish);
    // Yolculuk dileği: bitince gerçekleşti mi
    for (const p of this.#movement.party(state)) {
      if (!p.finished) continue;
      const result = Wishes.finalize(p);
      if (result !== null) TurnFlow.notice(state, p.index, result ? 'dilek.gerceklesti' : 'dilek.olmadi', { ad: p.name, dilek: Wishes.of(p).ad });
    }
    this.#advance(state);
    this.#moved(state);
  }

  // (FAZ 11.9, kullanıcı) Üstteki "Yolculuğu Bitir": tur sonunda; 'burada' ya da 'eve' (eve yürüyüp evde bitir)
  canEndJourney(state) {
    const p = state.currentPlayer;
    return !p.finished && this.canEndTurn(state) && !p.story?.flags?.eve_donuyor;
  }

  endJourney(state, mode) {
    if (!this.canEndJourney(state)) throw new Error('Şu an yolculuk bitirilemez.');
    const p = state.currentPlayer;
    this.#movement.endJourney(state, p.index, mode);
    for (const m of this.#movement.party(state)) {
      if (!m.finished) continue;
      if (BurdenEffects.breakPromiseOnFinish(m)) TurnFlow.notice(state, m.index, 'yuk.ihanet', { ad: m.name });
      const w = Wishes.finalize(m);
      if (w !== null) TurnFlow.notice(state, m.index, w ? 'dilek.gerceklesti' : 'dilek.olmadi', { ad: m.name, dilek: Wishes.of(m).ad });
    }
    this.#events.emit(GameEvent.MAP_CHANGED, { state, effects: [] });
    return p.finished;
  }

  get errands() {
    return this.#errands;
  }

  get locations() {
    return this.#locations;
  }

  // Mekân etkileşimi: seç / sonucu kapat
  chooseLocation(state, optionId) {
    const result = this.#locations.choose(state, optionId);
    // Rica diyaloğu: emanet verildi ya da açılmış emanetin sahibiyle yüzleşme bitti
    const talker = state.players[state.locationVisit?.playerIndex ?? state.currentPlayerIndex];
    if (result.emanet === 'teslim') {
      const d = this.#errands.deliver(state, talker);
      if (d) {
        result.teslim = d;
        result.changes.push({ tur: 'emanet_teslim', ad: d.toName, hediye: d.gift?.name ?? null, itibar: d.itibar, alageyik: d.alageyik });
      }
    } else if (result.emanet === 'yuzlesme') {
      Errands.settleOpened(talker);
    }
    // (FAZ 11.5) Bitiş sahnesi ya da evde karar: yolculuk biter, eve dönülür ya da devam edilir
    if (result.son) {
      this.#movement.settleEnd(state, talker.index, result.son);
      for (const p of this.#movement.party(state)) {
        if (!p.finished) continue;
        if (BurdenEffects.breakPromiseOnFinish(p)) TurnFlow.notice(state, p.index, 'yuk.ihanet', { ad: p.name });
        const w = Wishes.finalize(p);
        if (w !== null) TurnFlow.notice(state, p.index, w ? 'dilek.gerceklesti' : 'dilek.olmadi', { ad: p.name, dilek: Wishes.of(p).ad });
      }
      if (talker.finished) result.bitti = talker.index;
    }
    this.#perkGifts(state);
    this.#events.emit(GameEvent.ITEM_CHANGED, { state });
    if (result.moved) this.#events.emit(GameEvent.MAP_CHANGED, { state, effects: [{ islem: 'tunel', hedef: result.moved }] });
    return result;
  }

  answerLocationChoice(state, choiceIndex, optionIndex) {
    this.#locations.answerChoice(state, choiceIndex, optionIndex);
    this.#events.emit(GameEvent.ITEM_CHANGED, { state });
  }

  finishLocation(state) {
    this.#locations.finish(state);
    SharedStory.sync(state); // çift: görev ve hikâye ikisinde de ortak
    if (!state.locationVisit) this.#advance(state); // konuşma bitti: bekleyen kartlar çekilir
    // Konuşmadan gelen harita etkileri (ör. çobanın haritası) sonuç okununca uygulanır
    const effects = this.#mapEffects.applyPending(state);
    if (effects.length) this.#events.emit(GameEvent.MAP_CHANGED, { state, effects });
    this.#events.emit(GameEvent.ITEM_CHANGED, { state });
    return effects;
  }

  // Rica (emanet götürme): kabul / geç
  acceptErrand(state) {
    const result = this.#errands.accept(state);
    this.#events.emit(GameEvent.ITEM_CHANGED, { state });
    return result;
  }

  openErrand(state) {
    const result = this.#errands.open(state, state.currentPlayer);
    this.#perkGifts(state);
    this.#events.emit(GameEvent.ITEM_CHANGED, { state });
    return result;
  }

  declineErrand(state) {
    this.#errands.decline(state);
    this.#events.emit(GameEvent.ITEM_CHANGED, { state });
  }

  // Kasaba tezgâhından al / çal / sat (FAZ 6)
  shopBuy(state, playerIndex, offerKey, options) {
    const result = this.#shop.buy(state, state.players[playerIndex], offerKey, options);
    this.#events.emit(GameEvent.ITEM_CHANGED, { state });
    return result;
  }

  shopSell(state, playerIndex, itemId) {
    const result = this.#shop.sell(state, state.players[playerIndex], itemId);
    this.#events.emit(GameEvent.ITEM_CHANGED, { state });
    return result;
  }

  // Yolcular arası takas teklifi (verilir, karşı taraf kendi sırasında cevaplar)
  proposeTrade(state, partnerIndex, give, want) {
    const result = this.#trade.propose(state, partnerIndex, give, want);
    this.#events.emit(GameEvent.ITEM_CHANGED, { state });
    return result;
  }

  cancelTrade(state) {
    this.#trade.cancel(state);
    this.#events.emit(GameEvent.ITEM_CHANGED, { state });
  }

  acceptTrade(state) {
    const result = this.#trade.accept(state);
    this.#perkGifts(state);
    this.#events.emit(GameEvent.ITEM_CHANGED, { state });
    return result;
  }

  stealFromPartner(state, targetIndex, itemId) {
    const result = this.#trade.steal(state, targetIndex, itemId);
    this.#events.emit(GameEvent.ITEM_CHANGED, { state });
    return result;
  }

  answerTheft(state, block) {
    const result = this.#trade.answerTheft(state, block);
    this.#events.emit(GameEvent.ITEM_CHANGED, { state });
    return result;
  }

  rejectTrade(state) {
    const result = this.#trade.reject(state);
    this.#events.emit(GameEvent.ITEM_CHANGED, { state });
    return result;
  }

  // Eşya kullan (FAZ 5). Dönen: Inventory.use sonucu
  useItem(state, itemId) {
    // Emanet: Bohça'dan açmak da "emaneti aç" ile aynı yoldan gider (kırmızı ünlem, sahibiyle yüzleşme)
    // (hata düzeltmesi 2026-12-06: önceden eşya etkisi olarak açılıyor, kırmızı ünlem çıkmıyordu)
    if (itemId === 'emanet') {
      const r = this.openErrand(state);
      return { opened: r, changes: [], effects: [] };
    }
    const result = this.#inventory.use(state, itemId);
    this.#perkGifts(state);
    this.#advance(state); // kart zarını seçme hakkı gibi etkiler bekleyen adımı değiştirmez ama güvenli
    this.#events.emit(GameEvent.ITEM_CHANGED, { state });
    if (result.effects.length) this.#events.emit(GameEvent.MAP_CHANGED, { state, effects: result.effects });
    return result;
  }

  pickUp(state, index, ownerIndex) {
    const item = this.#inventory.pickUp(state, index, ownerIndex);
    this.#events.emit(GameEvent.ITEM_CHANGED, { state });
    return item;
  }

  dropOverload(state, playerIndex, itemId) {
    const result = this.#inventory.dropOverload(state, playerIndex, itemId);
    this.#events.emit(GameEvent.ITEM_CHANGED, { state });
    return result;
  }

  // Zar at ve yürümeye başla. Dönen: { roll, walked }
  // Yolculuk dilekleri: dileği olmayana (yeni oyun ya da eski kayıt) verilir
  assignWishes(state) {
    Wishes.assign(state, this.#locations?.wishes);
  }

  roll(state) {
    this.assignWishes(state);
    if (this.mustRest(state)) throw new Error('Enerji bitti: önce dinlenmelisin.');
    const roll = this.#turns.rollDice(state);
    const { walked } = this.#movement.begin(state);
    this.#advance(state);
    this.#moved(state);
    return { roll, walked };
  }

  // Kayıttan açılınca: eksik kalan adımları tamamla (eski kayıtta yürüyüş yoksa başlat)
  resume(state) {
    this.#migrateSplits(state);
    this.#migrateRerouted(state);
    this.assignWishes(state);
    SharedStory.sync(state);
    const effects = this.#mapEffects.applyPending(state);
    for (const p of state.players) BurdenEffects.assignPromise(this.#graph, p);
    let walked = [];
    if (state.phase === TurnPhase.ACTING && !state.move) walked = this.#movement.begin(state).walked;
    this.#advance(state);
    return { walked, effects };
  }

  // Harita 2.3: ucu değişen yolda (LLK artık Ahırkapı'dan çıkıyor) eski uçtan girmiş yolcu yolun varış noktasına geçer
  #migrateRerouted(state) {
    for (const r of this.#graph.rerouted ?? []) {
      for (const p of state.players) {
        const pos = p.position;
        if (!pos.nodeId && pos.roadCode === r.code && this.#graph.canonicalId(pos.fromNodeId) === r.oldFrom) {
          p.position = { nodeId: r.to, roadCode: null, fromNodeId: null, step: 0 };
          if (p.fog && !p.fog.nodes.includes(r.to)) p.fog.nodes.push(r.to);
        }
      }
    }
  }

  // Harita 2.2: ikiye bölünen yollardaki eski konumları ve açık sisi yeni yollara taşır
  #migrateSplits(state) {
    for (const s of this.#graph.splits) {
      const second = this.#graph.getRoad(s.newCode);
      if (!second) continue;
      const oldEnd = second.to;
      for (const p of state.players) {
        const pos = p.position;
        if (!pos.nodeId && pos.roadCode === s.code) {
          const from = this.#graph.canonicalId(pos.fromNodeId);
          if (from === oldEnd) {
            // ters yönde girilmiş: önce ikinci parça
            if (pos.step < second.steps) p.position = { ...pos, roadCode: s.newCode };
            else if (pos.step === second.steps) p.position = { nodeId: s.node, roadCode: null, fromNodeId: null, step: 0 };
            else p.position = { ...pos, roadCode: s.code, fromNodeId: s.node, step: pos.step - second.steps };
          } else if (pos.step === s.at) {
            p.position = { nodeId: s.node, roadCode: null, fromNodeId: null, step: 0 };
          } else if (pos.step > s.at) {
            p.position = { ...pos, roadCode: s.newCode, fromNodeId: s.node, step: pos.step - s.at };
          }
        }
        if (p.fog?.roads?.includes(s.code) && !p.fog.roads.includes(s.newCode)) {
          p.fog.roads.push(s.newCode);
          if (!p.fog.nodes.includes(s.node)) p.fog.nodes.push(s.node);
        }
      }
    }
  }

  chooseExit(state, code) {
    const result = this.#movement.chooseExit(state, code);
    this.#advance(state);
    this.#moved(state);
    return result;
  }

  // Kavşağa gönüllü bırakmak Hırs'ı siler. Dönen: { item, removed }
  dropAtNode(state, itemId, ownerIndex) {
    const owner = state.players[ownerIndex ?? state.move.playerIndex];
    const item = this.#movement.dropAtNode(state, itemId, ownerIndex);
    const removed = BurdenEffects.voluntaryDrop(owner);
    this.#moved(state);
    return { item, removed };
  }

  // Kavşakta hareketi bitir
  stopHere(state) {
    this.#movement.stopHere(state);
    this.#advance(state);
    this.#moved(state);
  }

  // Birlikte yürüyenler (zar atılmadan önce de)
  #partyNow(state) {
    const leader = state.currentPlayer;
    return GameConfig.modes[state.modeId]?.together ? [leader, ...state.players.filter((p) => p !== leader)] : [leader];
  }

  // Yolun ortasında geri dön (kullanıcı, 2026-12-05): zar atmadan önce yön değişir; tek yönlü yolda olmaz.
  canTurnAround(state) {
    if (!GameConfig.map.backAllowed || state.move || !this.#turns.canRoll(state)) return false;
    const pos = state.currentPlayer.position;
    if (pos.nodeId || !pos.roadCode) return false;
    return !this.#graph.getRoad(pos.roadCode)?.oneWay;
  }

  turnAround(state) {
    if (!this.canTurnAround(state)) throw new Error('Burada geri dönülemez.');
    for (const p of this.#partyNow(state)) {
      const pos = p.position;
      if (pos.nodeId || !pos.roadCode) continue;
      const road = this.#graph.getRoad(pos.roadCode);
      const from = this.#graph.canonicalId(pos.fromNodeId);
      p.position = { nodeId: null, roadCode: pos.roadCode, fromNodeId: from === road.from ? road.to : road.from, step: road.steps - pos.step };
    }
    state.addLog('geri_dondu', { yol: state.currentPlayer.position.roadCode });
  }

  // Enerjisi biten varsa zar atılamaz: dinlenmek zorunlu
  mustRest(state) {
    return this.#partyNow(state).some((p) => Energy.exhausted(p));
  }

  // Dinlen (FAZ 7): zar atmadan yerinde kal; +3 Enerji (çiftte ikisi de)
  rest(state) {
    this.assignWishes(state);
    const roll = this.#turns.rest(state);
    const results = this.#partyNow(state).map((p) => ({
      playerIndex: p.index,
      ...BurdenEffects.rest(p, GameConfig.character.energy.restGain, this.#graph.canonicalId(p.position.nodeId)),
      ...AlignmentPerks.onRest(p) // yönelim 13+: +1 Güç/İrade, Alageyik 17+: bir yük kalkar
    }));
    // Mibo'daki ev (Mimar Selim Bey): şehirde dinlenince ek enerji
    for (const r of results) {
      const p = state.players[r.playerIndex];
      const pos = p.position;
      const inCity = pos.nodeId ? Boolean(this.#graph.getNode(pos.nodeId)?.sehir) : Boolean(this.#graph.getRoad(pos.roadCode)?.street);
      // (FAZ 11.9) Esrarengiz Nesne: her dinlenişte +1 Bilgi
      const learn = ItemCatalog.passiveOf(p, 'dinlenme_bilgi');
      if (learn) { p.resources.add('Bilgi', learn); TurnFlow.notice(state, p.index, 'esya.nesne_bilgi', { ad: p.name, n: learn }); }
      if (p.story?.flags?.mibo_evi && inCity) {
        r.ev = Energy.add(p, GameConfig.city.homeRest);
        if (r.ev) TurnFlow.notice(state, p.index, 'mimar.ev_dinlenme', { n: r.ev });
      }
    }
    roll.rest = results;
    state.move = {
      playerIndex: state.currentPlayer.index, total: 0, remaining: 0, status: MoveStatus.DONE, trail: [], dropUsed: false,
      bridge: null, passedBridges: [], boxDone: true, fateDone: true, townDone: true, settled: true, rested: true
    };
    this.#perkGifts(state);
    this.#moved(state);
    return results;
  }

  // Ekrana gösterilecek kısa bildirimler (kayda girmez): [{ playerIndex, key, vars }]
  static notice(state, playerIndex, key, vars = {}) {
    (state.notices ??= []).push({ playerIndex, key, vars });
  }

  static takeNotices(state) {
    const list = state.notices ?? [];
    state.notices = [];
    return list;
  }

  // Yönelim 10'a ilk varış: bir kerelik eşya
  #perkGifts(state) {
    for (const p of state.players) {
      const item = AlignmentPerks.checkGift(p);
      if (item) TurnFlow.notice(state, p.index, 'yonelim.hediye', { esya: item.name });
    }
  }

  // Şüphe Manevi Yükü: 1 Bilgi harcayıp doğrula
  verifyDoubt(state, playerIndex) {
    BurdenEffects.verifyDoubt(state.players[playerIndex]);
    this.#events.emit(GameEvent.ITEM_CHANGED, { state });
  }

  // Gözetlenme Manevi Yükü: zar atmadan iz kaybettir (sonraki harekete −1)
  canLoseTrail(state, playerIndex) {
    const player = state.players[playerIndex];
    return this.#turns.canRoll(state) && this.#partyNow(state).includes(player) && BurdenEffects.canLoseTrail(player);
  }

  loseTrail(state, playerIndex) {
    if (!this.canLoseTrail(state, playerIndex)) throw new Error('Şu an iz kaybettirilemez.');
    BurdenEffects.loseTrail(state.players[playerIndex]);
    this.#events.emit(GameEvent.ITEM_CHANGED, { state });
  }

  // Tezgâhta şöhret temizle / borç öde
  shopRedeem(state, playerIndex) {
    const r = this.#shop.redeem(state, state.players[playerIndex]);
    this.#events.emit(GameEvent.ITEM_CHANGED, { state });
    return r;
  }

  shopPayDebt(state, playerIndex) {
    const r = this.#shop.payDebt(state, state.players[playerIndex]);
    this.#events.emit(GameEvent.ITEM_CHANGED, { state });
    return r;
  }

  dropAtBridge(state, itemId) {
    const result = this.#movement.dropAtBridge(state, itemId);
    this.#advance(state);
    this.#moved(state);
    return result;
  }

  // Eski kayıtlar için (yönelim eşitliğinde deste seçimi artık yok)
  awaitingAlignment(state) {
    return false;
  }

  chooseFate(state, value) {
    this.#turns.chooseFate(state, value);
    this.#advance(state);
  }

  // Kart kapandı: harita etkilerini uygula. Dönen: uygulanan etkiler (ışınlanma vb.)
  cardFinished(state) {
    const effects = this.#mapEffects.applyPending(state);
    for (const p of state.players) BurdenEffects.assignPromise(this.#graph, p); // yeni Verilen Söz'e hedef
    this.#perkGifts(state);
    if (effects.length) this.#events.emit(GameEvent.MAP_CHANGED, { state, effects });
    return effects;
  }

  canEndTurn(state) {
    return this.#turns.canEndTurn(state);
  }

  endTurn(state) {
    const expired = this.#trade?.expireOnTurnEnd(state); // cevapsız teklif düşer
    if (expired) TurnFlow.notice(state, expired.from, 'takas.dustu_bildirim', { ad: state.players[expired.to].name });
    SharedStory.sync(state);
    this.#turns.endTurn(state);
  }

  // Yürüyüş bittiyse sıradaki kartları çeker
  #advance(state) {
    SharedStory.sync(state);
    const move = state.move;
    if (!move || move.status !== MoveStatus.DONE || move.settled) return;
    const player = state.players[move.playerIndex];

    if (!move.townDone) {
      // Verilen Söz: hedefe varıldıysa tutulur; yolculuk söz tutulmadan bittiyse İhanet
      move.promise = [];
      for (const member of this.#movement.party(state)) {
        const kept = BurdenEffects.checkPromise(member, move.trail);
        if (kept) move.promise.push({ playerIndex: member.index, ...kept });
        if (member.finished && BurdenEffects.breakPromiseOnFinish(member)) move.promise.push({ playerIndex: member.index, ihanet: true });
      }
      // Enerji: yürünen tur, dağ yolu, girilen yerleşimler
      const cost = Energy.walkCost(this.#graph, move.trail);
      move.energy = [];
      if (cost.total) {
        for (const member of this.#movement.party(state)) {
          move.energy.push({ playerIndex: member.index, delta: Energy.add(member, -cost.total), parts: cost.parts });
        }
      }
      move.townBonus = this.#inventory?.townBonus(state) ?? []; // Kaval
      // Yolculuk Defteri istatistikleri: yürünen kutu, uğranan yerleşimler (FAZ 8)
      for (const member of this.#movement.party(state)) {
        member.story ??= {};
        const yol = (member.story.yol ??= { kutu: 0, ziyaret: [] });
        yol.kutu += move.trail.length;
        yol.noktalar ??= [];
        yol.toplamNokta = this.#graph.allNodeIds().filter((id) => !['end', 'start'].includes(this.#graph.getNode(id).kind)).length; // Tüm Haritayı Dolaş
        for (const id of move.trail) {
          const node = this.#graph.getNode(id);
          if (node && ['village', 'town', 'bigtown'].includes(node.kind) && !yol.ziyaret.includes(node.id)) yol.ziyaret.push(node.id);
          if (node && !['end', 'start'].includes(node.kind) && !yol.noktalar.includes(node.id)) yol.noktalar.push(node.id);
        }
      }
      // Yolu kesen biri (Mimar Selim Bey): konuşma hemen açılır, bir kez
      if (move.hoop && this.#locations) {
        player.story ??= {};
        (player.story.flags ??= {})[`hoop_${move.hoop}`] = true;
        this.#locations.openVisit(state, player.index, move.hoop, null);
      }
      // Ricalar: teslim ve yeni rica
      const errands = this.#errands.onArrive(state, this.#movement.party(state));
      if (errands.meet) {
        const nodeId = state.players[errands.meet.playerIndex].position.nodeId;
        this.#locations?.openVisit(state, errands.meet.playerIndex, errands.meet.interactionId, this.#graph.canonicalId(nodeId));
      } else {
        // Görev hedefi: o adımın konuşması açılır
        const quest = Quests.onArrive(this.#graph, state, this.#movement.party(state));
        if (quest) this.#locations?.openVisit(state, quest.playerIndex, quest.interactionId, quest.nodeId);
      }
      // Üzerinden geçilen özel kutular: küçük olay (kart değil)
      const passing = this.#locations?.onPass(state);
      if (passing) TurnFlow.notice(state, player.index, 'gecis.olay', { metin: passing.metin });
      this.#locations?.onArrive(state); // özel mekân, kasabada hikâye karşılaşması ya da yolda biri
      // Görevde yanında yürüyen biri varsa yürüyüş bitince yolda sohbet (en çok görevin sohbet sayısı kadar)
      if (!state.locationVisit && move.trail.length && !player.finished) {
        const chat = Quests.nextChat(player, state.round);
        if (chat) this.#locations?.openVisit(state, player.index, chat, null);
      }
      if (!player.finished) this.#shop?.arrive(state, this.#movement.party(state)); // kasaba tüccarı
      move.townDone = true;
    }

    // (kullanıcı, 2026-12-05) Birisiyle konuşma açıldıysa (emanetin sahibi, görev, mekân) kartlar konuşma bitince çekilir:
    // önce konuşma, sonra kutu kartı ve kart zarı destesi. finishLocation yeniden ilerletir.
    if (state.locationVisit) return;

    if (!move.boxDone) {
      if (move.trail.length > 0 && !player.finished) {
        const deck = TileCards.deckFor(this.#graph, player);
        if (deck !== null) this.#cards.draw(state, deck, 'kutu');
        else if (TileCards.isAlignmentTile(this.#graph, player)) TurnFlow.notice(state, player.index, 'yonelim.baskin_yok');
      }
      move.boxDone = true;
    }

    if (!move.fateDone) {
      const roll = state.lastRoll;
      if (roll?.fateChoosable) return; // yolcu kart zarını seçecek
      if (roll && roll.deckId !== null && !roll.fateCardDrawn && !player.finished) {
        roll.fateCardDrawn = true;
        this.#cards.draw(state, roll.deckId, 'zar');
      }
      move.fateDone = true;
    }
    move.settled = true;
  }

  #moved(state) {
    this.#events.emit(GameEvent.MOVED, { state, move: state.move });
  }
}
