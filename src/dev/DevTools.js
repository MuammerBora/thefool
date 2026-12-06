// BUDALA — Geliştirici hileleri (yalnız oyunu geliştiren için; kurallara dokunmaz, kayda girmez)
// Ana menü > Geliştirici kontrolü ekranında kod girilince açılır, tarayıcıda hatırlanır.
// Açıkken oyun ekranında "Hile (H)" paneli: zarları seç, haritayı tamamen aç, sınırsız enerji, ışınlan, değer ekle.

const STORAGE_KEY = 'budala.gelistirici.v1';
const CODE = '250625';

export class DevTools {
  #storage;
  #values;

  constructor(storage) {
    this.#storage = storage;
    this.#values = { enabled: false, move: null, fate: null, reveal: false, infiniteEnergy: false, ...this.#read() };
  }

  static forBrowser() {
    let storage = null;
    try { storage = window.localStorage; } catch { storage = null; }
    return new DevTools(storage);
  }

  #read() {
    try { return JSON.parse(this.#storage?.getItem(STORAGE_KEY) ?? '{}'); } catch { return {}; }
  }

  #write() {
    try { this.#storage?.setItem(STORAGE_KEY, JSON.stringify(this.#values)); } catch { /* depolama kapalı */ }
  }

  get enabled() { return this.#values.enabled; }

  // Kod doğruysa açar
  unlock(code) {
    if (String(code).trim() !== CODE) return false;
    this.#values.enabled = true;
    this.#write();
    return true;
  }

  disable() {
    this.#values = { enabled: false, move: null, fate: null, reveal: false, infiniteEnergy: false };
    this.#write();
  }

  get(key) { return this.#values[key]; }

  set(key, value) {
    this.#values[key] = value;
    this.#write();
  }
}

// Zarı hile ayarına göre değiştirir (kapalıysa ya da "rastgele" ise gerçek zar)
export class DevDice {
  #dice;
  #dev;

  constructor(dice, dev) {
    this.#dice = dice;
    this.#dev = dev;
  }

  rollPair() {
    const roll = this.#dice.rollPair();
    if (!this.#dev?.enabled) return roll;
    const move = this.#dev.get('move');
    const fate = this.#dev.get('fate');
    const fixed = move !== null && move !== undefined;
    return {
      movement: fixed ? move : roll.movement,
      fate: fate === null || fate === undefined ? roll.fate : fate,
      ...(fixed ? { dev: true } : {}) // hile: 8 kutu sınırı uygulanmaz
    };
  }
}
