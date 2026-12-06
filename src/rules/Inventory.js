// BUDALA — Bohça kuralları (FAZ 5)
// Eşya kullanmak, kavşakta yerden eşya almak, fazla yükü bırakmak.
//
// (VARSAYILAN, kararlar 17) Eşya yalnız kendi sıranda kullanılır: zar atmadan önce ya da yürüyüş ve kartlar bittikten
//   sonra; tur başına en çok 1 eşya. Çift modda önden giden kullanır (diğeri kendi öne geçtiği turda).
// (Belge) Kavşakta en çok 1 eşya bırakılır, 1 eşya alınır. Bırakılan eşyayı başka yolcu da bulabilir.
// (Belge/VARSAYILAN) Kapasite düşüp yük aşarsa (at kaybı, Manevi Yük) fazlası bırakılır: kavşakta yere düşer,
//   yolda kaybolur. Bırakmadan tur bitmez (bırakılacak eşya kalmadıysa engel olmaz).

import { ItemCatalog, ItemKind } from '../items/ItemCatalog.js';
import { TurnPhase } from '../core/state/GameState.js';
import { MoveStatus } from './MovementEngine.js';
import { Errands } from './Errands.js';

const TOWN_KINDS = new Set(['village', 'town', 'bigtown']);

export class Inventory {
  #graph;
  #applier;
  #mapEffects;
  #movement;

  constructor({ graph, applier, mapEffects, movement }) {
    this.#graph = graph;
    this.#applier = applier;
    this.#mapEffects = mapEffects;
    this.#movement = movement;
  }

  // Bohçası şu an açılabilen yolcular (çift modda ikisi)
  partyOf(state) {
    return state.move ? this.#movement.party(state) : [state.currentPlayer];
  }

