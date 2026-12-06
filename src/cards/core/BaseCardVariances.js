/**
 * Soyut Temel Varyant Sınıfı (SRP, LSP, Encapsulation)
 * Her kartın 3 varyantlı yapısını, 1/3 eşit olasılıkla seçim kuralını ve
 * "3 varyant da görülmeden aynı varyant tekrar çıkmaz" kuralını yönetir.
 */
export class BaseCardVariances {
  #variants;
  #seenVariants;

  constructor(cardId, variants = [], rawOptions = [], directResults = []) {
    if (new.target === BaseCardVariances) {
      throw new TypeError('BaseCardVariances soyut bir sınıftır; doğrudan örneklenemez.');
    }
    this.cardId = cardId;
    this.#variants = [...variants];
    this.rawOptions = rawOptions;
    this.directResults = directResults;
    this.#seenVariants = new Set();
  }

  get variants() {
    return [...this.#variants];
  }

  get variantCount() {
    return this.#variants.length || 1;
  }

  /**
   * 3 varyant da görülmeden aynı varyant tekrar çıkmaz kuralına göre 1..N arası varyant numarası seçer.
   */
  drawVariant(rng = Math.random) {
    const total = this.variantCount;
    if (total <= 1) return 1;

    if (this.#seenVariants.size >= total) {
      this.#seenVariants.clear();
    }

    const unseen = [];
    for (let i = 1; i <= total; i++) {
      if (!this.#seenVariants.has(i)) unseen.push(i);
    }

    const picked = unseen[Math.floor(rng() * unseen.length)];
    this.#seenVariants.add(picked);
    return picked;
  }

  getVariantName(variantNumber) {
    return this.#variants[variantNumber - 1] ?? null;
  }

  resetHistory() {
    this.#seenVariants.clear();
  }

  /**
   * Seçenek anahtarı (A/B/C) ve varyant numarasına göre ham sonuç nesnesini döner.
   */
  resolveResult(optionKey, variantNumber) {
    const option = this.rawOptions.find((opt) => opt.anahtar === optionKey);
    if (!option) {
      throw new Error(`Kart ${this.cardId} için geçersiz seçenek: ${optionKey}`);
    }
    const result = (option.sonuclar ?? []).find((r) => r.varyant === variantNumber);
    if (!result) {
      throw new Error(`Kart ${this.cardId} (${optionKey}) için varyant ${variantNumber} bulunamadı.`);
    }
    return this.transformResult(result, optionKey, variantNumber);
  }

  /**
   * Alt sınıfların (ör. CardStagVariances, CardWolfVariances, CardMerchantVariances)
   * varyant sonucunu özelleştirebilmesi için kanca (Template Method Pattern).
   */
  transformResult(result) {
    return { ...result };
  }
}
