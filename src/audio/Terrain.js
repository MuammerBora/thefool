// BUDALA — Ses için zemin ve bölge (FAZ 11). Kural değil; yalnız hangi adım ve ortam sesinin çalacağını söyler.
// Zemin: toprak | cimen | tas | tahta | kar. Bölge: ova | orman | nehir | dag | koy | sehir | deniz (AudioManager BIOMES).

const SEA_NODES = new Set(['LLL20', 'LLLL25#']); // (FAZ 11.9) yalnız Şile ve Urla Limanı denize yakın
const SEA_ROADS = new Set(['LLLL']);             // ve aralarındaki kıyı yolu; nehir boyunda deniz sesi yok

export class Terrain {
  // Kutu ya da düğüm kimliğinden adım zemini
  static ground(graph, pointId) {
    const tile = graph.getTile(pointId);
    if (!tile) {
      const node = graph.getNode(graph.canonicalId(pointId) ?? pointId);
      if (!node) return 'toprak';
      return ['bigtown', 'town'].includes(node.kind) ? 'tas' : 'toprak';
    }
    const road = graph.getRoad(tile.roadCode);
    if (!road) return 'toprak';
    if (road.street) return 'tas';
    if (road.kind === 'mountain') return 'kar';
    const step = tile.n ?? -1;
    if ((road.bridgesAfterTile ?? []).some((b) => step === b || step === b + 1)) return 'tahta';
    if (road.region === 'R') return 'tas';
    if (road.region === 'S') return 'cimen';
    return 'toprak';
  }

  // Yolcunun konumundan ortam sesi
  static biome(graph, position) {
    if (!position) return 'ova';
    const nodeId = position.nodeId ? graph.canonicalId(position.nodeId) : null;
    if (nodeId) {
      const node = graph.getNode(nodeId);
      if (SEA_NODES.has(nodeId)) return 'deniz';
      if (node?.kind === 'bigtown' || node?.sehir) return 'sehir';
      if (['village', 'town', 'start'].includes(node?.kind)) return 'koy';
      return Terrain.#byRegion(node?.region);
    }
    const road = graph.getRoad(position.roadCode);
    if (!road) return 'ova';
    if (road.street) return 'sehir';
    if (SEA_ROADS.has(road.code)) return 'deniz';
    if (road.kind === 'mountain') return 'dag';
    return Terrain.#byRegion(road.region);
  }

  static #byRegion(region) {
    return { L: 'nehir', S: 'orman', R: 'dag', D: 'ova', mountain: 'dag' }[region] ?? 'ova';
  }
}
