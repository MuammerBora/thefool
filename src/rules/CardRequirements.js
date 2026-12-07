// BUDALA — Kart seçeneklerinin Güç/İrade şartları
// data/kart_sartlari.json'dan okunur: { "durum": "oneri" | "onaylandi", "sartlar": { "3.10:C": { "Güç": 3 } } }
// Şartlar ancak durum "onaylandi" olunca uygulanır (kullanıcı onayı olmadan kural koyulmaz).

import { ItemCatalog } from '../items/ItemCatalog.js';
import { BurdenEffects } from './BurdenEffects.js';

// Bohçadaki eşyanın şarta kattığı (FAZ 5): Bıçak/Silah Güce, Fener İradeye
const ITEM_BONUS = Object.freeze({ 'Güç': 'guc_sarti', 'İrade': 'irade_sarti' });

// (FAZ 11.9) Bohçadaki eşyanın bir kaynağa şartlarda kattığı (Bıçak/Silah Güç, Fener İrade): kartta, mekânda, düelloda
export function itemBonus(player, kaynak) {
  return ITEM_BONUS[kaynak] ? ItemCatalog.passiveOf(player, ITEM_BONUS[kaynak]) : 0;
}

// (FAZ 11.9, kullanıcı) "4 İrade istiyor" denen seçenek seçilince o kadar kaynak harcanır; eşyanın kattığı kısım harcanmaz.
// Dönen: etkiler listesi (uygulayıcıya verilir)
export function spendFor(rule, player) {
  const out = [];
  for (const [kaynak, gerekli] of Object.entries(rule ?? {})) {
    const n = Math.max(0, gerekli - itemBonus(player, kaynak));
    if (!n) continue;
    out.push(kaynak === 'Enerji' ? { islem: 'enerji', delta: -n } : { kaynak, delta: -n });
  }
  return out;
}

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

  // Seçeneğin şartı (yoksa null)
  rule(cardId, optionKey) {
    return this.#active ? this.#rules[`${cardId}:${optionKey}`] ?? null : null;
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
