// BUDALA — Otomatik kayıt
// Zar atılınca, yürüyüşte, kart çekilince/çözülünce ve her tur bitince oyunu kendiliğinden kaydeder.
// Zar atılınca da kaydetmesinin sebebi: sayfayı yenileyip zarı yeniden atmak mümkün olmasın.

import { GameEvent } from '../core/GameEvents.js';

export class AutoSaver {
  #unsubscribe = [];

  // onResult: ({ ok, error }) => void — ekranda "Kaydedildi" ya da hata göstermek için
  constructor(events, repository, onResult = () => {}) {
    const saveNow = ({ state }) => {
      try {
        repository.save(state);
        onResult({ ok: true });
      } catch (error) {
        onResult({ ok: false, error });
      }
    };
    for (const name of [
      GameEvent.DICE_ROLLED, GameEvent.FATE_CHOSEN, GameEvent.CARD_DRAWN,
      GameEvent.CARD_RESOLVED, GameEvent.CARD_FINISHED, GameEvent.TURN_ENDED,
      GameEvent.MOVED, GameEvent.MAP_CHANGED, GameEvent.ITEM_CHANGED
    ]) {
      this.#unsubscribe.push(events.on(name, saveNow));
    }
  }

  // Oyun ekranından çıkınca dinlemeyi bırak
  stop() {
    this.#unsubscribe.forEach((off) => off());
    this.#unsubscribe = [];
  }
}
