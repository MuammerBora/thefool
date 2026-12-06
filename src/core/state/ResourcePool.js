// BUDALA — Kaynak havuzu (Bilgi, İtibar, İrade, Güç)
// Tek kural: değer 0'ın altına inmez, üst sınırı (15) geçmez. Sınırı aşan kazanç kaybolur.
// add() gerçekte ne kadar değiştiğini döndürür; ekranda "+2 (sınır nedeniyle +1)" gibi göstermek için.

import { GameConfig } from '../GameConfig.js';

export class ResourcePool {
  #values;

  constructor(initial = GameConfig.resources.start) {
    this.#values = {};
    for (const name of GameConfig.resources.names) {
      this.#values[name] = ResourcePool.#clamp(initial[name] ?? 0);
    }
  }

  static #clamp(value) {
    const { min, max } = GameConfig.resources;
    return Math.min(max, Math.max(min, Math.trunc(value)));
  }

  static #assertName(name) {
    if (!GameConfig.resources.names.includes(name)) throw new Error(`Bilinmeyen kaynak: ${name}`);
  }

  get(name) {
    ResourcePool.#assertName(name);
    return this.#values[name];
  }

  // Değer ekler/çıkarır; gerçekleşen değişimi döndürür
  add(name, delta) {
    ResourcePool.#assertName(name);
    const before = this.#values[name];
    this.#values[name] = ResourcePool.#clamp(before + delta);
    return this.#values[name] - before;
  }

  // Bedel ödenebilir mi? (ör. tüccar: 3 Bilgi)
  has(name, amount) {
    return this.get(name) >= amount;
  }

  toJSON() {
    return { ...this.#values };
  }

  static fromJSON(data) {
    return new ResourcePool(data ?? {});
  }
}