  // Şu an eşya kullanma zamanı mı? (sebep döner; uygunsa null)
  #timingProblem(state) {
    if (state.phase === TurnPhase.GAME_OVER) return 'bitti';
    if (state.itemUsed) return 'bu_tur_kullanildi';
    if (state.activeCard) return 'kart_acik';
    if (state.phase === TurnPhase.ACTING && !state.move?.settled) return 'yuruyus';
    return null;
  }

  // Bu eşya şimdi kullanılabilir mi? { ok, sebep }
  canUse(state, item) {
    const entry = ItemCatalog.get(item.id);
    if (!entry?.kullan) return { ok: false, sebep: 'kullanilmaz' };
    if (entry.tur === ItemKind.ONCE && item.used) return { ok: false, sebep: 'kullanildi' };
    const player = state.currentPlayer;
    if (!player.bundle.items.some((i) => i.id === item.id && (entry.tur !== ItemKind.ONCE || !i.used))) {
      return { ok: false, sebep: 'senin_degil' };
    }
    if (entry.kullan.yer === 'kasaba' && !this.#atTown(player)) return { ok: false, sebep: 'kasaba_gerek' };
    const timing = this.#timingProblem(state);
    if (timing) return { ok: false, sebep: timing };
    return { ok: true, sebep: null };
  }

  // Sırası gelen yolcu eşyayı kullanır. Dönen: { item, entry, changes, effects }
  use(state, itemId) {
    const player = state.currentPlayer;
    const item = player.bundle.items.find((i) => i.id === itemId && !i.used) ?? player.bundle.items.find((i) => i.id === itemId);
    if (!item) throw new Error('Bohçada böyle bir eşya yok.');
    const check = this.canUse(state, item);
    if (!check.ok) throw new Error(`Eşya şu an kullanılamaz (${check.sebep}).`);
    const entry = ItemCatalog.get(itemId);

    // Önce eşya bohçadan çıkar (sandık açılınca yer açılsın), sonra etki
    if (entry.tur === ItemKind.ONCE) player.bundle.markUsed(itemId);
    else player.bundle.removeItem(itemId);
    const { changes } = this.#applier.applyResult({ metin: '', etkiler: entry.kullan.etkiler }, player);
    const effects = this.#mapEffects.applyPending(state);

    state.itemUsed = true;
    state.addLog('esya_kullanildi', { esya: entry.ad });
    return { item, entry, changes, effects };
  }

  // Yolcunun durduğu düğümdeki yerde duran eşyalar
  groundAt(state) {
    const nodeId = this.#graph.canonicalId(state.currentPlayer.position.nodeId);
    return nodeId ? [...(state.groundItems[nodeId] ?? [])] : [];
  }

  // Kavşakta 1 eşya alınabilir mi?
  canPickUp(state) {
    const move = state.move;
    if (!move || move.pickUsed || state.activeCard) return false;
    if (move.status !== MoveStatus.DONE && move.status !== MoveStatus.CHOOSE_EXIT) return false;
    return this.groundAt(state).length > 0;
  }

  // Yerdeki index'inci eşyayı ownerIndex yolcusu alır (yer yoksa hata)
  pickUp(state, index, ownerIndex = state.currentPlayerIndex) {
    if (!this.canPickUp(state)) throw new Error('Burada eşya alınamaz.');
    const owner = this.partyOf(state).find((p) => p.index === ownerIndex);
    if (!owner) throw new Error('Bu yolcu burada değil.');
    const nodeId = this.#graph.canonicalId(state.currentPlayer.position.nodeId);
    const ground = state.groundItems[nodeId];
    const item = ground?.[index];
    if (!item) throw new Error('Yerde böyle bir eşya yok.');
    if (!owner.bundle.addItem(item)) throw new Error('Bohçada yer yok.');
    ground.splice(index, 1);
    if (!ground.length) delete state.groundItems[nodeId];
    state.move.pickUsed = true;
    state.addLog('esya_alindi', { yer: nodeId, esya: item.name, yolcu: owner.index });
    return item;
  }

  // Yükü kapasitesini aşan ve bırakacak eşyası olan yolcular
  overloaded(state) {
    return state.players.filter((p) => p.bundle.overloaded && p.bundle.items.length > 0);
  }

  // Fazla yük: eşya bırak (kavşak hakkından sayılmaz). Kavşakta yere düşer, yolda kaybolur.
  dropOverload(state, playerIndex, itemId) {
    const player = state.players[playerIndex];
    if (!player?.bundle.overloaded) throw new Error('Bu yolcunun yükü fazla değil.');
    if (!Errands.droppable(player, itemId)) throw new Error('Emanet bırakılamaz: önce başka eşya bırak.');
    const item = player.bundle.removeItem(itemId);
    if (!item) throw new Error('Bohçada böyle bir eşya yok.');
    const nodeId = this.#graph.canonicalId(player.position.nodeId);
    if (nodeId) (state.groundItems[nodeId] ??= []).push(item);
    else player.lostItems.push(item);
    state.addLog('fazla_yuk_birakildi', { esya: item.name, yolcu: playerIndex, yer: nodeId ?? 'yol' });
    return { item, where: nodeId ? 'yer' : 'kayip' };
  }

  // Kaval: köy/kasabada durunca +1 İtibar (turun yürüyüşü bitince TurnFlow çağırır)
  townBonus(state) {
    const move = state.move;
    const leader = state.currentPlayer;
    if (!move || !move.trail.length || !this.#atTown(leader)) return [];
    const results = [];
    for (const member of this.partyOf(state)) {
      const bonus = ItemCatalog.passiveOf(member, 'kasaba_itibar');
      if (!bonus) continue;
      const olan = member.resources.add('İtibar', bonus);
      results.push({ playerIndex: member.index, olan });
    }
    return results;
  }

  #atTown(player) {
    const nodeId = player.position.nodeId;
    return Boolean(nodeId && TOWN_KINDS.has(this.#graph.getNode(nodeId)?.kind));
  }
}
