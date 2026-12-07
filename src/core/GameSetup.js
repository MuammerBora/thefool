// BUDALA — Yeni oyun kurulumu
// Menüde seçilenleri (mod, oyuncu adları, kız/erkek) doğrulanmış tek bir nesnede toplar.
// FAZ 2'de oyun durumu (GameState) bu nesneden kurulacak. Ekran kodu içermez; testlenebilir.

import { GameConfig } from './GameConfig.js';
import { Gender } from './Gender.js';
import { CharacterLook } from '../render/CharacterLook.js';

export class GameSetup {
  // modeId: 'single' | 'couple' | 'multi'
  // players: [{ name, gender }]
  constructor(modeId, players) {
    const mode = Object.values(GameConfig.modes).find((m) => m.id === modeId);
    if (!mode) throw new Error(`Bilinmeyen oyun modu: ${modeId}`);
    if (!mode.enabled) throw new Error(`Bu mod henüz kapalı: ${modeId}`);
    const max = mode.maxPlayers ?? mode.players;
    if (players.length < mode.players || players.length > max) {
      throw new Error(`${modeId} modu ${mode.players === max ? mode.players : `${mode.players}–${max}`} oyuncu ister, ${players.length} geldi.`);
    }

    this.modeId = modeId;
    this.players = Object.freeze(players.map((p, i) => Object.freeze(GameSetup.#normalizePlayer(p, i))));
    Object.freeze(this);
  }

  // Adı temizler, boşsa "Budala 1" yapar; cinsiyet geçersizse hata verir
  static #normalizePlayer(player, index) {
    const max = GameConfig.players.maxNameLength;
    const name = String(player.name ?? '').replace(/\s+/g, ' ').trim().slice(0, max) || `Budala ${index + 1}`;
    if (!Object.values(Gender).includes(player.gender)) {
      throw new Error(`${index + 1}. oyuncunun kız/erkek seçimi eksik.`);
    }
    return {
      index,
      name,
      gender: player.gender,
      color: GameConfig.players.colors[index],
      look: CharacterLook.normalize(player.look, player.gender, player.look?.renk ?? GameConfig.players.colors[index])
    };
  }
}
