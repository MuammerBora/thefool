// BUDALA — Yolcular arası takas (FAZ 6, FAZ 7'de teklif usulüne geçti)
// (KESIN, 2026-12-05) İki yolcu aynı bölgedeyse ve aralarında en çok 3 kutu varsa takas edebilir (Proximity).
// (KESIN, 2026-12-05) Takas doğrudan yapılmaz: teklif verilir, yol arkadaşı kendi sırasında kabul ya da ret eder.
//   Eşya ve kaynaklar (Bilgi, İtibar, İrade, Güç) takas edilir; Alageyik/Kurt ve Tüccar Dostluğu edilmez.
// (VARSAYILAN, Claude) Tur başına 1 teklif. Teklif, yol arkadaşı turunu cevaplamadan bitirirse düşer.
//   Kabul anında iki taraf yine yakın olmalı, verilecekler hâlâ elde ve bohçalarda yer olmalı.
//   Karşılığında bir şey istenmeyen ve eşya içeren teklif "karşılıksız" sayılır: Suçluluk ve Hırs kalkar (kart verisi).
// Zamanlama eşya kullanmakla aynı: zar atmadan önce ya da yürüyüş ve kartlar bitince.

import { TurnPhase } from '../core/state/GameState.js';
import { GameConfig } from '../core/GameConfig.js';
import { BurdenEffects } from './BurdenEffects.js';
import { Proximity } from './Proximity.js';
import { AlignmentPerks } from './AlignmentPerks.js';

const emptySide = () => ({ item: null, res: {} });

export class PlayerTrade {
  #graph;

  constructor(graph) {
    this.#graph = graph;
  }

