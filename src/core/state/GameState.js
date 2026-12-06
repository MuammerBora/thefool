// BUDALA — Oyunun bütün durumu
// Kayda giren her şey buradadır: mod, yolcular, sıra kimde, kaçıncı tur, son zarlar, kısa olay günlüğü.
// toJSON / fromJSON ile kayda çevrilir. Kayıt biçimi değişirse SCHEMA_VERSION artırılır.

import { PlayerState } from './PlayerState.js';

export const SCHEMA_VERSION = 1;
// Kural sürümü: 2 = çift mod "birlikte yürüyüş" (2026-12-05). Eski kayıtlarda "çift" ayrı yürüyordu: "çok kişi" olarak açılır.
export const RULES_VERSION = 2;

// Turun hangi aşamasında olduğumuz
export const TurnPhase = Object.freeze({
  AWAIT_ROLL: 'zar_bekleniyor', // sıradaki yolcu zar atacak
  ACTING: 'oynaniyor',          // zar atıldı: yürüme (state.move) ve kartlar bu aşamada
  GAME_OVER: 'bitti'            // bütün yolcular bir # noktasına vardı
});

const MAX_LOG = 60;

export class GameState {
  constructor({
    id, modeId, players, currentPlayerIndex = 0, round = 1,
    phase = TurnPhase.AWAIT_ROLL, lastRoll = null, log = [],
    cardQueue = [],
    move = null,
    groundItems = {},
    itemUsed = false,
    swapUsed = false,
    tradeOffer = null,
    theftAttempt = null,
    locationVisit = null,
    createdAt, updatedAt
  }) {
    this.id = id;
    this.modeId = modeId;
    this.players = players;
    this.currentPlayerIndex = currentPlayerIndex;
    this.round = round;           // tur: bütün yolcular birer kez oynayınca artar
    this.phase = phase;
    this.lastRoll = lastRoll;     // { playerIndex, movement, fate, effectiveMovement, deckId }
    this.log = [...log];
    // Açılmayı bekleyen kartlar (ilk eleman ekranda). Kart çözülmeden tur bitmez.
    this.cardQueue = cardQueue.map((c) => structuredClone(c));
    // Bu turun yürüyüşü (FAZ 4): kalan puan, yön seçimi bekleniyor mu, kutu/deste kartı çekildi mi
    this.move = move ? structuredClone(move) : null;
    // Kavşakta ve köprü başında bırakılan eşyalar: yer -> [eşya] (FAZ 5'te başkaları bulabilecek)
    this.groundItems = structuredClone(groundItems);
    this.itemUsed = itemUsed; // bu tur eşya kullanıldı mı (tur başına 1)
    this.swapUsed = swapUsed; // bu tur takas teklifi verildi mi (tur başına 1)
    // Bekleyen takas teklifi: { from, to, give: { item, res }, want: { item, res }, round }
    this.tradeOffer = tradeOffer ? structuredClone(tradeOffer) : null;
    // Engellenebilir çalma girişimi (hedef yüksek Kurt): { from, to, itemId, itemName }
    this.theftAttempt = theftAttempt ? structuredClone(theftAttempt) : null;
    // Açık mekân etkileşimi (LocationEvents): kapanmadan tur bitmez
    this.locationVisit = locationVisit ? structuredClone(locationVisit) : null;
    this.createdAt = createdAt;
    this.updatedAt = updatedAt;
  }

  // Yeni oyun: GameSetup'tan başlangıç durumu
  static create(setup, { id, now }) {
    return new GameState({
      id,
      modeId: setup.modeId,
      players: setup.players.map((p) => PlayerState.fromSetupPlayer(p)),
      createdAt: now,
      updatedAt: now
    });
  }

  get activeCard() {
    return this.cardQueue[0] ?? null;
  }

  get currentPlayer() {
    return this.players[this.currentPlayerIndex];
  }

  // Olay günlüğüne kısa kayıt (son 60 olay tutulur)
  addLog(type, data = {}) {
    this.log.push({ type, round: this.round, playerIndex: this.currentPlayerIndex, ...data });
    if (this.log.length > MAX_LOG) this.log.splice(0, this.log.length - MAX_LOG);
  }

  // Kayıtlı oyunlar listesinde gösterilecek özet
  summary() {
    return {
      id: this.id,
      modeId: this.modeId,
      names: this.players.map((p) => p.name),
      round: this.round,
      currentName: this.currentPlayer.name,
      phase: this.phase,
      updatedAt: this.updatedAt
    };
  }

  toJSON() {
    return {
      schema: SCHEMA_VERSION,
      rulesVersion: RULES_VERSION,
      id: this.id,
      modeId: this.modeId,
      players: this.players.map((p) => p.toJSON()),
      currentPlayerIndex: this.currentPlayerIndex,
      round: this.round,
      phase: this.phase,
      lastRoll: this.lastRoll,
      log: this.log,
      cardQueue: this.cardQueue.map((c) => structuredClone(c)),
      move: this.move ? structuredClone(this.move) : null,
      groundItems: structuredClone(this.groundItems),
      itemUsed: this.itemUsed,
      swapUsed: this.swapUsed,
      tradeOffer: this.tradeOffer ? structuredClone(this.tradeOffer) : null,
      theftAttempt: this.theftAttempt ? structuredClone(this.theftAttempt) : null,
      locationVisit: this.locationVisit ? structuredClone(this.locationVisit) : null,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt
    };
  }

  // Kayıttan geri kurar; bozuk ya da tanınmayan kayıtta açıklayıcı hata verir
  static fromJSON(data) {
    if (!data || typeof data !== 'object') throw new Error('Kayıt okunamadı.');
    if ((data.rulesVersion ?? 1) < 2 && data.modeId === 'couple') data = { ...data, modeId: 'multi' };
    if (data.schema !== SCHEMA_VERSION) throw new Error(`Bu kayıt farklı bir sürümden (sürüm ${data.schema}).`);
    if (!data.id || !Array.isArray(data.players) || data.players.length === 0) {
      throw new Error('Kayıt eksik ya da bozuk.');
    }
    const players = data.players.map((p) => PlayerState.fromJSON(p));
    if (data.currentPlayerIndex < 0 || data.currentPlayerIndex >= players.length) {
      throw new Error('Kayıtta sıra bilgisi bozuk.');
    }
    return new GameState({ ...data, players });
  }
}
