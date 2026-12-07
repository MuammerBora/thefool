import { CardFactory } from './core/CardFactory.js';
import { CardDeckManager } from './core/CardDeckManager.js';
import { EffectProcessor } from './core/EffectProcessor.js';

import { CardMeet, CardMeetVariances } from './families/CardMeet.js';
import { CardOpportunity, CardOpportunityVariances } from './families/CardOpportunity.js';
import { CardMisfortune, CardMisfortuneVariances } from './families/CardMisfortune.js';
import { CardDilemma, CardDilemmaVariances } from './families/CardDilemma.js';
import { CardUnknown, CardUnknownVariances } from './families/CardUnknown.js';
import { CardStag, CardStagVariances } from './families/CardStag.js';
import { CardWolf, CardWolfVariances } from './families/CardWolf.js';
import { CardChance, CardChanceVariances } from './families/CardChance.js';
import { CardMerchant, CardMerchantVariances } from './families/CardMerchant.js';

export function createDefaultCardFactory() {
  return new CardFactory()
    .registerFamily(1, CardMeet, CardMeetVariances)
    .registerFamily(2, CardOpportunity, CardOpportunityVariances)
    .registerFamily(3, CardMisfortune, CardMisfortuneVariances)
    .registerFamily(4, CardDilemma, CardDilemmaVariances)
    .registerFamily(5, CardUnknown, CardUnknownVariances)
    .registerFamily(6, CardStag, CardStagVariances)
    .registerFamily(7, CardWolf, CardWolfVariances)
    .registerFamily(8, CardChance, CardChanceVariances)
    .registerFamily(9, CardMerchant, CardMerchantVariances);
}

export function createCardSystem(rawCardsData) {
  const factory = createDefaultCardFactory();
  const deckManager = new CardDeckManager(rawCardsData, factory);
  const effectProcessor = new EffectProcessor();
  return { factory, deckManager, effectProcessor };
}

export {
  CardFactory,
  CardDeckManager,
  EffectProcessor,
  CardMeet, CardMeetVariances,
  CardOpportunity, CardOpportunityVariances,
  CardMisfortune, CardMisfortuneVariances,
  CardDilemma, CardDilemmaVariances,
  CardUnknown, CardUnknownVariances,
  CardStag, CardStagVariances,
  CardWolf, CardWolfVariances,
  CardChance, CardChanceVariances,
  CardMerchant, CardMerchantVariances
};
