// BUDALA — Sis
// Her yolcunun kendi açılmış haritası vardır: açılan yollar ve görülen düğümler (PlayerState.fog).
// Kurallar (KESIN): kavşaktan yön seçince yalnız o yol açılır, diğerleri sisli kalır.
// (VARSAYILAN) Kavşakta çıkış yollarının yönü ve gittiği yerin adı görünür; bunu ekran çizer.
// (map.json) Çok kişi modunda iki yolcunun da baskın yönelimi Alageyik ise açılan sis ortaktır; birleşim kalıcı kopyalanır.
// Çift modda yolcular hep birlikte yürüdüğü için sis her zaman ortaktır.
// (2026-12-05, kullanıcı) Yol yürüdükçe açılır (GameConfig.fog.roadWindow = önündeki açık kutu, şu an 0; Harita +1);
// yolun sonuna varınca yol tamamen açık sayılır. Önündeki 2 kutu yarı saydam görünür (MapRenderer, ghostTiles).
// Yarım açık yollar fog.partial'da: { yolKodu: { girilenDüğüm: kaçKutuAçık } }. Bohçada Harita varsa pencere +1.

import { GameConfig } from '../core/GameConfig.js';
import { Character } from './Character.js';
import { ItemCatalog } from '../items/ItemCatalog.js';

export class FogOfWar {
  #graph;

  constructor(graph) {
    this.#graph = graph;
  }

  #fog(player) {
    if (!player.fog) player.fog = { roads: [], nodes: [], partial: {} };
    if (!player.fog.partial) player.fog.partial = {};
    return player.fog;
  }

  isRoadRevealed(player, code) {
    return this.#fog(player).roads.includes(code);
  }

  isNodeRevealed(player, nodeId) {
    return this.#fog(player).nodes.includes(this.#graph.canonicalId(nodeId) ?? nodeId);
  }

  revealNode(player, nodeId) {
    const id = this.#graph.canonicalId(nodeId);
    const fog = this.#fog(player);
    if (id && !fog.nodes.includes(id)) fog.nodes.push(id);
  }

  // Yarım açık yolun girilen uçtan kaç kutusu açık (yoksa 0)
  partialTiles(player, code, fromNodeId) {
    return this.#fog(player).partial[code]?.[this.#graph.canonicalId(fromNodeId)] ?? 0;
  }

  // Yolcunun pencere büyüklüğü (Harita +1)
  static windowFor(player) {
    return GameConfig.fog.roadWindow + Character.mapBonus(player) + ItemCatalog.passiveOf(player, 'isik'); // Harita, Mum / Gaz Lambası
  }

  // Yola girdi ya da yolda ilerledi: önündeki pencere kadar kutu açılır. Pencere sona ulaşınca yol tamamen açılır.
  revealWindow(player, code, fromNodeId, step = 0) {
    const road = this.#graph.getRoad(code);
    if (!road || this.isRoadRevealed(player, code)) return false;
    if (ItemCatalog.passiveOf(player, 'sis_tam')) return this.revealRoad(player, code); // El Feneri: yolun sonuna kadar
    const from = this.#graph.canonicalId(fromNodeId);
    const upto = step + FogOfWar.windowFor(player);
    const fog = this.#fog(player);
    const sides = fog.partial[code] ?? {};
    const other = road.from === from ? road.to : road.from;
    if (road.steps === 0 || upto >= road.steps || upto + (sides[other] ?? 0) >= road.steps - 1) {
      return this.revealRoad(player, code);
    }
    if ((sides[from] ?? 0) >= upto) return false;
    fog.partial[code] = { ...sides, [from]: upto };
    return true;
  }

  // Yolu ve iki ucundaki düğümü açar; yeni açıldıysa true
  revealRoad(player, code) {
    const road = this.#graph.getRoad(code);
    if (!road) return false;
    const fog = this.#fog(player);
    const isNew = !fog.roads.includes(code);
    if (isNew) fog.roads.push(code);
    delete fog.partial[code];
    this.revealNode(player, road.from);
    this.revealNode(player, road.to);
    return isNew;
  }

  // "İlerideki N bölge görünür olur": yolcuya en yakın, henüz açılmamış N yol açılır
  revealAhead(player, count) {
    const distances = this.#distancesFrom(player);
    const candidates = this.#graph.allRoads()
      .filter((road) => !this.isRoadRevealed(player, road.code))
      .map((road) => ({
        code: road.code,
        distance: Math.min(distances.get(road.from) ?? Infinity, distances.get(road.to) ?? Infinity)
      }))
      .filter((c) => c.distance < Infinity)
      .sort((x, y) => x.distance - y.distance || x.code.localeCompare(y.code));
    const opened = candidates.slice(0, count).map((c) => c.code);
    opened.forEach((code) => this.revealRoad(player, code));
    return opened;
  }

  // Yolcunun bulunduğu yerden her düğüme adım uzaklığı (basit Dijkstra; harita küçük)
  #distancesFrom(player) {
    const dist = new Map();
    const { nodeId, roadCode, fromNodeId, step } = player.position;
    if (nodeId) {
      dist.set(this.#graph.canonicalId(nodeId), 0);
    } else {
      const road = this.#graph.getRoad(roadCode);
      const from = this.#graph.canonicalId(fromNodeId);
      const ahead = road.from === from ? road.to : road.from;
      dist.set(ahead, road.steps - step);
      dist.set(from, step);
    }
    const open = [...dist.keys()];
    while (open.length) {
      open.sort((a, b) => dist.get(a) - dist.get(b));
      const current = open.shift();
      for (const code of this.#graph.roadsAt(current)) {
        const road = this.#graph.getRoad(code);
        const other = road.from === current ? road.to : road.from;
        const d = dist.get(current) + road.steps;
        if (d < (dist.get(other) ?? Infinity)) {
          dist.set(other, d);
          if (!open.includes(other)) open.push(other);
        }
      }
    }
    return dist;
  }

  // İki (ya da daha çok) yolcunun hepsi Alageyik baskınsa sisleri birleşir. Birleştiyse true.
  share(state) {
    const players = state.players;
    if (players.length < 2) return false;
    const together = Boolean(GameConfig.modes[state.modeId]?.together); // çift mod: aynı yolu görürler
    if (!together && !players.every((p) => p.alignment.dominant() === GameConfig.fog.sharedAlignment)) return false;
    const roads = new Set(players.flatMap((p) => this.#fog(p).roads));
    const nodes = new Set(players.flatMap((p) => this.#fog(p).nodes));
    const partial = {};
    for (const p of players) {
      for (const [code, sides] of Object.entries(this.#fog(p).partial)) {
        if (roads.has(code)) continue;
        for (const [from, n] of Object.entries(sides)) {
          partial[code] = { ...(partial[code] ?? {}), [from]: Math.max(partial[code]?.[from] ?? 0, n) };
        }
      }
    }
    for (const p of players) {
      p.fog = { roads: [...roads], nodes: [...nodes], partial: structuredClone(partial) };
    }
    return true;
  }
}
