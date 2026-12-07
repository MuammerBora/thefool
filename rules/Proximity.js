// BUDALA — Yolcular arası yakınlık (takas için)
// (KESIN, 2026-12-05) Takas için iki yolcu aynı bölgede (map.json "region": D, L, S, R) olmalı
// ve aralarında en çok 3 kutu olmalı (ileri ya da geri). Örnek: D14 ile L2 arası 3 kutu ama bölgeler farklı: olmaz;
// L3 ile L5 arası 2 kutu, aynı bölge: olur. Çift modda yolcular hep yan yana.
// Uzaklık kutu kutu yürüme mesafesidir (tek yönlü yollar mesafe için iki yönlü sayılır, köprü bağlantısı 0).

import { GameConfig } from '../core/GameConfig.js';
import { MovementEngine } from './MovementEngine.js';

const cache = new WeakMap(); // graph -> { adj: Map<point, Set<point>> }

export class Proximity {
  static #build(graph) {
    if (cache.has(graph)) return cache.get(graph);
    const adj = new Map();
    const link = (a, b) => {
      if (!adj.has(a)) adj.set(a, new Set());
      if (!adj.has(b)) adj.set(b, new Set());
      adj.get(a).add(b); adj.get(b).add(a);
    };
    for (const road of graph.allRoads()) {
      if (!road.steps) continue; // 0 adımlı köprü bağlantısı: aynı nokta sayılmaz ama aradaki mesafe 0 değil, yok sayılır
      const points = [road.from, ...road.middleTiles.map((t) => t.id), road.to];
      for (let i = 1; i < points.length; i++) link(points[i - 1], points[i]);
    }
    const data = { adj };
    cache.set(graph, data);
    return data;
  }

  // Noktanın bölgesi (düğüm ya da kutu)
  static regionOf(graph, pointId) {
    const node = graph.getNode(pointId);
    if (node) return node.region;
    const tile = graph.getTile(pointId);
    return tile ? graph.getRoad(tile.roadCode)?.region ?? null : null;
  }

  // İki nokta arası kutu sayısı (limit'i aşarsa Infinity)
  static distance(graph, a, b, limit = 99) {
    if (a === b) return 0;
    const { adj } = Proximity.#build(graph);
    let frontier = [a];
    const seen = new Set([a]);
    for (let d = 1; d <= limit; d++) {
      const next = [];
      for (const p of frontier) {
        for (const q of adj.get(p) ?? []) {
          if (seen.has(q)) continue;
          if (q === b) return d;
          seen.add(q); next.push(q);
        }
      }
      frontier = next;
    }
    return Infinity;
  }

  // İki yolcu takas edebilecek kadar yakın mı: { yakin, mesafe, ayniBolge }
  static between(graph, p1, p2) {
    const a = MovementEngine.pointIdOf(graph, p1.position);
    const b = MovementEngine.pointIdOf(graph, p2.position);
    const max = GameConfig.trade.maxDistance;
    const mesafe = Proximity.distance(graph, a, b, max);
    const ayniBolge = Proximity.regionOf(graph, a) === Proximity.regionOf(graph, b);
    return { yakin: ayniBolge && mesafe <= max, mesafe, ayniBolge };
  }
}
