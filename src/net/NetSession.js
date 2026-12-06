// BUDALA — Çevrimiçi oyun oturumu (FAZ 10). Oyun ekranı ile oda deposu arasında:
// - Kimlik: her sekme bir istemci (sessionStorage; sayfa yenilense de aynı). Koltuk anahtarları localStorage'da
//   (aynı tarayıcıdan bağlantı yeniden açılınca koltuğa kendiliğinden dönülür).
// - Nabız: 5 sn'de bir; 15 sn gelmeyen koltuk "bağlantı koptu" görünür, oyun onun sırasında bekler.
// - Oyun: yerel hamleden (GameEvents) sonra durumun tamamı yeni sürüm olarak yazılır; başkasının yazdığı sürüm gelince
//   ekrana uygulanır. Yalnız sırası gelenin cihazı oynar (canAct).

import { Room } from './Room.js';
import { GameEvent } from '../core/GameEvents.js';

const PUSH_EVENTS = [
  GameEvent.DICE_ROLLED, GameEvent.FATE_CHOSEN, GameEvent.CARD_DRAWN, GameEvent.CARD_RESOLVED, GameEvent.CARD_FINISHED,
  GameEvent.TURN_ENDED, GameEvent.MOVED, GameEvent.MAP_CHANGED, GameEvent.ITEM_CHANGED
];
export const HEARTBEAT_MS = 5000;

export class NetSession {
  #store;
  #code;
  #clientId;
  #meta = null;
  #presence = {};
  #version = 0;
  #offs = [];
  #beat = null;
  #pushTimer = null;
  #pending = null;
  #listeners = new Set();

  constructor(store, code, clientId) {
    this.#store = store;
    this.#code = code;
    this.#clientId = clientId;
  }

  // Sekme kimliği
  static clientId(storage = globalThis.sessionStorage) {
    let id = storage?.getItem('budala.istemci');
    if (!id) {
      id = `i${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
      storage?.setItem('budala.istemci', id);
    }
    return id;
  }

  // Bu tarayıcıda bu odanın koltuk anahtarı
  static token(code, storage = globalThis.localStorage) {
    try { return JSON.parse(storage?.getItem(`budala.oda.${code}`) ?? 'null')?.anahtar ?? null; } catch { return null; }
  }

  static saveToken(code, seat, token, storage = globalThis.localStorage) {
    storage?.setItem(`budala.oda.${code}`, JSON.stringify({ koltuk: seat, anahtar: token }));
  }

  get code() { return this.#code; }
  get clientId() { return this.#clientId; }
  get meta() { return this.#meta; }
  get presence() { return this.#presence; }
  get version() { return this.#version; }
  get seats() { return Room.seatsOf(this.#meta, this.#clientId); }
  get isOwner() { return this.#meta?.sahip === this.#clientId; }

  canAct(state) {
    return this.seats.includes(state.currentPlayerIndex);
  }

  // Oda bilgisi ve nabızları izle; değişince dinleyiciler çağrılır
  start() {
    this.#offs.push(this.#store.watch(Room.path(this.#code, 'meta'), (meta) => {
      this.#meta = meta;
      // Koltuğa oturduysak anahtarı sakla (yeniden bağlanmak için)
      const mine = meta?.koltuklar?.findIndex((s) => s?.istemci === this.#clientId) ?? -1;
      if (mine >= 0 && meta.koltuklar[mine].anahtar) NetSession.saveToken(this.#code, mine, meta.koltuklar[mine].anahtar);
      this.#notify();
    }));
    this.#offs.push(this.#store.watch(Room.path(this.#code, 'nabiz'), (beats) => { this.#presence = beats ?? {}; this.#notify(); }));
    const beat = () => Room.heartbeat(this.#store, this.#code, this.#clientId).catch(() => {});
    beat();
    this.#beat = setInterval(beat, HEARTBEAT_MS);
    // Telefon: ekran kapanınca ya da başka uygulamaya geçince tarayıcı zamanlayıcıları durdurur; sayfa öne gelir gelmez
    // nabız gider (öbürlerinde "bağlantısı koptu" hemen kalkar). Firebase dinleyicileri kendiliğinden yeniden bağlanır.
    if (typeof document !== 'undefined') {
      const onVisible = () => { if (document.visibilityState === 'visible') beat(); };
      document.addEventListener('visibilitychange', onVisible);
      this.#offs.push(() => document.removeEventListener('visibilitychange', onVisible));
    }
    return this;
  }

  onChange(cb) {
    this.#listeners.add(cb);
    return () => this.#listeners.delete(cb);
  }

  #notify() {
    for (const cb of this.#listeners) cb(this);
  }

  connected(seatIndex) {
    return Room.connected(this.#meta?.koltuklar?.[seatIndex], this.#presence);
  }

  // Oyun ekranına bağlan. apply(json, surum): uzaktaki yeni durum; getState(): yereldeki durum
  attachGame({ events, getState, apply, onConflict = () => {} }) {
    this.#offs.push(this.#store.watch(Room.path(this.#code, 'oyun'), (game) => {
      if (!game || game.surum <= this.#version) return;
      this.#version = game.surum;
      if (game.yazan === this.#clientId && this.#pending === null) return; // kendi yazdığımız
      apply(game.json, game.surum);
    }));
    for (const name of PUSH_EVENTS) {
      this.#offs.push(events.on(name, () => this.#schedulePush(getState, onConflict, apply)));
    }
  }

  // İlk açılış: odadaki son durum
  async load() {
    const game = await this.#store.read(Room.path(this.#code, 'oyun'));
    if (game) this.#version = game.surum;
    return game;
  }

  // Aynı anda gelen olayları tek yazıma topla
  #schedulePush(getState, onConflict, apply) {
    this.#pending = getState;
    clearTimeout(this.#pushTimer);
    this.#pushTimer = setTimeout(() => this.flush(onConflict, apply), 40);
  }

  async flush(onConflict = () => {}, apply = null) {
    const getState = this.#pending;
    if (!getState) return;
    this.#pending = null;
    const json = getState().toJSON();
    const r = await Room.push(this.#store, this.#code, this.#clientId, this.#version, json);
    if (r.ok) { this.#version = r.surum; return; }
    // Çakışma: biri bizden önce yazmış; onun durumunu al
    const game = await this.#store.read(Room.path(this.#code, 'oyun'));
    if (game) { this.#version = game.surum; apply?.(game.json, game.surum); }
    onConflict();
  }

  stop() {
    clearInterval(this.#beat);
    clearTimeout(this.#pushTimer);
    this.#offs.forEach((off) => off());
    this.#offs = [];
    this.#listeners.clear();
  }
}
