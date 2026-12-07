import { BaseCard } from '../core/BaseCard.js';
import { BaseCardVariances } from '../core/BaseCardVariances.js';

/**
 * Deste 7: Kurt Varyantları
 * Kural: Hangi seçenek seçilirse seçilsin baz +1 Kurt garantisi.
 */
export class CardWolfVariances extends BaseCardVariances {
  transformResult(result) {
    const etkiler = [...(result.etkiler ?? [])];
    const hasBaseWolf = etkiler.some((e) => e.kaynak === 'Kurt' && !e.ekstra && e.delta >= 1);
    if (!hasBaseWolf) {
      etkiler.unshift({ kaynak: 'Kurt', delta: 1 });
    }
    return { ...result, etkiler };
  }
}

/** Deste 7: Kurt (<x> Yönelim Destesi) */
export class CardWolf extends BaseCard {}
