// BUDALA — Görev pusulası (FAZ 11.9.2, kullanıcı): yön sorusunda görevin hedefine en kısa giden çıkış(lar)
// Kural değil; yalnız gösterir (haritada ve listede ★). Tek yönlü yollara uyar.

import { Quests } from './Quests.js';

export class QuestCompass {
  // Düğümden hedefe en kısa yürüyüş (kutu sayısı); ulaşılamazsa Infinity
  static #distances(graph, target) {
    // Hedeften geriye: her düğümün hedefe uzaklığı (yolların yönüne uyarak)
    const ids = graph.allNodeIds().map((id) => graph.canonicalId(id));
    const dist = new Map(ids.map((id) => [id, Infinity]));
    const goal = graph.canonicalId(target);
    if (!dist.has(goal)) return dist;
    dist.set(goal, 0);
    const done = new Set();
    for (;;) {
      let cur = null;
      for (const [id, d] of dist) if (!done.has(id) && d < Infinity && (cur === null || d < dist.get(cur))) cur = id;
      if (cur === null) break;
      done.add(cur);
      for (const id of ids) {
        if (done.has(id)) continue;
        for (const ex of graph.exitsFrom(id)) {
          if (graph.canonicalId(ex.toward) !== cur) continue;
          const steps = (graph.getRoad(ex.code)?.middleTiles?.length ?? 0) + 1;
          if (dist.get(cur) + steps < dist.get(id)) dist.set(id, dist.get(cur) + steps);
        }
      }
    }
    return dist;
  }

  // Aktif görevlerin hedefleri (yolcunun ve eşinin)
  static targets(players) {
    const set = new Set();
    for (const p of players) for (const q of Quests.active(p)) if (q.hedef) set.add(q.hedef);
    return [...set];
  }

  // Düğümdeki çıkışlardan hangileri bir görev hedefine en kısa yolda: Set(yol kodu)
  static exitsToward(graph, nodeId, targets) {
    const out = new Set();
    const here = graph.canonicalId(nodeId);
    for (const target of targets) {
      if (graph.canonicalId(target) === here) continue;
      const dist = QuestCompass.#distances(graph, target);
      let best = Infinity;
      const scored = graph.exitsFrom(here).map((ex) => {
        const d = (graph.getRoad(ex.code)?.middleTiles?.length ?? 0) + 1 + (dist.get(graph.canonicalId(ex.toward)) ?? Infinity);
        best = Math.min(best, d);
        return [ex.code, d];
      });
      for (const [code, d] of scored) if (d === best && d < Infinity) out.add(code);
    }
    return out;
  }
}