  // (KESIN) Tam Alageyik (25) olan çift/çok kişide her yerden takas edebilir
  static #fullStag(p) {
    return AlignmentPerks.level(p, 'Alageyik') >= GameConfig.alignment.perks.fullAt;
  }

  #reachable(a, b) {
    return Proximity.between(this.#graph, a, b).yakin || PlayerTrade.#fullStag(a) || PlayerTrade.#fullStag(b);
  }

  // Sırası gelen yolcunun takas edebileceği yol arkadaşları (yakın ya da biri tam Alageyik; yasak/lanet yoksa)
  partners(state) {
    const me = state.currentPlayer;
    return state.players.filter((p) => p !== me && !p.finished && !me.finished && this.#reachable(me, p)
      && !p.banditCurse && p.tradeBanTurns === 0);
  }

  // Yakındaki (aynı bölge, en çok 3 kutu) yol arkadaşları: çalma için
  nearby(state) {
    const me = state.currentPlayer;
    return state.players.filter((p) => p !== me && !p.finished && !me.finished && Proximity.between(this.#graph, me, p).yakin);
  }

  // Bekleyen teklif (yoksa null)
  offer(state) {
    return state.tradeOffer ?? null;
  }

  // Sırası gelenin cevaplaması gereken teklif
  incoming(state) {
    const o = this.offer(state);
    return o && o.to === state.currentPlayerIndex ? o : null;
  }

  #timing(state) {
    if (state.activeCard) return 'kart_acik';
    if (state.phase === TurnPhase.GAME_OVER) return 'bitti';
    if (state.phase === TurnPhase.ACTING && !state.move?.settled) return 'yuruyus';
    return null;
  }

  // Teklif verilemiyorsa sebebi
  problem(state) {
    if (state.players.length < 2) return 'tek';
    const o = this.offer(state);
    if (o && o.from === state.currentPlayerIndex) return 'bekliyor';
    if (state.currentPlayer.banditCurse) return 'lanet';
    if (state.currentPlayer.tradeBanTurns > 0) return 'yasak';
    if (state.swapUsed) return 'kullanildi';
    const t = this.#timing(state);
    if (t) return t;
    if (!this.partners(state).length) return 'uzak';
    return null;
  }

  static #normalize(side = {}) {
    const res = {};
    for (const k of GameConfig.trade.resources) {
      const n = Math.max(0, Math.trunc(Number(side.res?.[k]) || 0));
      if (n) res[k] = n;
    }
    return { item: side.item || null, res };
  }

  static isEmpty(side) {
    return !side.item && Object.keys(side.res).length === 0;
  }

  // Taraflardan biri verdiğini karşılayamıyor ya da yer yoksa sebebi
  #validate(state, from, to, give, want) {
    if (PlayerTrade.isEmpty(give) && PlayerTrade.isEmpty(want)) return 'bos';
    if (!this.#reachable(from, to)) return 'uzak';
    if (from.banditCurse || to.banditCurse) return 'lanet';
    const giveItem = give.item ? from.bundle.items.find((i) => i.id === give.item) : null;
    const wantItem = want.item ? to.bundle.items.find((i) => i.id === want.item) : null;
    if ((give.item && !giveItem) || (want.item && !wantItem)) return 'esya_yok';
    for (const [k, n] of Object.entries(give.res)) if (from.resources.get(k) < n) return 'kaynak_yok';
    for (const [k, n] of Object.entries(want.res)) if (to.resources.get(k) < n) return 'kaynak_yok';
    const gw = giveItem?.weight ?? 0;
    const ww = wantItem?.weight ?? 0;
    if (from.bundle.load - gw + ww > from.bundle.capacity && ww > gw) return 'yer_yok';
    if (to.bundle.load - ww + gw > to.bundle.capacity && gw > ww) return 'yer_yok';
    return null;
  }

  // Teklif ver: give = verdiklerin, want = istediklerin ({ item: id|null, res: { İrade: 1 } })
  propose(state, partnerIndex, give, want) {
    const problem = this.problem(state);
    if (problem) throw new Error(`Teklif şu an verilemez (${problem}).`);
    const me = state.currentPlayer;
    const other = this.partners(state).find((p) => p.index === partnerIndex);
    if (!other) throw new Error('Bu yolcu yeterince yakın değil.');
    const g = PlayerTrade.#normalize(give);
    const w = PlayerTrade.#normalize(want);
    const bad = this.#validate(state, me, other, g, w);
    if (bad) throw new Error(`Teklif geçersiz (${bad}).`);
    state.tradeOffer = { from: me.index, to: other.index, give: g, want: w, round: state.round };
    state.swapUsed = true;
    state.addLog('teklif', { veren: me.index, alan: other.index });
    return state.tradeOffer;
  }

  // Teklifi veren geri alır
  cancel(state) {
    const o = this.offer(state);
    if (!o || o.from !== state.currentPlayerIndex) throw new Error('Geri alınacak teklif yok.');
    state.tradeOffer = null;
    state.addLog('teklif_geri', { veren: o.from });
  }

  // Cevaplayan için: kabul edilirse ne olur, olmazsa sebebi
  acceptProblem(state) {
    const o = this.incoming(state);
    if (!o) return 'teklif_yok';
    const t = this.#timing(state);
    if (t) return t;
    return this.#validate(state, state.players[o.from], state.players[o.to], o.give, o.want);
  }

  accept(state) {
    const problem = this.acceptProblem(state);
    if (problem) throw new Error(`Teklif kabul edilemez (${problem}).`);
    const o = state.tradeOffer;
    const from = state.players[o.from];
    const to = state.players[o.to];
    const given = o.give.item ? from.bundle.removeItem(o.give.item) : null;
    const taken = o.want.item ? to.bundle.removeItem(o.want.item) : null;
    if (taken) from.bundle.addItem(taken);
    if (given) to.bundle.addItem(given);
    for (const [k, n] of Object.entries(o.give.res)) { from.resources.add(k, -n); to.resources.add(k, n); }
    for (const [k, n] of Object.entries(o.want.res)) { to.resources.add(k, -n); from.resources.add(k, n); }
    const gift = PlayerTrade.isEmpty(o.want) && given !== null;
    const removed = gift ? BurdenEffects.gift(from) : [];
    state.tradeOffer = null;
    state.addLog('takas', { veren: from.index, alan: to.index });
    return { offer: o, from, to, given, taken, gift, removed };
  }

  reject(state) {
    const o = this.incoming(state);
    if (!o) throw new Error('Cevaplanacak teklif yok.');
    state.tradeOffer = null;
    state.addLog('teklif_ret', { veren: o.from, alan: o.to });
    return o;
  }

  // Cevaplayan turunu bitirirken cevapsız teklif düşer; cevaplanmayan çalma girişimi gerçekleşir
  expireOnTurnEnd(state) {
    const t = state.theftAttempt;
    if (t && t.to === state.currentPlayerIndex) this.#completeTheft(state, t);
    const o = this.incoming(state);
    if (!o) return null;
    state.tradeOffer = null;
    state.addLog('teklif_dustu', { veren: o.from, alan: o.to });
    return o;
  }

  // ---- Yol arkadaşından çalma (KESIN, 2026-12-05) ----
  // Tam Kurt (25), yakındaki yol arkadaşından 1 eşya çalabilir.
  //   Hedef yüksek Alageyik (16+): çalınamaz. Hedef yüksek Kurt (16+): girişimi görür, kendi sırasında engelleyebilir.
  //   Hedef düşük seviye (Kurt ya da Alageyik): görür ama engelleyemez.
  //   Her çalış: 7 tur takas yasağı. En çok 3 kez; 3.'den sonra "Yol Haydudu" laneti.
  stealProblem(state, target) {
    const me = state.currentPlayer;
    const c = GameConfig.trade.theft;
    if (AlignmentPerks.level(me, 'Kurt') < GameConfig.alignment.perks.fullAt) return 'tam_kurt_degil';
    if (me.banditCurse || me.partnerThefts >= c.maxThefts) return 'lanet';
    if (me.tradeBanTurns > 0) return 'yasak';
    if (state.theftAttempt) return 'bekliyor';
    const t = this.#timing(state);
    if (t) return t;
    if (!Proximity.between(this.#graph, me, target).yakin) return 'uzak';
    if (AlignmentPerks.level(target, 'Alageyik') >= GameConfig.alignment.perks.highAt) return 'korunuyor';
    if (!target.bundle.items.length) return 'esya_yok';
    return null;
  }

  canBlock(target) {
    return AlignmentPerks.level(target, 'Kurt') >= GameConfig.alignment.perks.highAt;
  }

  steal(state, targetIndex, itemId) {
    const target = state.players[targetIndex];
    const problem = this.stealProblem(state, target);
    if (problem) throw new Error(`Çalınamaz (${problem}).`);
    const item = target.bundle.items.find((i) => i.id === itemId);
    if (!item) throw new Error('Eşya bulunamadı (esya_yok).');
    if (!state.currentPlayer.bundle.canAdd(item.weight)) throw new Error('Bohçanda yer yok (yer_yok).');
    const attempt = { from: state.currentPlayerIndex, to: targetIndex, itemId, itemName: item.name };
    if (this.canBlock(target)) {
      state.theftAttempt = attempt; // hedef kendi sırasında engeller ya da bırakır
      state.addLog('calma_girisimi', attempt);
      return { pending: true, ...attempt };
    }
    return { pending: false, ...this.#completeTheft(state, attempt) };
  }

  // Hedefin cevaplaması gereken çalma girişimi
  incomingTheft(state) {
    const t = state.theftAttempt;
    return t && t.to === state.currentPlayerIndex ? t : null;
  }

  answerTheft(state, block) {
    const t = this.incomingTheft(state);
    if (!t) throw new Error('Cevaplanacak çalma girişimi yok.');
    if (block) {
      state.theftAttempt = null;
      state.addLog('calma_engellendi', t);
      return { blocked: true, ...t };
    }
    return { blocked: false, ...this.#completeTheft(state, t) };
  }

  #completeTheft(state, t) {
    state.theftAttempt = null;
    const thief = state.players[t.from];
    const target = state.players[t.to];
    const item = target.bundle.items.find((i) => i.id === t.itemId);
    const c = GameConfig.trade.theft;
    if (!item || !thief.bundle.canAdd(item.weight)) return { done: false, ...t };
    thief.bundle.addItem(target.bundle.removeItem(item.id));
    thief.partnerThefts += 1;
    thief.tradeBanTurns = c.banTurns;
    if (thief.partnerThefts >= c.maxThefts) thief.banditCurse = true;
    state.addLog('calindi_arkadastan', t);
    (state.notices ??= []).push({ playerIndex: target.index, key: 'calma.goruldu', vars: { a: thief.name, esya: item.name } });
    return { done: true, ...t, curse: thief.banditCurse };
  }
}
