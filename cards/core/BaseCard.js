import { ConditionEvaluator } from './ConditionEvaluator.js';

/**
 * Soyut Temel Kart Sınıfı (SRP, OCP, LSP, Template Method)
 * Her kart grubunun (CardMeet, CardOpportunity, vb.) ortak diyalog, bölge,
 * seçenek ve gizli seçenek davranışlarını tanımlar.
 */
export class BaseCard {
  constructor(rawCard, variancesInstance) {
    if (new.target === BaseCard) {
      throw new TypeError('BaseCard soyut bir sınıftır; doğrudan örneklenemez.');
    }
    this.id = rawCard.id;
    this.title = rawCard.baslik;
    this.region = rawCard.bolge ?? 'hepsi';
    this.textType = rawCard.metin_turu ?? 'anlatim';
    this.text = rawCard.metin;
    this.options = rawCard.secenekler ?? [];
    this.hiddenOption = rawCard.gizli_secenek ?? null;
    this.singleVariant = Boolean(rawCard.tek_varyant);
    this.oncePerGame = Boolean(rawCard.bir_kez);
    this.variances = variancesInstance;
  }

  get familyName() {
    return this.constructor.name;
  }

  /**
   * Kartın bulunduğu harita bölgesinde çıkıp çıkamayacağını denetler.
   */
  canAppearInRegion(regionTag = 'hepsi') {
    if (this.region === 'hepsi') return true;
    return this.region === regionTag;
  }

  /**
   * Oyuncunun mevcut Yolculuk Defteri / Manevi Yük durumuna göre açık seçenekleri döner.
   */
  getAvailableOptions(playerState = {}) {
    const base = this.options.map((opt) => ({
      anahtar: opt.anahtar,
      etiket: opt.etiket,
      gizli: false
    }));

    if (this.hiddenOption && ConditionEvaluator.matches(this.hiddenOption.kosul, playerState)) {
      base.push({
        anahtar: this.hiddenOption.anahtar,
        etiket: this.hiddenOption.etiket,
        gizli: true
      });
    }
    return base;
  }

  /**
   * Kart çekilirken gizli varyantı seçer.
   */
  drawVariant(rng = Math.random) {
    return this.variances.drawVariant(rng);
  }

  /**
   * Seçim yapıldıktan sonra varyant sonucunu çözümler.
   */
  resolve(optionKey, variantNumber, playerState = {}) {
    if (this.hiddenOption && optionKey === this.hiddenOption.anahtar) {
      if (!ConditionEvaluator.matches(this.hiddenOption.kosul, playerState)) {
        throw new Error(`Kart ${this.id} gizli seçeneği (${optionKey}) için koşullar sağlanmıyor.`);
      }
      return {
        cardId: this.id,
        title: this.title,
        variantNumber: null,
        variantName: 'Gizli Seçenek',
        optionKey,
        result: { ...this.hiddenOption.sonuc }
      };
    }

    const result = this.variances.resolveResult(optionKey, variantNumber, playerState);
    return {
      cardId: this.id,
      title: this.title,
      variantNumber,
      variantName: this.variances.getVariantName(variantNumber) ?? result.ad ?? null,
      optionKey,
      result
    };
  }
}
