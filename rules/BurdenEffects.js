// BUDALA — Manevi Yüklerin etkileri (FAZ 7)
// Tanımlar kart verisinden (cards.json > sistem.manevi_yuk). Burada uygulanabilir olanlar:
//   Pişmanlık    : kartlardan kazanılan +İrade 1 az (en az 0)
//   Suçluluk     : Karşılaşma ve köy/şehir tüccarı kartlarında +İtibar 1 az
//   Şüphe        : kartlardan kazanılan +Bilgi 1 az ("1 Bilgi harcayıp doğrulayınca" silinir)
//   Sorumluluk / Sır : dış etkilere karşı +1 İrade direnci: kartlardaki İrade kayıpları 1 az
//   Korku        : İrade şartlarında ve dağ geçidinde İraden 1 az sayılır (Dinlenince silinir: "ateş başında tam dinlenme")
//   Kâbus/Şüphe  : Dinlenirken kazanılan enerji 1 az (Yalnız Çınar'da dinlenince silinir: "Ulu Çınar")
//   Huzursuzluk  : Dinlenme verimi 1 az
//   Borç, Hırs   : tüccar bedellerine +1 (Borç: tüccara 2 kaynak kefaretle silinir)
//   Hırs         : Alageyik kazanımları 1 az (kavşağa gönüllü eşya bırakınca ya da yol arkadaşına hediye edince silinir)
//   İhanet       : Alageyik kazanımı yok, İtibar kazanımları 1 az; silinmez
//   Verilen Söz  : en yakın yerleşim hedef olur; oraya varınca silinir, +2 İtibar +1 Alageyik.
//                  Söz tutulmadan yolculuk biterse İhanet olur.
//   Gözetlenme   : Karşılaşma/Tüccar kartlarında gizli seçenek +1 bedel (Eşya bedelliyse +1 Eşya, değilse 1 İrade).
//                  "İz kaybettir" (sonraki harekete −1) ya da Fısıldayan Kuyu / Sis Perdesi kartlarıyla silinir. (VARSAYILAN)
//   Gizem        : Bilinmeyenler dışındaki kartlarda bölge açmak 1 Bilgi ister; Bilinmeyenler kartında "sırrı çöz" (1 Bilgi) siler. (VARSAYILAN)

import { GameConfig } from '../core/GameConfig.js';

export const Burden = Object.freeze({
  DEBT: 'Borç', PROMISE: 'Verilen Söz', REGRET: 'Pişmanlık', GUILT: 'Suçluluk', RESPONSIBILITY: 'Sorumluluk / Sır',
  DOUBT: 'Şüphe', FEAR: 'Korku', NIGHTMARE: 'Kâbus/Şüphe', WATCHED: 'Gözetlenme', UNREST: 'Huzursuzluk',
  MYSTERY: 'Gizem', GREED: 'Hırs', BETRAYAL: 'İhanet'
});

const GUILT_DECKS = new Set([1]);                 // Karşılaşmalar
const GUILT_CARDS = new Set(['9.4', '9.5']);      // Köy Tüccarı, Şehir Tüccarı
const SETTLEMENTS = new Set(['village', 'town', 'bigtown']);
const REST_TREE_NODE = 'S10';                     // Yalnız Çınar: "Ulu Çınar"da dinlenmek

