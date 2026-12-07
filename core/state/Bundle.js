// BUDALA — Bohça
// Fiziksel eşyalar (her birinin yükü var) ve Manevi Yükler (her biri 1 yük, bırakılamaz) burada durur.
// Kapasite 12; aktif at Alaca ise +3. Doluysa yeni eşya giremez.

import { GameConfig } from '../GameConfig.js';
import { ItemCatalog } from '../../items/ItemCatalog.js';

export class Bundle {
  #items;    // [{ id, name, weight }]
  #burdens;  // ['Borç', 'Pişmanlık', ...]
  #bonusCapacity; // at (Alaca +3)
  #extraCapacity; // kartlardan kalıcı artış/azalış (ör. "Kalıcı +1 Yük Kapasitesi")
  #tempCapacity;  // kartlardan geçici artış (ör. "geçici +2 yük", süresi PlayerState'te)
  #capacityProvider = () => 0; // sahibinin durumuna bağlı ek (Güç 8+ => +2); kayda girmez

  constructor({ items = [], burdens = [], bonusCapacity = 0, extraCapacity = 0, tempCapacity = 0 } = {}) {
    this.#items = items.map((i) => Bundle.#clean(i));
    this.#burdens = [...burdens];
    this.#bonusCapacity = bonusCapacity;
    this.#extraCapacity = extraCapacity;
    this.#tempCapacity = tempCapacity;
  }

  // Eşya nesnesi: { id, name, weight, used? } (used: "bir kez" eşyanın etkisi kullanıldı)
  static #clean(i) {
    const item = { id: i.id, name: i.name, weight: Number.isFinite(Number(i.weight)) ? Number(i.weight) : 1 };
    if (i.used) item.used = true;
    if (i.hedef) item.hedef = i.hedef; // emanetin götürüleceği yer (Ricalar)
    if (i.alici) item.alici = i.alici; // emaneti bekleyen kişi (Ricalar, teslim diyaloğu)
    return item;
  }

  // Temel 12 + at + kartlar + geçici + bohçadaki Heybe gibi eşyalar
  get capacity() {
    const itemBonus = ItemCatalog.passive(this.#items, 'kapasite');
    return Math.max(0, GameConfig.bundle.capacity + this.#bonusCapacity + this.#extraCapacity + this.#tempCapacity + itemBonus
      + this.#capacityProvider());
  }

  setCapacityProvider(fn) {
    this.#capacityProvider = fn ?? (() => 0);
  }

  // Güç gibi sahibinden gelen ek (ekranda göstermek için)
  get strengthBonus() {
    return this.#capacityProvider();
  }

  // "Bir kez" eşyayı kullanıldı olarak işaretle (kullanılmamış ilkini)
  markUsed(itemId) {
    const item = this.#items.find((i) => i.id === itemId && !i.used);
    if (!item) return false;
    item.used = true;
    return true;
  }

  // Kalıcı kapasite değişimi (kartlar)
  changeExtraCapacity(delta) {
    this.#extraCapacity += delta;
  }

  // Geçici kapasite: süresi bitince 0 yapılır
  setTempCapacity(value) {
    this.#tempCapacity = value;
  }

  get tempCapacity() {
    return this.#tempCapacity;
  }

  // At gibi kalıcı artışlar için (Alaca: +3). Kaldırılınca 0 yapılır.
  setBonusCapacity(bonus) {
    this.#bonusCapacity = Math.max(0, bonus);
  }

  get items() {
    return this.#items.map((i) => ({ ...i }));
  }

  get burdens() {
    return [...this.#burdens];
  }

  // Toplam yük: eşyalar + her Manevi Yük 1
  get load() {
    const itemLoad = this.#items.reduce((sum, i) => sum + i.weight, 0);
    return itemLoad + this.#burdens.length * GameConfig.bundle.spiritualBurdenWeight;
  }

  get freeSpace() {
    return this.capacity - this.load;
  }

  // Kapasite düşünce (at kaybı) fazla yük oluşabilir; ekran oyuncudan eşya bırakmasını ister
  get overloaded() {
    return this.load > this.capacity;
  }

  canAdd(weight) {
    return weight <= this.freeSpace;
  }

  // Eşya ekler; yer yoksa false döner ve eşya eklenmez
  addItem(item) {
    const clean = Bundle.#clean(item);
    // Kapasite veren eşya (Heybe) kendi getirdiği yeri de sayar
    const gives = ItemCatalog.passive([clean], 'kapasite') - ItemCatalog.passive(this.#items, 'kapasite');
    if (clean.weight > this.freeSpace + Math.max(0, gives)) return false;
    this.#items.push(clean);
    return true;
  }

  // Bir eşyayı çıkarır; çıkan eşyayı ya da null döndürür.
  // Aynı kimlikten birden çok varsa önce kullanılmışı (okunmuş kitap gibi), yoksa ilkini.
  removeItem(itemId) {
    let index = this.#items.findIndex((i) => i.id === itemId && i.used);
    if (index === -1) index = this.#items.findIndex((i) => i.id === itemId);
    if (index === -1) return null;
    return this.#items.splice(index, 1)[0];
  }

  hasItem(itemId) {
    return this.#items.some((i) => i.id === itemId);
  }

  // Belirli bir eşya yerine "herhangi biri" gerektiğinde: farklı eşya türlerinin listesi
  distinctItems() {
    const seen = new Map();
    for (const item of this.#items) if (!seen.has(item.id)) seen.set(item.id, { ...item });
    return [...seen.values()];
  }

  // Manevi Yük: yer olmasa da eklenir (bırakılamayan bir şeydir); fazla yük durumu oluşabilir
  addBurden(name) {
    if (!this.#burdens.includes(name)) this.#burdens.push(name);
  }

  hasBurden(name) {
    return this.#burdens.includes(name);
  }

  clearBurdens() {
    const removed = [...this.#burdens];
    this.#burdens = [];
    return removed;
  }

  removeBurden(name) {
    const index = this.#burdens.indexOf(name);
    if (index === -1) return false;
    this.#burdens.splice(index, 1);
    return true;
  }

  toJSON() {
    return {
      items: this.items,
      burdens: this.burdens,
      bonusCapacity: this.#bonusCapacity,
      extraCapacity: this.#extraCapacity,
      tempCapacity: this.#tempCapacity
    };
  }

  static fromJSON(data) {
    return new Bundle(data ?? {});
  }
}
