/**
 * Deste Yöneticisi (SRP, DIP)
 * 9 desteyi yönetir:
 * - Kader Zarı (1-5): Çekilen kart desteye geri konur.
 * - Şans (8): Çekilen kart atılanlara gider, bitince karıştırılır; 8.16 tek seferliktir.
 * - Yönelim (6 Alageyik, 7 Kurt): Baskın taraf eşik (varsayılan 3) üstündeyse tetiklenir.
 * - Tüccar (9): {} kutularında erişilir.
 */
export class CardDeckManager {
  #decks = new Map();
  #chanceDiscard = [];
  #usedOnceIds = new Set();

  constructor(rawCardsData, cardFactory) {
    this.meta = rawCardsData.meta;
    this.system = rawCardsData.sistem;

    for (const rawDeck of rawCardsData.desteler) {
      const cards = rawDeck.kartlar.map((c) => cardFactory.createCard(rawDeck.id, c));
      this.#decks.set(rawDeck.id, {
        id: rawDeck.id,
        ad: rawDeck.ad,
        tur: rawDeck.tur,
        kaderZari: rawDeck.kader_zari ?? null,
        kurallar: rawDeck.kurallar ?? [],
        cards
      });
    }
  }

  getDeck(deckId) {
    return this.#decks.get(deckId) ?? null;
  }

  getAllCards() {
    const all = [];
    for (const deck of this.#decks.values()) {
      all.push(...deck.cards);
    }
    return all;
  }

  /**
   * Kader zarı (1-5) ile bölgeye uygun rastgele kart çeker; kart desteye geri konur.
   */
  drawByFateDie(dieValue, regionTag = 'hepsi', rng = Math.random) {
    if (dieValue < 1 || dieValue > 5) {
      throw new RangeError(`Kader zarı 1-5 arasında olmalıdır (gelen: ${dieValue}).`);
    }
    const deck = this.#decks.get(dieValue);
    const eligible = deck.cards.filter((c) => c.canAppearInRegion(regionTag));
    const card = eligible[Math.floor(rng() * eligible.length)];
    const variantNumber = card.drawVariant(rng);
    return { card, variantNumber };
  }

  /**
   * Şans (8) destesinden kart çeker; atılanları yönetir ve 8.16'yı oyun başına 1 kez çıkarır.
   */
  drawChanceCard(regionTag = 'hepsi', rng = Math.random) {
    const deck = this.#decks.get(8);
    let pool = deck.cards.filter(
      (c) =>
        c.canAppearInRegion(regionTag) &&
        !this.#chanceDiscard.includes(c.id) &&
        !(c.oncePerGame && this.#usedOnceIds.has(c.id))
    );

    if (pool.length === 0) {
      this.#chanceDiscard = [];
      pool = deck.cards.filter(
        (c) => c.canAppearInRegion(regionTag) && !(c.oncePerGame && this.#usedOnceIds.has(c.id))
      );
    }

    const card = pool[Math.floor(rng() * pool.length)];
    if (card.oncePerGame) {
      this.#usedOnceIds.add(card.id);
    } else {
      this.#chanceDiscard.push(card.id);
    }
    const variantNumber = card.drawVariant(rng);
    return { card, variantNumber };
  }

  /**
   * Yönelim (<>) kutusunda baskın tarafa göre Alageyik (6) veya Kurt (7) kartı çeker.
   */
  drawAlignmentCard(stagScore, wolfScore, regionTag = 'hepsi', threshold = 3, rng = Math.random) {
    let deckId = null;
    if (stagScore > wolfScore && stagScore >= threshold) deckId = 6;
    else if (wolfScore > stagScore && wolfScore >= threshold) deckId = 7;

    if (!deckId) return null;
    const deck = this.#decks.get(deckId);
    const eligible = deck.cards.filter((c) => c.canAppearInRegion(regionTag));
    const card = eligible[Math.floor(rng() * eligible.length)];
    const variantNumber = card.drawVariant(rng);
    return { card, variantNumber };
  }
}
