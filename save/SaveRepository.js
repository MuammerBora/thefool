// BUDALA — Kayıt deposu
// Oyunları tarayıcıda yuvalar halinde saklar (en fazla 5). Dosyaya aktarma/dosyadan yükleme metni de burada üretilir.
// Depo dışarıdan verilir (tarayıcıda localStorage, testte sahte depo).

import { GameState } from '../core/state/GameState.js';

const INDEX_KEY = 'budala.kayitlar.v1';
const SLOT_PREFIX = 'budala.kayit.';
export const MAX_SLOTS = 5;

export class SlotsFullError extends Error {
  constructor() {
    super(`En fazla ${MAX_SLOTS} kayıt tutulabilir.`);
    this.name = 'SlotsFullError';
  }
}

export class SaveRepository {
  #storage;

  constructor(storage) {
    this.#storage = storage;
  }

  get available() {
    return Boolean(this.#storage);
  }

  // Özet listesi (en son oynanan en üstte)
  list() {
    return this.#readIndex().sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  }

  latest() {
    return this.list()[0] ?? null;
  }

  hasRoomForNew() {
    return this.#readIndex().length < MAX_SLOTS;
  }

  // Oyunu kaydeder; yeni oyunsa ve yuvalar doluysa SlotsFullError
  save(state) {
    this.#requireStorage();
    const index = this.#readIndex();
    const existing = index.findIndex((s) => s.id === state.id);
    if (existing === -1 && index.length >= MAX_SLOTS) throw new SlotsFullError();

    this.#write(SLOT_PREFIX + state.id, JSON.stringify(state.toJSON()));
    const summary = state.summary();
    if (existing === -1) index.push(summary); else index[existing] = summary;
    this.#write(INDEX_KEY, JSON.stringify(index));
  }

  load(id) {
    this.#requireStorage();
    const raw = this.#storage.getItem(SLOT_PREFIX + id);
    if (!raw) throw new Error('Bu kayıt bulunamadı.');
    return GameState.fromJSON(JSON.parse(raw));
  }

  remove(id) {
    this.#requireStorage();
    this.#storage.removeItem(SLOT_PREFIX + id);
    this.#write(INDEX_KEY, JSON.stringify(this.#readIndex().filter((s) => s.id !== id)));
  }

  // Yedek dosyasının içeriği (düz JSON metni)
  exportText(id) {
    return JSON.stringify(this.load(id).toJSON(), null, 2);
  }

  // Yedek dosyasını yükler: aynı oyun zaten varsa üzerine yazar, yoksa yeni yuvaya koyar
  importText(text) {
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error('Dosya bir BUDALA kaydı değil.');
    }
    const state = GameState.fromJSON(data);
    this.save(state);
    return state;
  }

  #readIndex() {
    try {
      const raw = this.#storage?.getItem(INDEX_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  #write(key, value) {
    try {
      this.#storage.setItem(key, value);
    } catch {
      throw new Error('Tarayıcı kaydı kabul etmedi (depolama dolu ya da kapalı).');
    }
  }

  #requireStorage() {
    if (!this.#storage) throw new Error('Bu tarayıcıda kayıt yapılamıyor.');
  }

  static forBrowser() {
    try {
      return new SaveRepository(window.localStorage);
    } catch {
      return new SaveRepository(null);
    }
  }
}
