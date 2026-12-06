// BUDALA — Zar servisi
// Tek görevi zar atmaktır (SRP). Rastgelelik dışarıdan verilebilir; testlerde sabit sonuç üretmek için.

import { GameConfig } from './GameConfig.js';

export class DiceService {
  #rng;

  // rng: 0 ile 1 arası sayı döndüren fonksiyon (varsayılan Math.random)
  constructor(rng = Math.random) {
    this.#rng = rng;
  }

  // Tek bir zarı atar; yüzlerden birini eşit olasılıkla döndürür
  #rollFaces(faces) {
    return faces[Math.floor(this.#rng() * faces.length)];
  }

  // Ağırlıklı zar: weights[i] yüzün payı (toplam 100 olmak zorunda değil)
  #rollWeighted(faces, weights) {
    const total = weights.reduce((s, w) => s + w, 0);
    let roll = this.#rng() * total;
    for (let i = 0; i < faces.length; i++) {
      roll -= weights[i];
      if (roll < 0) return faces[i];
    }
    return faces[faces.length - 1];
  }

  // İki zarı birlikte atar: sol hareket (erguvan, eşit), sağ kart (lacivert, GameConfig'teki olasılıklarla)
  rollPair() {
    const fate = GameConfig.dice.fate;
    return {
      movement: this.#rollFaces(GameConfig.dice.movement.faces),
      fate: fate.weights ? this.#rollWeighted(fate.faces, fate.weights) : this.#rollFaces(fate.faces)
    };
  }

  // Kart zarının hangi desteyi açtığını söyler; 0 ise null (kart yok)
  static deckForFate(fateValue) {
    return GameConfig.fateDieDecks[fateValue] ?? null;
  }
}
