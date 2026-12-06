import { BaseCard } from '../core/BaseCard.js';
import { BaseCardVariances } from '../core/BaseCardVariances.js';

/**
 * Deste 6: Alageyik Varyantları
 * Kural: Hangi seçenek seçilirse seçilsin baz +1 Alageyik garantisi (transformResult ile doğrulanır).
 */
export class CardStagVariances extends BaseCardVariances {
  transformResult(result) {
    const etkiler = [...(result.etkiler ?? [])];
    const hasBaseStag = etkiler.some((e) => e.kaynak === 'Alageyik' && !e.ekstra && e.delta >= 1);
    if (!hasBaseStag) {
      etkiler.unshift({ kaynak: 'Alageyik', delta: 1 });
    }
    return { ...result, etkiler };
  }
}

/** Deste 6: Alageyik (<x> Yönelim Destesi) */
export class CardStag extends BaseCard {}
