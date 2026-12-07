import { BaseCard } from '../core/BaseCard.js';
import { BaseCardVariances } from '../core/BaseCardVariances.js';

/**
 * Deste 9: Tüccar Varyantları
 * Alageyik indirimi (-1 kaynak, en az 1) kuralını takas bedellerine uygular.
 */
export class CardMerchantVariances extends BaseCardVariances {
  resolveResult(optionKey, variantNumber, playerState = {}) {
    const base = super.resolveResult(optionKey, variantNumber);
    return this.#applyAlignmentDiscount(base, playerState);
  }

  #applyAlignmentDiscount(result, playerState) {
    if (!result.takas || !Array.isArray(result.takas.verir)) return result;

    const alageyik = playerState.kaynaklar?.Alageyik ?? 0;
    const kurt = playerState.kaynaklar?.Kurt ?? 0;
    const esik = playerState.tuccarEsik ?? 5;
    const hasAlageyikDiscount = alageyik > kurt && alageyik >= esik;

    if (!hasAlageyikDiscount) return result;

    const discountedVerir = result.takas.verir.map((item) => {
      if (item.kaynak && typeof item.miktar === 'number') {
        return { ...item, miktar: Math.max(1, item.miktar - 1) };
      }
      return { ...item };
    });

    return {
      ...result,
      indirimUygulandi: true,
      takas: { ...result.takas, verir: discountedVerir }
    };
  }
}

/**
 * Deste 9: Tüccar ({} kutusu)
 * Kurt çalma hakkı ve 3 durak ticaret yasağı kontrolünü sağlar.
 */
export class CardMerchant extends BaseCard {
  canTrade(playerState = {}) {
    return (playerState.tuccarYasakSayaci ?? 0) <= 0;
  }

  canSteal(playerState = {}) {
    const alageyik = playerState.kaynaklar?.Alageyik ?? 0;
    const kurt = playerState.kaynaklar?.Kurt ?? 0;
    const esik = playerState.tuccarEsik ?? 5;
    return this.canTrade(playerState) && kurt > alageyik && kurt >= esik;
  }

  steal(optionKey, variantNumber, playerState = {}) {
    if (!this.canSteal(playerState)) {
      throw new Error(`Kurt çalma hakkı için yeterli yönelim yok veya ticaret yasağı aktif.`);
    }
    const resolved = this.resolve(optionKey, variantNumber, playerState);
    playerState.tuccarYasakSayaci = 3;
    return {
      ...resolved,
      calindi: true,
      sonucAlinanlar: resolved.result.takas?.alir ?? []
    };
  }
}
