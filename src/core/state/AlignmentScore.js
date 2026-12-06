// BUDALA — Yönelim barı (Alageyik ↔ Kurt)
// (KESIN, 2026-12-05) Tek eksenli bar: solda Alageyik, sağda Kurt, ortası 0. Alageyik'e doğru 20, Kurt'a doğru 20 birim.
// "+1 Kurt" barı Kurt'a 1 iter (Alageyik'ten 1 eksilir); "+1 Alageyik" tersi. Takas edilmez, devredilmez.
// value > 0: Alageyik tarafı, value < 0: Kurt tarafı, 0: tam orta (yönelim kutusunda kart çıkmaz).
// Not: Özgün belgedeki "ikisi birden gelişebilir" (Alageyik 3, Kurt 2) fikrinin yerine geçer.

import { GameConfig } from '../GameConfig.js';

export const Alignment = Object.freeze({ STAG: 'Alageyik', WOLF: 'Kurt' });

export class AlignmentScore {
  #value;

  // Yeni biçim: { deger }. Eski kayıt: { Alageyik, Kurt } -> Alageyik - Kurt
  constructor(data = {}) {
    const raw = typeof data.deger === 'number' ? data.deger : (Number(data.Alageyik) || 0) - (Number(data.Kurt) || 0);
    this.#value = AlignmentScore.#clamp(Math.trunc(raw));
  }

  static #clamp(v) {
    const { max } = GameConfig.alignment;
    return Math.max(-max, Math.min(max, v));
  }

  // Bar değeri: + Alageyik, - Kurt
  get value() { return this.#value; }

  // Taraf gücü (o taraftaysa uzaklık, değilse 0)
  get stag() { return Math.max(0, this.#value); }
  get wolf() { return Math.max(0, -this.#value); }

  get(name) {
    if (name === Alignment.STAG) return this.stag;
    if (name === Alignment.WOLF) return this.wolf;
    throw new Error(`Bilinmeyen yönelim: ${name}`);
  }

  // O yöne delta kadar iter; gerçekte o yöne kaç birim gidildiğini döndürür (sınırda kesilir)
  add(name, delta) {
    if (name !== Alignment.STAG && name !== Alignment.WOLF) throw new Error(`Bilinmeyen yönelim: ${name}`);
    const sign = name === Alignment.STAG ? 1 : -1;
    const before = this.#value;
    this.#value = AlignmentScore.#clamp(before + sign * Math.trunc(delta));
    return (this.#value - before) * sign;
  }

  // Baskın yönelim: o tarafta en az dominantAt (3) birim; 1-2 birimde ya da ortada null (KESIN, 2026-12-05)
  dominant() {
    const at = GameConfig.alignment.dominantAt ?? 1;
    if (this.#value >= at) return Alignment.STAG;
    if (this.#value <= -at) return Alignment.WOLF;
    return null;
  }

  toJSON() {
    return { deger: this.#value };
  }

  static fromJSON(data) {
    return new AlignmentScore(data ?? {});
  }
}
