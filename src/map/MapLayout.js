// BUDALA — Harita yerleşimi
// map.json yalnız düğümlerin konumunu verir; kutuların yeri burada hesaplanır.
// Her yol, iki ucu arasında hafif kavisli bir eğridir; kutular eğri boyunca eşit aralıkla dizilir.
// Çizimden bağımsızdır (DOM yok): testte ve ekranda aynı koordinatlar kullanılır.

import { GameConfig } from '../core/GameConfig.js';

const SAMPLES = 160; // eğri kaç parçayla ölçülür

// Yol kodundan sabit bir sayı: kavisin yönü ve miktarı her açılışta aynı olsun
function hashCode(text) {
  let h = 7;
  for (const ch of text) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return h;
}

export class MapLayout {
  #graph;
  #points = new Map(); // nokta kimliği (kutu ya da kanonik düğüm) -> { x, y }
  #roads = new Map();  // yol kodu -> { samples, lengths, total, bridges: [{x,y,afterTile}] }

  constructor(graph) {
    this.#graph = graph;
    const { worldScale, margin } = GameConfig.map;
    const space = graph.meta?.koordinat_uzayi ?? { genislik: 1650, yukseklik: 2240 };
    this.width = space.genislik * worldScale + margin * 2;
    this.height = space.yukseklik * worldScale + margin * 2;

    for (const id of graph.allNodeIds()) {
      const pos = graph.getNode(id).pos ?? { x: 0, y: 0 };
      this.#points.set(id, { x: pos.x * worldScale + margin, y: pos.y * worldScale + margin });
    }
    // Yollar üst üste binmesin: kesişen yolun kıvrımı azaltılır (en çok 4 deneme, sonra düz kavis)
    const scale = new Map(graph.allRoads().map((r) => [r.code, 1]));
    for (const road of graph.allRoads()) this.#layoutRoad(road, 1);
    for (let pass = 0; pass < 5; pass++) {
      const crossing = this.#crossingRoads(graph.allRoads());
      if (!crossing.size) break;
      for (const code of crossing) {
        const k = pass >= 4 ? 0 : scale.get(code) * 0.5;
        scale.set(code, k);
        this.#layoutRoad(graph.getRoad(code), k);
      }
    }
  }

