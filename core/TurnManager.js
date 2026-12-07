// BUDALA — Tur yöneticisi
// Tur akışının temel kuralları:
//   1) Sırası gelen yolcu iki zarı atar (0-5 hareket, 0-5 kart).
//      Önce yolcunun "her tur" etkileri uygulanır (ör. Esrarengiz Nesne: her tur +1 Bilgi).
//   2) Etkin hareket = zar + Isabel atı + kart bonusları (süreli) - bekleyen Hareket Puanı cezası (en az 0).
//      Ceza bir kez düşülür ve sıfırlanır; süreli bonusların süresi bir azalır.
//   3) Kart zarı 1-5 ise o destenin numarası kaydedilir; 0 ise o tur deste kartı yok.
//      Yolcunun "kart zarını sen seç" hakkı varsa zarın yerine kendisi 0-5 seçer.
//   4) Yürüme ve kartlar bittikten sonra tur biter; sıra, yolculuğu bitmemiş sonraki yolcuya geçer.
//      Sıra başa dönünce tur sayısı artar. Geçici bohça kapasitesinin süresi yolcunun turu bitince azalır.

import { TurnPhase } from './state/GameState.js';
import { GameEvent } from './GameEvents.js';
import { GameConfig } from './GameConfig.js';
import { DiceService } from './DiceService.js';
import { ItemCatalog } from '../items/ItemCatalog.js';

export class TurnManager {
  #dice;
  #events;
  #clock;

  // dice: DiceService, events: GameEvents, clock: () => zaman damgası (testte sabit)
  constructor(dice, events, clock = () => new Date().toISOString()) {
    this.#dice = dice;
    this.#events = events;
    this.#clock = clock;
  }

  canRoll(state) {
    return state.phase === TurnPhase.AWAIT_ROLL;
  }

  // Kart zarını seçme hakkı kullanılmayı bekliyor mu?
  awaitingFateChoice(state) {
    return state.phase === TurnPhase.ACTING && Boolean(state.lastRoll?.fateChoosable);
  }

  // Yürüyüş (state.move) bitip kartları çekilmeden de tur bitmez. move yoksa (FAZ 2-3 testleri) engel değildir.
  canEndTurn(state) {
    const moveSettled = !state.move || state.move.settled;
    // Fazla yükü olan (ve bırakacak eşyası kalan) yolcu varken tur bitmez
    const overloaded = state.players.some((p) => p.bundle.overloaded && p.bundle.items.length > 0);
    return state.phase === TurnPhase.ACTING && !this.awaitingFateChoice(state) && state.cardQueue.length === 0 && moveSettled && !overloaded
      && !state.locationVisit; // mekân etkileşimi kapanmadan tur bitmez
  }

  // Zarları atar ve sonucu durumla birlikte döndürür
  rollDice(state) {
    if (!this.canRoll(state)) throw new Error('Şu an zar atılamaz.');
    const player = state.currentPlayer;
    const roll = this.#dice.rollPair();

    // Her tur etkileri
    const passives = player.passiveEffects.map((p) => ({
      kaynak: p.kaynak,
      delta: p.delta,
      olan: player.resources.add(p.kaynak, p.delta)
    }));

    // Hareket
    const horseBonus = player.horse === 'isabel' ? GameConfig.horses.isabel.movementBonus : 0;
    const cardBonus = player.rollModifiers.reduce((sum, m) => sum + m.delta, 0);
    player.rollModifiers = player.rollModifiers
      .map((m) => ({ ...m, turnsLeft: m.turnsLeft - 1 }))
      .filter((m) => m.turnsLeft > 0);
    let penalty = player.movementPenalty; // eksi ise bonus demektir
    player.movementPenalty = 0;
    if (penalty > 0) penalty = Math.max(0, penalty - ItemCatalog.passiveOf(player, 'ceza_azalt')); // Çarık
    // Yorgun (enerji 2 ve altı): hareket 1 az
    const ecfg = GameConfig.character.energy;
    const tired = player.energy > 0 && player.energy <= ecfg.tiredAt ? ecfg.tiredPenalty : 0;
    const curse = player.banditCurse ? GameConfig.trade.theft.curseMovePenalty : 0; // Yol Haydudu laneti
    // (kullanıcı, 2026-12-06) Ağır bohça: 10+ yük −1 (çift modda birlikte yürüyenlerden biri ağırsa)
    const walkers = GameConfig.modes[state.modeId]?.together ? state.players : [player];
    const heavy = walkers.some((m) => m.bundle.load >= GameConfig.bundle.heavyAt) ? 1 : 0;
    // Kalıcı Hız (Rıfat Bey'e yardım): +1
    const speed = player.story?.hiz ?? 0;
    // Yürüme Değneği: zar 1 ya da 2 gelirse +1 kutu
    const itemBonus = roll.movement <= 2 ? ItemCatalog.passiveOf(player, 'dusuk_zar') : 0;
    // Bonuslarla en çok 8 kutu (KESIN, 2026-12-05)
    const effectiveMovement = Math.min(roll.dev ? 99 : (GameConfig.dice.movement.max ?? 99),
      Math.max(0, roll.movement + horseBonus + cardBonus + itemBonus + speed - penalty - tired - curse - heavy));

    // Kart zarı: seçme hakkı varsa oyuncu belirler
    const fateChoosable = player.chooseFateCount > 0;
    if (fateChoosable) player.chooseFateCount -= 1;

    state.lastRoll = {
      playerIndex: player.index,
      movement: roll.movement,
      fate: roll.fate,
      horseBonus,
      cardBonus,
      itemBonus,
      tired,
      curse,
      heavy,
      speed,
      penalty,
      effectiveMovement,
      passives,
      fateChoosable,
      deckId: fateChoosable ? null : DiceService.deckForFate(roll.fate)
    };
    state.phase = TurnPhase.ACTING;
    state.addLog('zar', { movement: roll.movement, fate: roll.fate, effectiveMovement });
    state.updatedAt = this.#clock();
    this.#events.emit(GameEvent.DICE_ROLLED, { state, roll: state.lastRoll });
    return state.lastRoll;
  }

