import { BaseCard } from '../core/BaseCard.js';
import { BaseCardVariances } from '../core/BaseCardVariances.js';

/**
 * Deste 8: Şans Varyantları
 * Şans kartlarında A/B/C seçimi yoktur; varyant sonucu doğrudan uygulanır.
 */
export class CardChanceVariances extends BaseCardVariances {
  resolveResult(_optionKey, variantNumber) {
    const result = (this.directResults ?? []).find((r) => r.varyant === variantNumber);
    if (!result) {
      throw new Error(`Şans kartı ${this.cardId} için varyant ${variantNumber} sonucu bulunamadı.`);
    }
    return this.transformResult(result);
  }
}

/** Deste 8: Şans (() kutusunda tetiklenen seçimsiz olaylar) */
export class CardChance extends BaseCard {
  getAvailableOptions() {
    return [];
  }

  resolve(variantNumber) {
    const result = this.variances.resolveResult(null, variantNumber);
    return {
      cardId: this.id,
      title: this.title,
      variantNumber,
      variantName: this.variances.getVariantName(variantNumber) ?? result.ad ?? null,
      optionKey: null,
      result
    };
  }
}
