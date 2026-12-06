// BUDALA — Kart seçeneklerinin Güç/İrade şartları
// data/kart_sartlari.json'dan okunur: { "durum": "oneri" | "onaylandi", "sartlar": { "3.10:C": { "Güç": 3 } } }
// Şartlar ancak durum "onaylandi" olunca uygulanır (kullanıcı onayı olmadan kural koyulmaz).

import { ItemCatalog } from '../items/ItemCatalog.js';
import { BurdenEffects } from './BurdenEffects.js';

// Bohçadaki eşyanın şarta kattığı (FAZ 5): Bıçak/Silah Güce, Fener İradeye
const ITEM_BONUS = Object.freeze({ 'Güç': 'guc_sarti', 'İrade': 'irade_sarti' });

export class CardRequirements {
  #active;
  #rules;

  constructor(raw = {}) {
    this.#active = raw.durum === 'onaylandi';
    this.#rules = raw.sartlar ?? {};
  }

  get active() {
    return this.#active;
  }

  // Şart tutmuyorsa { kaynak, gerekli, mevcut } döner; tutuyorsa ya da şart yoksa null
  unmet(cardId, optionKey, player) {
    if (!this.#active) return null;
    const rule = this.#rules[`${cardId}:${optionKey}`];
    if (!rule) return null;
    for (const [kaynak, gerekli] of Object.entries(rule)) {
      const esya = ITEM_BONUS[kaynak] ? ItemCatalog.passiveOf(player, ITEM_BONUS[kaynak]) : 0;
      const base = kaynak === 'İrade' ? BurdenEffects.effectiveWill(player) : player.resources.get(kaynak); // Korku: İrade -1
      const mevcut = base + esya;
      if (mevcut < gerekli) return { kaynak, gerekli, mevcut, esya };
    }
    return null;
  }
}
