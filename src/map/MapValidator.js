// BUDALA — Harita doğrulayıcı
// map.json'da yazım/bağlantı hatası var mı kontrol eder (SRP). Oyunu değiştirmez, sadece rapor verir.
// Hata = oyun bozulur. Uyarı = dikkat edilmeli ama oyun çalışır.

import { TileType, RoadKind } from './MapGraph.js';

const MIDDLE_TYPES = new Set([TileType.PLAIN, TileType.CHANCE, TileType.MERCHANT, TileType.ALIGNMENT]);

export class MapValidator {
  // graph: MapGraph örneği, rawMap: ham map.json
  static validate(graph, rawMap) {
    const errors = [];
    const warnings = [];
    const seenTileIds = new Set();

    for (const [code, road] of Object.entries(rawMap.roads)) {
      const label = `Yol ${code}`;
      const from = graph.canonicalId(road.from);
      const to = graph.canonicalId(road.to);
      if (!from) errors.push(`${label}: başlangıç düğümü bulunamadı (${road.from})`);
      if (!to) errors.push(`${label}: varış düğümü bulunamadı (${road.to})`);

      // Kutu sayısı ve sıra numaraları
      if (road.tiles.length !== road.steps) {
        errors.push(`${label}: ${road.steps} adım yazıyor ama ${road.tiles.length} kutu var`);
      }
      road.tiles.forEach((t, i) => {
        if (t.n !== i + 1) errors.push(`${label}: ${t.id} sıra numarası ${t.n}, beklenen ${i + 1}`);
      });

      // Son kutu varış düğümü olmalı
      const last = road.tiles[road.tiles.length - 1];
      if (last) {
        if (last.type !== TileType.NODE && last.type !== TileType.END) {
          errors.push(`${label}: son kutu (${last.id}) düğüm değil`);
        }
        if (to && graph.canonicalId(last.id) !== to) {
          errors.push(`${label}: son kutu ${last.id}, varış ${road.to} ile aynı yer değil`);
        }
      }

      // Ara kutular
      for (const t of road.tiles.slice(0, -1)) {
        if (!MIDDLE_TYPES.has(t.type)) errors.push(`${label}: ${t.id} bilinmeyen kutu türü "${t.type}"`);
        if (road.kind === RoadKind.MOUNTAIN && t.type !== TileType.PLAIN) {
          errors.push(`${label}: dağ geçidinde sembol olmamalı (${t.id} = ${t.type})`);
        }
        if (seenTileIds.has(t.id)) errors.push(`${label}: ${t.id} kimliği iki kez kullanılmış`);
        seenTileIds.add(t.id);
      }

      // Köprü konumu yolun içinde olmalı
      for (const after of road.bridges_after_tile ?? []) {
        if (after < 1 || after >= road.steps) errors.push(`${label}: köprü konumu geçersiz (${after})`);
      }

      // Düğümlerin yol listesi tutarlı mı
      for (const end of [from, to]) {
        if (end && !(rawMap.nodes[end].roads ?? []).includes(code)) {
          warnings.push(`${end} düğümünün yol listesinde ${code} eksik`);
        }
      }
    }

    // Köprü bağlantıları
    for (const link of rawMap.links ?? []) {
      for (const end of [link.a, link.b]) {
        if (!graph.canonicalId(end)) errors.push(`Bağlantı ${link.id}: ${end} bulunamadı`);
      }
    }

    // Her düğüme START'tan ulaşılabiliyor mu
    const reachable = MapValidator.#reachableFrom(graph, graph.startNodeId);
    for (const id of graph.allNodeIds()) {
      if (!reachable.has(id)) errors.push(`${id} düğümüne başlangıçtan ulaşılamıyor`);
    }

    // Çıkışsız kalan (son nokta olmayan) düğüm var mı: geldiğin yola dönülemediği için en az 2 yol gerekir
    for (const id of graph.allNodeIds()) {
      const node = graph.getNode(id);
      if (node.kind === 'end' || node.kind === 'start' || node.cikmaz) continue; // cikmaz: bilerek çıkmaz yer (Bozkurt Ormanı; geri dönülür)
      if (graph.exitsFrom(id).length < 2) warnings.push(`${id} düğümünden tek çıkış var (çıkmaz olabilir)`);
    }

    return { ok: errors.length === 0, errors, warnings, stats: MapValidator.stats(graph) };
  }

  // Basit sayımlar: harita belgesindeki tablolarla karşılaştırmak için
  static stats(graph) {
    const tiles = graph.allTiles();
    const count = (type) => tiles.filter((t) => t.type === type).length;
    return {
      nodes: graph.allNodeIds().length,
      roads: graph.allRoads().filter((r) => r.kind !== RoadKind.BRIDGE).length,
      bridgeLinks: graph.allRoads().filter((r) => r.kind === RoadKind.BRIDGE).length,
      middleTiles: tiles.length,
      totalTiles: tiles.length + graph.allNodeIds().length,
      chance: count(TileType.CHANCE),
      merchant: count(TileType.MERCHANT),
      alignment: count(TileType.ALIGNMENT),
      endpoints: graph.allNodeIds().filter((id) => graph.getNode(id).kind === 'end').length
    };
  }

  // Genişlik öncelikli arama: düğümden yürünerek gidilebilen düğümler
  static #reachableFrom(graph, startId) {
    const seen = new Set([startId]);
    const queue = [startId];
    while (queue.length) {
      const current = queue.shift();
      for (const exit of graph.exitsFrom(current)) {
        if (!seen.has(exit.toward)) {
          seen.add(exit.toward);
          queue.push(exit.toward);
        }
      }
    }
    return seen;
  }
}
