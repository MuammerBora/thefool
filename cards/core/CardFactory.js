/**
 * Kart Fabrikası (Open/Closed Principle & Dependency Inversion)
 * Deste ID'sine göre ilgili Card* ve Card*Variances sınıflarını üretir.
 * Yeni bir kart ailesi eklendiğinde sadece registerFamily() çağrılır.
 */
export class CardFactory {
  #registry = new Map();

  registerFamily(deckId, CardClass, VariancesClass) {
    this.#registry.set(deckId, { CardClass, VariancesClass });
    return this;
  }

  createCard(deckId, rawCard) {
    const entry = this.#registry.get(deckId);
    if (!entry) {
      throw new Error(`Deste ID ${deckId} için kayıtlı kart sınıfı bulunamadı.`);
    }
    const { CardClass, VariancesClass } = entry;
    const variances = new VariancesClass(
      rawCard.id,
      rawCard.varyantlar ?? [],
      rawCard.secenekler ?? [],
      rawCard.sonuclar ?? []
    );
    return new CardClass(rawCard, variances);
  }
}