export class BurdenEffects {
  // Görünür geri bildirim: bir yük etkisi işleyince dinleyicilere haber verilir (playerIndex, yük, açıklama)
  static #listeners = new Set();
  static onTrigger(fn) { BurdenEffects.#listeners.add(fn); return () => BurdenEffects.#listeners.delete(fn); }
  static #emit(player, name, text) { for (const fn of BurdenEffects.#listeners) fn(player.index, name, text); }

  static has(player, name) {
    return player.bundle.burdens.includes(name);
  }

  // Kart etkisinden gelen kaynak değişimini Manevi Yüklere göre düzeltir. context: { deckId, cardId } (kart değilse null)
  // Dönen: { delta, notes: [yük adları] }
  static adjustCardResource(player, kaynak, delta, context) {
    if (!context) return { delta, notes: [] };
    const notes = [];
    let d = delta;
    const minus = (name) => {
      if (d > 0 && BurdenEffects.has(player, name)) { d = Math.max(0, d - 1); notes.push(name); BurdenEffects.#emit(player, name, `${kaynak} −1`); }
    };
    if (delta > 0) {
      if (kaynak === 'İrade') minus(Burden.REGRET);
      if (kaynak === 'Bilgi') minus(Burden.DOUBT);
      if (kaynak === 'İtibar') {
        if (GUILT_DECKS.has(context.deckId) || GUILT_CARDS.has(context.cardId)) minus(Burden.GUILT);
        minus(Burden.BETRAYAL);
      }
      if (kaynak === 'Alageyik') {
        if (BurdenEffects.has(player, Burden.BETRAYAL)) { d = 0; notes.push(Burden.BETRAYAL); BurdenEffects.#emit(player, Burden.BETRAYAL, 'Alageyik yok'); }
        else minus(Burden.GREED);
      }
    } else if (delta < 0 && kaynak === 'İrade' && BurdenEffects.has(player, Burden.RESPONSIBILITY)) {
      d = Math.min(0, d + 1);
      notes.push(Burden.RESPONSIBILITY);
      BurdenEffects.#emit(player, Burden.RESPONSIBILITY, 'İrade kaybı −1');
    }
    return { delta: d, notes };
  }

  // İrade şartlarında ve dağda sayılan İrade
  static effectiveWill(player) {
    return player.resources.get('İrade') - (BurdenEffects.has(player, Burden.FEAR) ? 1 : 0);
  }

  // Tüccar bedellerine ek
  static merchantExtra(player) {
    return (BurdenEffects.has(player, Burden.DEBT) ? 1 : 0) + (BurdenEffects.has(player, Burden.GREED) ? 1 : 0);
  }

  // Dinlenince: enerji kazancı ve silinen yükler (Huzursuzluk ve Kâbus dinlenme verimini 1'er düşürür)
  static rest(player, gain, nodeId) {
    let amount = gain;
    const notes = [];
    if (BurdenEffects.has(player, Burden.UNREST)) { amount -= 1; notes.push(Burden.UNREST); BurdenEffects.#emit(player, Burden.UNREST, 'dinlenme −1'); }
    if (BurdenEffects.has(player, Burden.NIGHTMARE)) { amount -= 1; notes.push(Burden.NIGHTMARE); BurdenEffects.#emit(player, Burden.NIGHTMARE, 'dinlenme −1'); }
    const before = player.energy;
    player.energy = Math.min(GameConfig.character.energy.max, before + Math.max(0, amount));
    const olan = player.energy - before;
    const tavan = olan < Math.max(0, amount); // bar doldu, fazlası boşa gitti
    const choice = 'Enerji';
    const removed = [];
    if (player.bundle.removeBurden(Burden.FEAR)) removed.push(Burden.FEAR);
    if (nodeId === REST_TREE_NODE && player.bundle.removeBurden(Burden.NIGHTMARE)) removed.push(Burden.NIGHTMARE);
    return { kaynak: choice, olan, notes, removed, tavan };
  }

  // Gönüllü iyilik (kavşağa eşya bırakmak / yol arkadaşına hediye): silinen yükler
  static voluntaryDrop(player) {
    return player.bundle.removeBurden(Burden.GREED) ? [Burden.GREED] : [];
  }

  static gift(player) {
    const removed = [];
    for (const name of [Burden.GUILT, Burden.GREED]) if (player.bundle.removeBurden(name)) removed.push(name);
    return removed;
  }

  // Şüpheyi 1 Bilgi harcayıp gider
  static canVerifyDoubt(player) {
    return BurdenEffects.has(player, Burden.DOUBT) && player.resources.get('Bilgi') >= 1;
  }

  static verifyDoubt(player) {
    if (!BurdenEffects.canVerifyDoubt(player)) throw new Error('Şüphe yok ya da Bilgi yetmiyor.');
    player.resources.add('Bilgi', -1);
    player.bundle.removeBurden(Burden.DOUBT);
  }

  // Gözetlenme: gizli seçeneğin ek bedeli. hiddenResult: gizli seçeneğin sonucu. Dönen null | { kaynak, miktar }
  static watchedCost(player, deckId, hiddenResult) {
    const cfg = GameConfig.burdens;
    if (!BurdenEffects.has(player, Burden.WATCHED) || !cfg.watchedDecks.includes(deckId)) return null;
    const itemCost = (hiddenResult?.etkiler ?? []).some((e) => e.kaynak === 'Eşya' && e.delta < 0);
    return itemCost ? { kaynak: 'Eşya', miktar: 1 } : { kaynak: 'İrade', miktar: 1 };
  }

  // Gözetlenme: zar atmadan iz kaybettir (sonraki hareket −1)
  static canLoseTrail(player) {
    return BurdenEffects.has(player, Burden.WATCHED);
  }

  static loseTrail(player) {
    if (!BurdenEffects.canLoseTrail(player)) throw new Error('Gözetlenme yok.');
    player.bundle.removeBurden(Burden.WATCHED);
    player.movementPenalty += GameConfig.burdens.watchedTrailCost;
  }

  // Fısıldayan Kuyu / Sis Perdesi kartı Gözetlenmeyi siler
  static clearWatchedByCard(player, cardId) {
    if (!GameConfig.burdens.watchedClearCards.includes(cardId)) return false;
    return player.bundle.removeBurden(Burden.WATCHED);
  }

  // Gizem: Bilinmeyenler dışındaki bir kartın bölge açma etkisi. Dönen null (bedel yok) | 'odendi' | 'yetmedi'
  static payMysteryReveal(player, deckId) {
    const cfg = GameConfig.burdens;
    if (typeof deckId !== 'number' || deckId === cfg.mysteryFreeDeck || !BurdenEffects.has(player, Burden.MYSTERY)) return null;
    if (player.resources.get('Bilgi') < cfg.mysteryRevealCost) {
      BurdenEffects.#emit(player, Burden.MYSTERY, 'bölge açılmadı');
      return 'yetmedi';
    }
    player.resources.add('Bilgi', -cfg.mysteryRevealCost);
    BurdenEffects.#emit(player, Burden.MYSTERY, `Bilgi −${cfg.mysteryRevealCost}`);
    return 'odendi';
  }

  // Gizem: Bilinmeyenler kartında sırrı çöz
  static canSolveMystery(player, deckId) {
    const cfg = GameConfig.burdens;
    return deckId === cfg.mysteryFreeDeck && BurdenEffects.has(player, Burden.MYSTERY)
      && player.resources.get('Bilgi') >= cfg.mysterySolveCost;
  }

  static solveMystery(player) {
    const olan = player.resources.add('Bilgi', -GameConfig.burdens.mysterySolveCost);
    player.bundle.removeBurden(Burden.MYSTERY);
    return olan;
  }

  // Verilen Söz: hedefi yoksa en yakın yerleşimi hedef yap (graph ile adım uzaklığı)
  static assignPromise(graph, player) {
    if (!BurdenEffects.has(player, Burden.PROMISE)) {
      player.promiseTarget = null;
      return null;
    }
    if (player.promiseTarget) return player.promiseTarget;
    const here = graph.canonicalId(player.position.nodeId);
    const dist = new Map();
    if (here) dist.set(here, 0);
    else {
      const road = graph.getRoad(player.position.roadCode);
      const ahead = road.from === player.position.fromNodeId ? road.to : road.from;
      dist.set(ahead, road.steps - player.position.step);
    }
    const open = [...dist.keys()];
    while (open.length) {
      open.sort((a, b) => dist.get(a) - dist.get(b));
      const current = open.shift();
      for (const { code, toward } of graph.exitsFrom(current)) {
        const d = dist.get(current) + graph.getRoad(code).steps;
        if (d < (dist.get(toward) ?? Infinity)) { dist.set(toward, d); if (!open.includes(toward)) open.push(toward); }
      }
    }
    let best = null;
    for (const [id, d] of dist) {
      if (id === here || !SETTLEMENTS.has(graph.getNode(id).kind)) continue;
      if (!best || d < best.d) best = { id, d };
    }
    player.promiseTarget = best?.id ?? null;
    return player.promiseTarget;
  }

  // Yürüyüşte hedefe vardı mı? Vardıysa söz tutulur
  static checkPromise(player, trail) {
    if (!player.promiseTarget || !trail.includes(player.promiseTarget)) return null;
    player.bundle.removeBurden(Burden.PROMISE);
    const target = player.promiseTarget;
    player.promiseTarget = null;
    return { hedef: target, itibar: player.resources.add('İtibar', 2), alageyik: player.alignment.add('Alageyik', 1) };
  }

  // Yolculuk bitti, söz tutulmadı: İhanet
  static breakPromiseOnFinish(player) {
    if (!BurdenEffects.has(player, Burden.PROMISE)) return false;
    player.bundle.removeBurden(Burden.PROMISE);
    player.bundle.addBurden(Burden.BETRAYAL);
    player.promiseTarget = null;
    return true;
  }
}
