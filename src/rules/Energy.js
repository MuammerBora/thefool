// BUDALA — Enerji (FAZ 7)
// (KESIN, kullanıcı) Enerji 10'dan başlar, en çok 10. Yürünen her tur 1 düşer (hareket 0 ise düşmez).
//   Yerleşime (köy/kasaba/Büyük Kasaba) girmek 1 düşürür. Enerji 0 ise zar atılamaz: dinlenmek zorunludur. Dinlenmek +3.
// (VARSAYILAN) Dağ yolunda yürünen tur ek 1 düşer. Enerji 2 ve altı "yorgun": hareket zarı 1 az (en az 0).
// Çift modda yürüyüş ikisini de yorar; birinin enerjisi biterse ikisi birlikte dinlenir.

import { GameConfig } from '../core/GameConfig.js';

const SETTLEMENTS = new Set(['village', 'town', 'bigtown']);

export class Energy {
  static get config() {
    return GameConfig.character.energy;
  }

  static add(player, delta) {
    const before = player.energy;
    player.energy = Math.max(0, Math.min(Energy.config.max, before + delta));
    return player.energy - before;
  }

  static exhausted(player) {
    return player.energy <= 0;
  }

  static tired(player) {
    return player.energy > 0 && player.energy <= Energy.config.tiredAt;
  }

  // Bu turun yürüyüşünün enerji bedeli ve dökümü. trail: basılan noktalar (kutu ya da düğüm kimlikleri)
  static walkCost(graph, trail) {
    if (!trail.length) return { total: 0, parts: [] };
    const cfg = Energy.config;
    const parts = [{ sebep: 'yuruyus', miktar: cfg.perMoveTurn }];
    const onMountain = trail.some((id) => {
      const tile = graph.getTile(id);
      return tile && graph.getRoad(tile.roadCode)?.kind === 'mountain';
    });
    if (onMountain) parts.push({ sebep: 'dag', miktar: cfg.mountainExtra });
    // Şehir sokağından mahalleye geçmek yeni bir yerleşime girmek sayılmaz (Harita 2.3)
    const entered = trail.filter((id, i) => SETTLEMENTS.has(graph.getNode(id)?.kind)
      && !(i > 0 && graph.getRoad(graph.getTile(trail[i - 1])?.roadCode)?.street));
    if (entered.length) parts.push({ sebep: 'yerlesim', miktar: cfg.settlementEntry * entered.length });
    return { total: parts.reduce((s, p) => s + p.miktar, 0), parts };
  }
}
