// BUDALA — Kartların harita etkileri
// FAZ 3'te kartlar haritayla ilgili etkileri yolcunun "bekleyen" listesine (pendingMapEffects) koyuyordu.
// Kart kapanınca burada uygulanır. Hepsi VARSAYILAN yorumdur (kararlar.md, madde 15):
//   adim ±N                  -> sonraki hareket zarına ±N (Hareket Puanı gibi; kart yürüyüşten sonra açıldığı için)
//   bolge_goster N           -> yolcuya en yakın, henüz açılmamış N yol açılır
//   komsu_yola_gecis         -> bir kez, kavşakta geldiğin yola da dönebilirsin
//   rastgele_kavsaka_isinlan -> rastgele bir düğüme (başlangıç ve # noktaları hariç) hemen geçilir
//   gizli_gecit_ac           -> ileriye doğru en uzak düğüme (# hariç) hemen geçilir
//   dag_limiti_bonus +N, T   -> dağ geçidi yük sınırı +N; kart yürüyüşten sonra açıldığı için sonraki turda da geçerli
//   sonraki_kopru_limit_yok  -> sonraki köprü geçişinde yük sınırı yok
// Gizem Manevi Yükü varken Bilinmeyenler dışındaki kartın bölge açması 1 Bilgi ister (Bilgi yoksa açılmaz).

import { GameConfig } from '../core/GameConfig.js';
import { BurdenEffects } from './BurdenEffects.js';

export class MapEffects {
  #graph;
  #fog;
  #rng;

  constructor(graph, fog, rng = Math.random) {
    this.#graph = graph;
    this.#fog = fog;
    this.#rng = rng;
  }

  // Bütün yolcuların bekleyen harita etkilerini uygular. Dönen: [{ playerIndex, islem, ... }]
  applyPending(state) {
    const results = [];
    for (const player of state.players) {
      const effects = player.pendingMapEffects;
      if (!effects.length) continue;
      player.pendingMapEffects = [];
      for (const effect of effects) {
        const result = this.#apply(player, effect);
        if (result.hedef && GameConfig.modes[state.modeId]?.together) {
          for (const other of state.players) {
            if (other === player) continue;
            other.position = { ...player.position };
            other.lastRoadCode = null;
          }
        }
        results.push({ playerIndex: player.index, islem: effect.islem, ...result });
        state.addLog('harita_etkisi', { islem: effect.islem, ...result });
      }
    }
    if (results.length) this.#fog.share(state);
    return results;
  }

  #apply(player, effect) {
    switch (effect.islem) {
      case 'adim': {
        const delta = Number(effect.delta) || 0;
        player.movementPenalty -= delta; // eksi ceza = sonraki zara bonus
        return { delta };
      }
      case 'bolge_goster': {
        const gizem = BurdenEffects.payMysteryReveal(player, effect.deste);
        if (gizem === 'yetmedi') return { acilan: [], gizem };
        return { acilan: this.#fog.revealAhead(player, Number(effect.adet) || 1), ...(gizem ? { gizem } : {}) };
      }
      case 'komsu_yola_gecis':
        player.mapRights.returnOnce = true;
        return {};
      case 'rastgele_kavsaka_isinlan': {
        const here = this.#graph.canonicalId(player.position.nodeId);
        const targets = this.#graph.allNodeIds()
          .filter((id) => id !== here && !['start', 'end'].includes(this.#graph.getNode(id).kind));
        const target = targets[Math.floor(this.#rng() * targets.length)];
        return this.#teleport(player, target);
      }
      case 'gizli_gecit_ac':
        return this.#teleport(player, this.#farthestAhead(player));
      case 'dag_limiti_bonus':
        player.mapRights.mountainBonus = Number(effect.delta) || 0;
        player.mapRights.mountainBonusTurns = (Number(effect.tur) || 1) + 1;
        return { delta: player.mapRights.mountainBonus };
      case 'sonraki_kopru_limit_yok':
        player.mapRights.bridgeFree = true;
        return {};
      default:
        return { bilinmeyen: true };
    }
  }

  #teleport(player, nodeId) {
    if (!nodeId) return { hedef: null };
    player.position = { nodeId, roadCode: null, fromNodeId: null, step: 0 };
    player.lastRoadCode = null; // yeni yerde her yöne çıkılabilir
    this.#fog.revealNode(player, nodeId);
    return { hedef: nodeId, ad: this.#graph.getNode(nodeId).name };
  }

  // Yön kurallarına (tek yönlü yollar) uyarak ulaşılabilen, en kısa yolu en uzun olan düğüm
  #farthestAhead(player) {
    const { nodeId, roadCode, fromNodeId, step } = player.position;
    const dist = new Map();
    if (nodeId) {
      dist.set(this.#graph.canonicalId(nodeId), 0);
    } else {
      const road = this.#graph.getRoad(roadCode);
      dist.set(road.from === fromNodeId ? road.to : road.from, road.steps - step);
    }
    const open = [...dist.keys()];
    while (open.length) {
      open.sort((a, b) => dist.get(a) - dist.get(b));
      const current = open.shift();
      if (this.#graph.getNode(current).kind === 'end') continue;
      for (const { code, toward } of this.#graph.exitsFrom(current)) {
        const d = dist.get(current) + this.#graph.getRoad(code).steps;
        if (d < (dist.get(toward) ?? Infinity)) {
          dist.set(toward, d);
          if (!open.includes(toward)) open.push(toward);
        }
      }
    }
    let best = null;
    for (const [id, d] of dist) {
      if (this.#graph.getNode(id).kind === 'end' || d === 0) continue;
      if (!best || d > best.d || (d === best.d && id < best.id)) best = { id, d };
    }
    return best?.id ?? null;
  }
}
