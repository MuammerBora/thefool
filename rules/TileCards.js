// BUDALA — Durulan kutunun kartı
// (KESIN) Tur sonunda durulan kutu şans / tüccar / yönelim ise o kart açılır; geçilen kutuda açılmaz.
// (KESIN) Yönelim kutusunda baskın tarafın destesi; bar 1-2 birimdeyse ya da ortadaysa kart çıkmaz (2026-12-05).
// Düğümlerde (kavşak, köy, kasaba) kutu kartı yoktur; kasaba tüccarları FAZ 6'da.

import { GameConfig } from '../core/GameConfig.js';
import { MovementEngine } from './MovementEngine.js';

export class TileCards {
  // Yolcu yönelim kutusunda mı
  static isAlignmentTile(graph, player) {
    if (player.position.nodeId) return false;
    return graph.getTile(MovementEngine.pointIdOf(graph, player.position))?.type === 'yonelim';
  }

  // Dönen: deste numarası | null (kart yok)
  static deckFor(graph, player) {
    if (player.position.nodeId) return null;
    const tile = graph.getTile(MovementEngine.pointIdOf(graph, player.position));
    switch (tile?.type) {
      case 'sans': return GameConfig.boxDecks.sans;
      case 'tuccar': return GameConfig.boxDecks.tuccar;
      case 'yonelim': {
        const dominant = player.alignment.dominant();
        return dominant ? GameConfig.boxDecks[dominant] : null;
      }
      default: return null;
    }
  }
}
