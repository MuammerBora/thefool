// BUDALA — Hava ve vakit (FAZ 11, 6. adım; kullanıcı ayrıntıyı Claude'a bıraktı). YALNIZ GÖRSEL VE SES: kurallara,
// kaynaklara, harekete dokunmaz. Kayda bir şey yazmaz; tur sayısından ve yolcunun bulunduğu yerden türetilir.
// - Vakit: her 7 turda bir ilerler: sabah → öğle → akşam → gece (bir gün 28 tur).
// - Hava: dağ geçidinde yoğun kar, dağ bölgesinde hafif kar; orman ve nehirde dönem dönem yağmur (5 turluk dilimler,
//   kabaca dörtte bir), ova ve şehirde açık.

const PHASES = ['sabah', 'ogle', 'aksam', 'gece'];
export const ROUNDS_PER_PHASE = 7;

function hash(n) {
  let x = (n * 2654435761) >>> 0;
  x ^= x >>> 15; x = Math.imul(x, 2246822519) >>> 0; x ^= x >>> 13;
  return x >>> 0;
}

export class Atmosphere {
  static phase(round) {
    return PHASES[Math.floor(Math.max(0, (round ?? 1) - 1) / ROUNDS_PER_PHASE) % PHASES.length];
  }

  // { vakit, hava: 'acik'|'yagmur'|'kar', siddet: 0–1 }
  static of(graph, round, position) {
    const vakit = Atmosphere.phase(round);
    let hava = 'acik';
    let siddet = 0;
    const road = position?.roadCode ? graph.getRoad(position.roadCode) : null;
    const node = position?.nodeId ? graph.getNode(graph.canonicalId(position.nodeId)) : null;
    const region = road?.region ?? node?.region;
    // (FAZ 11.9, kullanıcı) Ahlatçık hep karlı: köyde ve yolunun ikinci yarısından itibaren yoğun kar
    const snowRoad = road?.code === 'RRRL' && (position.fromNodeId === 'RRR12' ? position.step >= road.steps / 2 : position.step <= road.steps / 2);
    if (node?.id === 'RRRL25#' || snowRoad) { hava = 'kar'; siddet = 0.9; }
    else if (road?.kind === 'mountain') { hava = 'kar'; siddet = 1; }
    else if (region === 'R') { hava = 'kar'; siddet = 0.45; }
    else if ((region === 'S' || region === 'L') && !road?.street && !node?.sehir) {
      if (hash(Math.floor((round ?? 1) / 5) + (region === 'L' ? 101 : 0)) % 4 === 0) { hava = 'yagmur'; siddet = 0.7; }
    }
    return { vakit, hava, siddet };
  }
}