  // Birbirini kesen yolların kodları (uçlara yakın kısımlar sayılmaz: aynı düğümde birleşen yollar)
  #crossingRoads(roads) {
    const poly = new Map();
    for (const r of roads) {
      const s = this.#roads.get(r.code)?.samples ?? [];
      const step = 4;
      const pts = [];
      for (let i = Math.floor(s.length * 0.08); i <= Math.ceil(s.length * 0.92); i += step) if (s[i]) pts.push(s[i]);
      poly.set(r.code, pts);
    }
    const hit = (p1, p2, p3, p4) => {
      const d = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
      const d1 = d(p3, p4, p1), d2 = d(p3, p4, p2), d3 = d(p1, p2, p3), d4 = d(p1, p2, p4);
      return ((d1 > 0) !== (d2 > 0)) && ((d3 > 0) !== (d4 > 0));
    };
    const out = new Set();
    for (let i = 0; i < roads.length; i++) {
      for (let j = i + 1; j < roads.length; j++) {
        const a = poly.get(roads[i].code), b = poly.get(roads[j].code);
        let crosses = false;
        for (let x = 1; x < a.length && !crosses; x++) {
          for (let y = 1; y < b.length; y++) {
            if (hit(a[x - 1], a[x], b[y - 1], b[y])) { crosses = true; break; }
          }
        }
        if (crosses) {
          // Kıvrımı daha büyük olanı düzelt (ikisini birden değil)
          out.add(roads[i].steps >= roads[j].steps ? roads[i].code : roads[j].code);
        }
      }
    }
    return out;
  }

  #layoutRoad(road, k = 1) {
    const a = this.#points.get(road.from);
    const b = this.#points.get(road.to);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    // Köprü bağlantısı ve D yolu düz; diğerleri kavisli
    const h = hashCode(road.code);
    const bend = road.steps === 0 || road.code === 'D' ? 0 : ((h % 5) - 2) / 2; // -1..1
    const offset = len * GameConfig.map.curve * bend * Math.max(k, 0.3);
    const control = { x: (a.x + b.x) / 2 + (-dy / len) * offset, y: (a.y + b.y) / 2 + (dx / len) * offset };

    // Ana kavis + yol boyunca kıvrımlar (uçlarda sıfır, ortada en büyük). Köprü bağlantısı düz kalır.
    const zigzag = road.shape === 'zigzag';
    const waves = road.steps === 0 ? 0 : zigzag ? 5 : 1 + (h % 3) + Math.floor(road.steps / 12);
    const amp = road.steps === 0 ? 0 : zigzag
      ? len * GameConfig.map.zigzag * k // U ve ters U: büyük, düzenli kıvrımlar
      : Math.min(GameConfig.map.wiggleMax, len * GameConfig.map.wiggle) * (h % 2 ? 1 : -1) * k;
    const samples = [];
    for (let i = 0; i <= SAMPLES; i++) {
      const t = i / SAMPLES;
      const u = 1 - t;
      const base = { x: u * u * a.x + 2 * u * t * control.x + t * t * b.x, y: u * u * a.y + 2 * u * t * control.y + t * t * b.y };
      // eğrinin o noktadaki dik yönü
      const tx = 2 * u * (control.x - a.x) + 2 * t * (b.x - control.x);
      const ty = 2 * u * (control.y - a.y) + 2 * t * (b.y - control.y);
      const tl = Math.hypot(tx, ty) || 1;
      const envelope = zigzag ? Math.min(1, Math.sin(t * Math.PI) * 3) : Math.sin(t * Math.PI);
      const w = amp * Math.sin(t * Math.PI * waves) * envelope;
      samples.push({ x: base.x + (-ty / tl) * w, y: base.y + (tx / tl) * w });
    }
    const lengths = [0];
    for (let i = 1; i < samples.length; i++) {
      lengths.push(lengths[i - 1] + Math.hypot(samples[i].x - samples[i - 1].x, samples[i].y - samples[i - 1].y));
    }
    const info = { samples, lengths, total: lengths[lengths.length - 1], bridges: [] };
    this.#roads.set(road.code, info);

    // Ara kutular: n / adım oranında (n, yolun "from" ucundan sayılır)
    for (const tile of road.middleTiles) this.#points.set(tile.id, this.#at(info, tile.n / road.steps));
    for (const after of road.bridgesAfterTile) {
      info.bridges.push({ afterTile: after, ...this.#at(info, (after + 0.5) / road.steps) });
    }
    if (road.steps === 0) info.bridges.push({ afterTile: 0, ...this.#at(info, 0.5), whole: true });
  }

  // Eğri üzerinde uzunluk oranına göre nokta
  #at(info, fraction) {
    const target = Math.max(0, Math.min(1, fraction)) * info.total;
    let i = 1;
    while (i < info.lengths.length - 1 && info.lengths[i] < target) i++;
    const span = info.lengths[i] - info.lengths[i - 1] || 1;
    const k = (target - info.lengths[i - 1]) / span;
    const p = info.samples[i - 1];
    const q = info.samples[i];
    return { x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k };
  }

  // Kutu ya da düğüm kimliğinin dünya koordinatı (takma ad da olur)
  pointOf(id) {
    const canonical = this.#graph.canonicalId(id) ?? id;
    return this.#points.get(canonical) ?? null;
  }

  // Yolun eğri noktaları (çizim için)
  roadSamples(code) {
    return this.#roads.get(code)?.samples ?? [];
  }

  // Yolun verilen düğüm tarafındaki ilk parçası (sisli yolun ucunu göstermek için)
  roadStub(code, fromNodeId, fraction) {
    const road = this.#graph.getRoad(code);
    const info = this.#roads.get(code);
    if (!road || !info) return [];
    const forward = road.from === this.#graph.canonicalId(fromNodeId);
    const count = Math.max(2, Math.round(SAMPLES * fraction));
    return forward ? info.samples.slice(0, count) : info.samples.slice(-count).reverse();
  }

  // Yarım açık yol: girilen uçtan ilk N kutuyu kapsayan eğri parçası (N. kutunun biraz ötesine kadar)
  roadSamplesUpTo(code, fromNodeId, tiles) {
    const road = this.#graph.getRoad(code);
    const info = this.#roads.get(code);
    if (!road || !info || !road.steps) return [];
    const fraction = Math.min(1, (tiles + 0.45) / road.steps);
    const forward = road.from === this.#graph.canonicalId(fromNodeId);
    const limit = fraction * info.total;
    const out = [];
    if (forward) {
      for (let i = 0; i < info.samples.length && info.lengths[i] <= limit; i++) out.push(info.samples[i]);
      out.push(this.#at(info, fraction));
    } else {
      for (let i = info.samples.length - 1; i >= 0 && info.total - info.lengths[i] <= limit; i--) out.push(info.samples[i]);
      out.push(this.#at(info, 1 - fraction));
    }
    return out;
  }

  roadBridges(code) {
    return this.#roads.get(code)?.bridges ?? [];
  }
}