  // Dinlen (FAZ 7): zar atmadan yerinde kal. Her tur etkileri yine işler; yürüyüş ve kart yok.
  rest(state) {
    if (!this.canRoll(state)) throw new Error('Şu an dinlenilemez.');
    const player = state.currentPlayer;
    const passives = player.passiveEffects.map((p) => ({ kaynak: p.kaynak, delta: p.delta, olan: player.resources.add(p.kaynak, p.delta) }));
    state.lastRoll = {
      playerIndex: player.index, rested: true, movement: 0, fate: null, horseBonus: 0, cardBonus: 0, itemBonus: 0,
      penalty: 0, effectiveMovement: 0, passives, fateChoosable: false, deckId: null
    };
    state.phase = TurnPhase.ACTING;
    state.addLog('dinlendi');
    state.updatedAt = this.#clock();
    this.#events.emit(GameEvent.DICE_ROLLED, { state, roll: state.lastRoll });
    return state.lastRoll;
  }

  // "Kart zarını sen seç" hakkı: 0-5
  chooseFate(state, value) {
    if (!this.awaitingFateChoice(state)) throw new Error('Kart zarı seçme hakkı yok.');
    if (!GameConfig.dice.fate.faces.includes(value)) throw new Error(`Geçersiz kart zarı: ${value}`);
    state.lastRoll.fate = value;
    state.lastRoll.fateChoosable = false;
    state.lastRoll.fateChosenByPlayer = true;
    state.lastRoll.deckId = DiceService.deckForFate(value);
    state.updatedAt = this.#clock();
    this.#events.emit(GameEvent.FATE_CHOSEN, { state, roll: state.lastRoll });
    return state.lastRoll;
  }

  // Turu bitirir, sırayı devreder; herkes bitirdiyse oyun biter
  endTurn(state) {
    if (!this.canEndTurn(state)) throw new Error('Önce zar atılmalı ve kartlar kapanmalı.');
    const player = state.currentPlayer;
    player.turnsPlayed += 1;
    this.#tickTemporaryCapacity(player);
    this.#tickMapRights(player);
    state.move = null;
    state.itemUsed = false;
    state.swapUsed = false;
    if (player.tradeBanTurns > 0) player.tradeBanTurns -= 1; // yol arkadaşından çalma sonrası takas yasağı azalır
    state.addLog('tur_sonu');

    const next = this.#nextActivePlayerIndex(state);
    if (next === null) {
      state.phase = TurnPhase.GAME_OVER;
      state.updatedAt = this.#clock();
      this.#events.emit(GameEvent.TURN_ENDED, { state });
      this.#events.emit(GameEvent.GAME_OVER, { state });
      return;
    }

    if (next <= state.currentPlayerIndex) state.round += 1; // sıra başa döndü
    state.currentPlayerIndex = next;
    state.phase = TurnPhase.AWAIT_ROLL;
    state.updatedAt = this.#clock();
    this.#events.emit(GameEvent.TURN_ENDED, { state });
  }

  // Kartın "dağ geçidi sınırı +3 (bu tur)" etkisi: süresi yolcunun turu bitince azalır
  #tickMapRights(player) {
    const rights = player.mapRights;
    if (!rights || rights.mountainBonusTurns <= 0) return;
    rights.mountainBonusTurns -= 1;
    if (rights.mountainBonusTurns === 0) rights.mountainBonus = 0;
  }

  #tickTemporaryCapacity(player) {
    if (player.tempCapacityTurns <= 0) return;
    player.tempCapacityTurns -= 1;
    if (player.tempCapacityTurns === 0) player.bundle.setTempCapacity(0);
  }

  // Şu ankinden sonra yolculuğu bitmemiş ilk yolcu (kendisi dahil, tek kişilik oyun için); yoksa null
  #nextActivePlayerIndex(state) {
    const count = state.players.length;
    for (let step = 1; step <= count; step++) {
      const index = (state.currentPlayerIndex + step) % count;
      if (!state.players[index].finished) return index;
    }
    return null;
  }
}
