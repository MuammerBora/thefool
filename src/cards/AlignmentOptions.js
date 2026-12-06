// BUDALA — Yönelime özel kart seçenekleri (FAZ 7, 2. bölüm)
// Bar Kurt ya da Alageyik tarafında en az GameConfig.alignment.perks.cardOptionAt (6) birimdeyse
// deste 1-5 kartlarında fazladan bir "Y" seçeneği çıkar. Veri: data/yonelim_secenekleri.json.

import { GameConfig } from '../core/GameConfig.js';
import { AlignmentPerks } from '../rules/AlignmentPerks.js';

export const ALIGNMENT_OPTION = 'Y';
let data = null;

export class AlignmentOptions {
  static install(raw) {
    data = raw?.desteler ?? null;
  }

  // Bu destede bu yolcu için açılan seçenek: { anahtar, etiket, yonelim, metin, etkiler } | null
  static for(deckId, player) {
    if (!data) return null;
    const { name, level } = AlignmentPerks.side(player);
    if (!name || level < GameConfig.alignment.perks.cardOptionAt) return null;
    const entry = data[String(deckId)]?.[name];
    return entry ? { anahtar: ALIGNMENT_OPTION, yonelim: name, ...entry } : null;
  }
}
