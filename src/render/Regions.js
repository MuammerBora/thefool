// BUDALA — Bölge boyayıcı (FAZ 11, kullanıcının bölge çizimi; yalnız görünüm, kural bilmez)
// map.json > bolgeler: deniz, ıssız toprak, dağ, kanyon, orman, kara orman, ova, geçiş. irmaklar: dereler.
// acilislar: sis kuralından bağımsız, bir düğüm açılınca görünen şeritler (ırmak ağzı, kıyı).
// Çizim, açılmış zeminin üstüne "source-atop" ile yapılır: bölge yalnız açılmış bantların içinde görünür.

import { GameConfig } from '../core/GameConfig.js';

function noise(i, salt) {
  const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return x - Math.floor(x);
}

export const REGION_BASE = Object.freeze({
  deniz: '#1d4266', issiz: '#6b5b45', dag: '#3d3a35', kanyon: '#8a4e32',
  orman: '#22462a', karaorman: '#0f1c12', ova: '#6c9a40', gecis: '#5b8645', duz: '#6a9c44', kar: '#e6eaf0',
  ciftlik: '#6c9e42', cayir: '#72a448' // (FAZ 11.9.2) Ambarlı çiftlikleri ve ovası
});

const CELL = 40; // bölge ızgarası (dünya birimi)
const OFF = 20000; // hücre anahtarı kaydırması (haritanın kuzeyi eksi koordinatta)

export class RegionPainter {
  #ok = false;
  #grid = null; #gx = 0; #gy = 0; #cols = 0; #rows = 0;
  #roadHash = new Map();

  constructor(graph, layout) {
    const { worldScale: ws, margin: mg } = GameConfig.map;
    const W = ([x, y]) => ({ x: x * ws + mg, y: y * ws + mg });
    this.ws = ws;
    this.graph = graph;
    this.layout = layout;
    this.regions = (graph.regions ?? []).map((r, i) => ({ ...r, i, poly: r.nokta.map(W) }));
    this.rivers = (graph.rivers ?? []).map((r) => ({ ...r, pts: smooth(r.nokta.map(W)) }));
    this.reveals = (graph.regionReveals ?? []).map((r) => {
      if (!r.alan) return { ...r, pts: smooth(r.nokta.map(W)), width: (r.genislik ?? 120) * ws };
      // Alan olarak açılan yer (ör. Bozkurt Ormanı ve dağları): çokgen + içindeki ızgara noktaları
      const poly = r.alan.map(W);
      const xs = poly.map((p) => p.x), ys = poly.map((p) => p.y);
      const pts = [];
      for (let y = Math.min(...ys); y <= Math.max(...ys); y += CELL) for (let x = Math.min(...xs); x <= Math.max(...xs); x += CELL) if (inside(poly, x, y)) pts.push({ x, y });
      const edge = [];
      for (let i = 0; i <= poly.length; i++) {
        const A = poly[i % poly.length], B = poly[(i + 1) % poly.length], n = Math.max(1, Math.round(Math.hypot(B.x - A.x, B.y - A.y) / 18));
        for (let k = 0; k < n; k++) edge.push({ x: A.x + (B.x - A.x) * k / n, y: A.y + (B.y - A.y) * k / n });
      }
      return { ...r, poly, pts, edge, width: 100 };
    });
    this.boats = (graph.boatRoutes ?? []).map((route) => {
      const pts = smooth(route.map(W));
      let total = 0;
      const cum = pts.map((p, i) => (total += i ? Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) : 0));
      return { pts, cum, total };
    });
    this.#ok = this.regions.length > 0;
  }

  get active() { return this.#ok; }

  // Bir kez: hangi hücre hangi bölgede (sonraki üstte) ve yol noktalarının kovaları
  #build() {
    if (this.#grid) return;
    for (const r of this.graph.allRoads()) {
      for (const p of this.layout.roadSamples(r.code)) {
        const k = `${Math.floor(p.x / 80)},${Math.floor(p.y / 80)}`;
        if (!this.#roadHash.has(k)) this.#roadHash.set(k, []);
        this.#roadHash.get(k).push(p);
      }
    }
    const all = this.regions.flatMap((r) => r.poly);
    if (!all.length) { this.#grid = new Int8Array(0); return; }
    const x0 = Math.min(...all.map((p) => p.x)), y0 = Math.min(...all.map((p) => p.y));
    const x1 = Math.max(...all.map((p) => p.x)), y1 = Math.max(...all.map((p) => p.y));
    this.#gx = x0; this.#gy = y0;
    this.#cols = Math.ceil((x1 - x0) / CELL) + 1; this.#rows = Math.ceil((y1 - y0) / CELL) + 1;
    const g = new Int8Array(this.#cols * this.#rows).fill(-1);
    for (const r of this.regions) {
      const xs = r.poly.map((p) => p.x), ys = r.poly.map((p) => p.y);
      const c0 = Math.max(0, Math.floor((Math.min(...xs) - x0) / CELL)), c1 = Math.min(this.#cols - 1, Math.ceil((Math.max(...xs) - x0) / CELL));
      const r0 = Math.max(0, Math.floor((Math.min(...ys) - y0) / CELL)), r1 = Math.min(this.#rows - 1, Math.ceil((Math.max(...ys) - y0) / CELL));
      for (let rr = r0; rr <= r1; rr++) for (let cc = c0; cc <= c1; cc++) {
        if (inside(r.poly, x0 + (cc + 0.5) * CELL, y0 + (rr + 0.5) * CELL)) g[rr * this.#cols + cc] = r.i;
      }
    }
    this.#grid = g;
  }

  regionAt(x, y) {
    this.#build();
    const c = Math.floor((x - this.#gx) / CELL), r = Math.floor((y - this.#gy) / CELL);
    if (c < 0 || r < 0 || c >= this.#cols || r >= this.#rows) return null;
    const i = this.#grid[r * this.#cols + c];
    return i < 0 ? null : this.regions[i];
  }

  nearRoad(x, y, d) {
    this.#build();
    const bx = Math.floor(x / 80), by = Math.floor(y / 80), span = Math.ceil(d / 80);
    for (let j = -span; j <= span; j++) for (let i = -span; i <= span; i++) {
      for (const p of this.#roadHash.get(`${bx + i},${by + j}`) ?? []) if (Math.abs(p.x - x) < d && Math.abs(p.y - y) < d && Math.hypot(p.x - x, p.y - y) < d) return true;
    }
    return false;
  }

  // Sis dışı açılan şeritler: düğümlerinden biri açıksa
  openReveals(fog) {
    return this.reveals.filter((r) => r.dugumler.some((id) => fog.nodes.includes(id)));
  }

  // Açık şeridin içinde mi (bulut kenarı oraya konmasın)
  insideReveal(reveals, x, y) {
    for (const rv of reveals) {
      if (rv.poly) { if (inside(rv.poly, x, y)) return true; continue; }
      const r2 = (rv.width * 0.62) ** 2;
      for (let i = 0; i < rv.pts.length; i += 2) { const p = rv.pts[i]; if ((p.x - x) ** 2 + (p.y - y) ** 2 < r2) return true; }
    }
    return this.regionAt(x, y)?.tur === 'deniz';
  }

  // Şeridin zemin rengi: ortasındaki bölgenin rengi
  revealColor(rv) {
    const p = rv.poly ? rv.pts[Math.floor(rv.pts.length / 2)] : rv.pts[Math.floor(rv.pts.length / 2)];
    return REGION_BASE[this.regionAt(p.x, p.y)?.tur] ?? REGION_BASE.deniz;
  }

  // Açılmış hücreler (yalnız ekran çevresindekiler): bantların dünya noktalarından
  revealedCells(bands, box, inner = false) {
    const set = new Set();
    const rad = 150, span = Math.ceil(rad / CELL);
    for (const b of bands) {
      const R = (b.radius ?? rad) * (inner ? 0.62 : 1), sp = Math.ceil(R / CELL) || span;
      for (let i = 0; i < b.pts.length; i += (b.dense ? 1 : 2)) {
        const p = b.pts[i];
        if (p.x < box.x0 - R || p.x > box.x1 + R || p.y < box.y0 - R || p.y > box.y1 + R) continue;
        const c = Math.floor(p.x / CELL), r = Math.floor(p.y / CELL);
        for (let dr = -sp; dr <= sp; dr++) for (let dc = -sp; dc <= sp; dc++) {
          if ((dc * dc + dr * dr) * CELL * CELL > (R + CELL) * (R + CELL)) continue;
          set.add((r + dr + OFF) * 100000 + (c + dc + OFF));
        }
      }
    }
    return set;
  }

  static cellOf(x, y) { return (Math.floor(y / CELL) + OFF) * 100000 + Math.floor(x / CELL) + OFF; }

  // Bölgeleri boya (çağıran source-atop ayarlar). out: hareketli ayrıntıların yerleri (deniz, gözler).
  // Dönen: uzun süsler (dağ, ağaç, kaya kulesi); çağıran bunları kırpmadan, bulut kenarının altında çizer
  paint(ctx, S, z, cells, inner, out) {
    this.#build();
    const u = Math.max(1, Math.round(2 * z * 2) / 2);
    // 1) Taban renkleri
    for (const r of this.regions) {
      const poly = r.poly.map(S);
      ctx.beginPath(); poly.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath();
      if (r.tur === 'deniz') { // kıyıda kum, köpük
        ctx.strokeStyle = '#cdb98a'; ctx.lineWidth = Math.max(3, 34 * z); ctx.lineJoin = 'round'; ctx.stroke();
        ctx.fillStyle = REGION_BASE.deniz; ctx.fill();
        ctx.strokeStyle = 'rgba(235,245,250,0.55)'; ctx.lineWidth = Math.max(1, 3 * z); ctx.stroke();
      } else { ctx.fillStyle = REGION_BASE[r.tur] ?? '#5d7a3a'; ctx.fill(); }
    }
    // 2) Hücre benekleri (zemin dokusu) ve süs yerleri
    const spots = [];
    for (const key of cells) {
      const c = (key % 100000) - OFF, rr = Math.floor(key / 100000) - OFF; // (hata) eksi koordinatlar: kayık anahtar
      const cx = c * CELL, cy = rr * CELL, k = c * 7919 + rr * 104729;
      const reg = this.regionAt(cx + CELL / 2, cy + CELL / 2);
      if (!reg) continue;
      const t = reg.tur;
      if (t === 'duz') continue; // (kullanıcı) dümdüz yeşil: doku ve süs yok
      const p0 = S({ x: cx, y: cy });
      const cs = CELL * z;
      // doku: bir iki düzensiz leke
      ctx.fillStyle = MOTTLE[t][Math.floor(noise(k, 1) * MOTTLE[t].length)];
      ctx.fillRect(p0.x + noise(k, 2) * cs * 0.5, p0.y + noise(k, 3) * cs * 0.5, cs * (0.3 + noise(k, 4) * 0.5), cs * (0.2 + noise(k, 5) * 0.3));
      const per = t === 'karaorman' ? 2 : 1;
      for (let j = 0; j < per; j++) {
        const kk = k + j * 31337;
        const x = cx + noise(kk, 6) * CELL, y = cy + noise(kk, 7) * CELL;
        const n = noise(kk, 8);
        const kind = pick(t, n, noise(kk, 9));
        if (!kind) continue;
        const clear = CLEAR[kind] ?? 40;
        if (this.nearRoad(x, y, clear)) continue;
        if (t === 'deniz') { out.sea.push({ x, y, k: kk, kind }); continue; }
        if (kind === 'goz') { out.eyes.push({ x, y, k: kk }); continue; }
        const tall = TALL.has(kind);
        if (tall && !inner.has(RegionPainter.cellOf(x, y))) continue;
        spots.push({ x, y, k: kk, kind, tall, f: 0.75 + noise(kk, 10) * 0.6 });
      }
    }
    // 3) Dereler (bölge dokusunun üstünde, süslerin altında)
    for (const rv of this.rivers) {
      const pts = rv.pts.map(S);
      if (pts.length < 2) continue;
      const line = () => { ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); };
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      line(); ctx.strokeStyle = '#4b5a3a'; ctx.lineWidth = Math.max(4, (rv.sandal ? 46 : 30) * z); ctx.stroke();
      line(); ctx.strokeStyle = '#2f6a92'; ctx.lineWidth = Math.max(3, (rv.sandal ? 34 : 20) * z); ctx.stroke();
      line(); ctx.strokeStyle = 'rgba(140,195,225,0.5)'; ctx.lineWidth = Math.max(1, 4 * z); ctx.stroke();
      for (let i = 0; i < rv.pts.length; i += 3) if (cells.has(RegionPainter.cellOf(rv.pts[i].x, rv.pts[i].y))) out.river.push(rv.pts[i]);
    }
    if (z < 0.12) return [];
    // 4) Küçük süsler (kırpılmış)
    for (const s of spots) if (!s.tall) DRAW[s.kind]?.(ctx, S(s), u, s, z);
    return spots.filter((s) => s.tall).sort((a, b) => a.y - b.y);
  }

  drawTall(ctx, S, z, spots) {
    const u = Math.max(1, Math.round(2 * z * 2) / 2);
    for (const s of spots) DRAW[s.kind]?.(ctx, S(s), u, s, z);
  }
}

// ---- yardımcılar ----
function inside(poly, x, y) {
  let ins = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) ins = !ins;
  }
  return ins;
}

// Catmull-Rom ile yumuşatılmış çizgi (ırmak, kıyı, sandal yolu)
function smooth(pts) {
  if (pts.length < 3) return pts;
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    const n = Math.max(2, Math.round(Math.hypot(p2.x - p1.x, p2.y - p1.y) / 24));
    for (let s = 0; s < n; s++) {
      const t = s / n, t2 = t * t, t3 = t2 * t;
      out.push({
        x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
        y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3)
      });
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

const MOTTLE = {
  deniz: ['rgba(40,90,130,0.45)', 'rgba(20,50,80,0.4)', 'rgba(60,110,150,0.3)'],
  issiz: ['rgba(90,74,54,0.6)', 'rgba(120,100,72,0.45)', 'rgba(70,58,44,0.5)'],
  dag: ['rgba(70,66,60,0.55)', 'rgba(40,38,34,0.5)', 'rgba(90,84,74,0.35)'],
  kanyon: ['rgba(160,92,54,0.5)', 'rgba(110,60,38,0.55)', 'rgba(190,120,70,0.35)'],
  orman: ['rgba(30,70,36,0.6)', 'rgba(20,50,26,0.55)', 'rgba(50,90,44,0.35)'],
  karaorman: ['rgba(6,14,8,0.6)', 'rgba(18,32,20,0.55)', 'rgba(12,24,16,0.5)'],
  ova: ['rgba(130,170,70,0.45)', 'rgba(90,140,50,0.45)', 'rgba(150,180,80,0.35)'],
  duz: ['rgba(0,0,0,0)'],
  ciftlik: ['rgba(120,165,64,0.4)', 'rgba(90,140,50,0.35)', 'rgba(150,180,80,0.3)'],
  cayir: ['rgba(130,180,80,0.25)', 'rgba(100,150,60,0.2)'],
  kar: ['rgba(200,210,225,0.6)', 'rgba(255,255,255,0.7)', 'rgba(180,192,210,0.45)'],
  gecis: ['rgba(110,150,70,0.45)', 'rgba(70,110,56,0.45)', 'rgba(130,140,80,0.35)']
};

// Hücre başına süs seçimi (n: olasılık, m: tür)
function pick(t, n, m) {
  switch (t) {
    case 'deniz': return n > 0.86 ? (m > 0.93 ? 'balikci' : 'dalga') : null;
    case 'issiz': return n > 0.82 ? 'camur' : n > 0.66 ? 'catlak' : n > 0.6 ? 'kuru_cali' : n > 0.55 ? 'tas' : null;
    case 'dag': return n > 0.45 ? 'dag' : n > 0.35 ? 'kaya' : null;
    case 'kanyon': return n > 0.78 ? 'kayalik' : n > 0.58 ? 'catlak_kizil' : n > 0.52 ? 'kaya' : null;
    case 'orman': return n > 0.12 ? (m > 0.35 ? 'cam' : 'yuvarlak') : null;
    case 'karaorman': return n > 0.985 ? 'goz' : n > 0.05 ? 'kara_cam' : null;
    case 'ova': return n > 0.9 ? 'cali' : n > 0.62 ? 'cicek' : n > 0.4 ? 'ot' : null;
    case 'kar': return n > 0.78 ? 'karli_cam' : n > 0.66 ? 'kar_tumsek' : null;
    case 'gecis': return n > 0.86 ? 'tepe' : n > 0.7 ? (m > 0.5 ? 'yuvarlak' : 'cam') : n > 0.45 ? 'ot' : null;
    // (FAZ 11.9.2) Ambarlı çiftlikleri: tarlalar, seyrek çiftlik evleri, seyrek ağaç; ova: dümdüz, birkaç ağaç
    case 'ciftlik': return n > 0.86 ? 'ciftev' : n > 0.5 ? 'tarla' : n > 0.44 ? 'yuvarlak' : n > 0.34 ? 'ot' : null;
    case 'cayir': return n > 0.95 ? 'yuvarlak' : n > 0.85 ? 'ot' : null;
    default: return null;
  }
}
const TALL = new Set(['dag', 'tepe', 'kayalik', 'cam', 'kara_cam', 'yuvarlak', 'karli_cam', 'ciftev']);
const CLEAR = { tarla: 40, ciftev: 44, karli_cam: 40, kar_tumsek: 26,  dag: 70, tepe: 60, kayalik: 50, cam: 38, yuvarlak: 38, kara_cam: 34, goz: 40, cicek: 26, ot: 24, camur: 36, catlak: 26, dalga: 10, balikci: 60 };

const snap = (v, u) => Math.round(v / u) * u;

const DRAW = {
  // 2.2 boyutlu dağ: aydınlık sol yüz, gölgeli sağ yüz, karlı tepe, dibinde gölge
  dag(ctx, p, u, s, z) {
    const w = (58 + noise(s.k, 11) * 50) * z * s.f, h = w * (0.7 + noise(s.k, 12) * 0.35);
    const x = snap(p.x, u), y = snap(p.y, u), peak = x + (noise(s.k, 13) - 0.5) * w * 0.3;
    ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse(x + w * 0.12, y + 2 * u, w * 0.6, Math.max(2, 5 * z), 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#5e574c'; ctx.beginPath(); ctx.moveTo(x - w / 2, y); ctx.lineTo(peak, y - h); ctx.lineTo(peak + w * 0.08, y); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#2b2824'; ctx.beginPath(); ctx.moveTo(peak + w * 0.08, y); ctx.lineTo(peak, y - h); ctx.lineTo(x + w / 2, y); ctx.closePath(); ctx.fill();
    // sırt çizgisi ve kaya basamakları
    ctx.fillStyle = '#756c5e';
    for (let i = 1; i < 4; i++) { const t = i / 4; ctx.fillRect(snap(peak - (peak - (x - w / 2)) * t + 2 * u, u), snap(y - h + h * t, u), Math.max(u, w * 0.08), u); }
    if (h > 60 * z) { // kar
      const c = 0.26;
      ctx.fillStyle = '#d8dbe2'; ctx.beginPath(); ctx.moveTo(peak, y - h); ctx.lineTo(peak - (peak - (x - w / 2)) * c, y - h + h * c); ctx.lineTo(peak - w * 0.04, y - h + h * c * 0.7); ctx.lineTo(peak + w * 0.03, y - h + h * c); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#9aa0ae'; ctx.beginPath(); ctx.moveTo(peak, y - h); ctx.lineTo(peak + w * 0.03, y - h + h * c); ctx.lineTo(peak + (x + w / 2 - peak) * c, y - h + h * c * 0.9); ctx.closePath(); ctx.fill();
    }
  },
  kaya(ctx, p, u, s) {
    const x = snap(p.x, u), y = snap(p.y, u), w = 6 * u * s.f;
    ctx.fillStyle = '#2a2622'; ctx.fillRect(x - w / 2, y - u, w, 2 * u);
    ctx.fillStyle = '#6e665a'; ctx.fillRect(x - w / 2, y - 2.5 * u, w, 1.5 * u);
    ctx.fillStyle = '#8f877a'; ctx.fillRect(x - w / 2 + u, y - 3 * u, w * 0.5, u);
  },
  tepe(ctx, p, u, s, z) { // geçiş bölgesinde alçak, yayvan tepe: aydınlık sırt, gölgeli doğu yamacı
    const w = (80 + noise(s.k, 14) * 60) * z, h = w * 0.16;
    const x = Math.round(p.x), y = Math.round(p.y);
    ctx.fillStyle = 'rgba(30,50,20,0.25)'; ctx.beginPath(); ctx.ellipse(x + w * 0.08, y + h * 0.2, w / 2, h * 0.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#64924a'; ctx.beginPath(); ctx.ellipse(x, y, w / 2, h, 0, Math.PI, 0); ctx.fill();
    ctx.fillStyle = 'rgba(40,70,30,0.45)'; ctx.beginPath(); ctx.ellipse(x, y, w / 2, h, 0, -Math.PI / 2, 0); ctx.lineTo(x, y); ctx.fill();
    ctx.fillStyle = 'rgba(170,200,110,0.5)'; ctx.fillRect(x - w * 0.3, y - h * 0.85, w * 0.22, Math.max(1, u * 0.7));
  },
  kayalik(ctx, p, u, s, z) { // kanyonda katmanlı kızıl kaya kulesi
    const w = (34 + noise(s.k, 15) * 30) * z * s.f, h = w * (0.8 + noise(s.k, 16) * 0.7);
    const x = snap(p.x - w / 2, u), y = snap(p.y, u);
    ctx.fillStyle = 'rgba(30,10,4,0.45)'; ctx.fillRect(x + w * 0.3, y - u, w, 3 * u);
    ctx.fillStyle = '#7a3f24'; ctx.fillRect(x, y - h, w, h);
    ctx.fillStyle = '#4e2414'; ctx.fillRect(x + w * 0.62, y - h, w * 0.38, h);
    ctx.fillStyle = '#c07a48'; ctx.fillRect(x, y - h, w, Math.max(u, 3 * z));
    ctx.fillStyle = 'rgba(40,16,6,0.5)';
    for (let i = 1; i < 4; i++) ctx.fillRect(x, snap(y - h + (h * i) / 4, u), w, Math.max(1, u * 0.5));
  },
  catlak_kizil(ctx, p, u, s) {
    ctx.fillStyle = '#3e1a0c';
    let x = snap(p.x, u), y = snap(p.y, u);
    for (let i = 0; i < 5; i++) { ctx.fillRect(x, y, 2 * u, u); x += 2 * u; y += (noise(s.k, 20 + i) > 0.5 ? 1 : -1) * u; }
  },
  catlak(ctx, p, u, s) {
    ctx.fillStyle = 'rgba(50,38,26,0.7)';
    let x = snap(p.x, u), y = snap(p.y, u);
    for (let i = 0; i < 4; i++) { ctx.fillRect(x, y, 2 * u, u * 0.7); x += 2 * u; y += (noise(s.k, 30 + i) > 0.5 ? 1 : -1) * u; }
  },
  camur(ctx, p, u, s) { // çamur birikintisi
    const w = 10 * u * s.f;
    ctx.fillStyle = '#4a3a28'; ctx.fillRect(snap(p.x - w / 2, u), snap(p.y - u, u), w, 3 * u);
    ctx.fillStyle = '#5a4832'; ctx.fillRect(snap(p.x - w / 2 + u, u), snap(p.y - 2 * u, u), w - 2 * u, u);
    ctx.fillStyle = 'rgba(150,140,120,0.45)'; ctx.fillRect(snap(p.x - w / 4, u), snap(p.y, u), 2 * u, u * 0.6);
  },
  kuru_cali(ctx, p, u) {
    ctx.fillStyle = '#3e3020';
    const x = snap(p.x, u), y = snap(p.y, u);
    ctx.fillRect(x, y - 4 * u, u, 4 * u); ctx.fillRect(x - 2 * u, y - 3 * u, 2 * u, u); ctx.fillRect(x + u, y - 5 * u, 2 * u, u); ctx.fillRect(x - u, y - 6 * u, u, 2 * u);
  },
  tas(ctx, p, u) { ctx.fillStyle = '#857a68'; ctx.fillRect(snap(p.x, u), snap(p.y, u), 2 * u, u); },
  karli_cam(ctx, p, u, s) {
    pine(ctx, p, u * 1.4 * s.f, s.k, ['#2a4a38', '#24402f', '#30503c'], '#3a2a1e');
    const w = u * 1.4 * s.f, x = Math.round(p.x), y = Math.round(p.y);
    ctx.fillStyle = '#f4f7fb'; ctx.fillRect(x - 5 * w, y - 6 * w, 10 * w, 1.2 * w); ctx.fillRect(x - 3.5 * w, y - 9 * w, 7 * w, 1.2 * w); ctx.fillRect(x - 2 * w, y - 12 * w, 4 * w, 1.4 * w);
  },
  kar_tumsek(ctx, p, u, s) {
    ctx.fillStyle = '#ffffff'; ctx.fillRect(snap(p.x - 4 * u, u), snap(p.y - u, u), 8 * u * s.f, 2 * u);
    ctx.fillStyle = '#c8d2e0'; ctx.fillRect(snap(p.x - 3 * u, u), snap(p.y + u, u), 7 * u * s.f, u * 0.7);
  },
  cam(ctx, p, u, s) { pine(ctx, p, u * 1.4 * s.f, s.k, ['#23502a', '#2c5e30', '#1d4524'], '#4a2a1a'); },
  kara_cam(ctx, p, u, s) { pine(ctx, p, u * 1.6 * s.f, s.k, ['#0d2212', '#12301a', '#0a1a0e'], '#22140c'); },
  yuvarlak(ctx, p, u, s) {
    const x = snap(p.x, u), y = snap(p.y, u), r = 5 * u * s.f;
    ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(x - r, y, 2 * r, u * 1.5);
    ctx.fillStyle = '#4a2e1a'; ctx.fillRect(x - u / 2, y - 3 * u, u, 3 * u);
    ctx.fillStyle = '#2f6a34'; ctx.fillRect(x - r, y - 3 * u - r * 1.4, 2 * r, r * 1.4);
    ctx.fillStyle = '#3e8040'; ctx.fillRect(x - r * 0.7, y - 3 * u - r * 1.8, r * 1.4, r * 0.6);
    ctx.fillStyle = '#245428'; ctx.fillRect(x + r * 0.2, y - 3 * u - r * 1.0, r * 0.8, r * 0.9);
  },
  cicek(ctx, p, u, s) {
    const cols = ['#e8d050', '#e86a6a', '#f2f2f2', '#b48ae0'];
    ctx.fillStyle = '#4e7a2c'; ctx.fillRect(snap(p.x, u), snap(p.y - u, u), u * 0.6, u * 1.5);
    ctx.fillStyle = cols[s.k % cols.length]; ctx.fillRect(snap(p.x - u * 0.2, u), snap(p.y - 2 * u, u), u, u);
    ctx.fillStyle = cols[(s.k + 1) % cols.length]; ctx.fillRect(snap(p.x + 3 * u, u), snap(p.y + u, u), u, u);
  },
  ot(ctx, p, u) {
    ctx.fillStyle = '#4e7a30';
    const x = snap(p.x, u), y = snap(p.y, u);
    ctx.fillRect(x, y - 2 * u, u * 0.7, 2 * u); ctx.fillRect(x + u, y - 3 * u, u * 0.7, 3 * u); ctx.fillRect(x + 2 * u, y - 1.5 * u, u * 0.7, 1.5 * u);
  },
  tarla(ctx, p, u, s) { // sürülmüş tarla ya da ekin sıraları
    const x = snap(p.x - 9 * u, u), y = snap(p.y - 4 * u, u), w = 18 * u * s.f, h = 9 * u;
    const ripe = s.k % 3;
    ctx.fillStyle = ['#8a6a3e', '#c8b050', '#5e8a34'][ripe]; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = ['#6e522e', '#a89038', '#4a7228'][ripe];
    for (let i = 0; i < h; i += 2 * u) ctx.fillRect(x, y + i, w, u * 0.8);
    ctx.fillStyle = '#7a5a32'; ctx.fillRect(x - u, y - u, w + 2 * u, u * 0.6); ctx.fillRect(x - u, y + h, w + 2 * u, u * 0.6); // çit
  },
  ciftev(ctx, p, u, s) { // seyrek çiftlik evi ve yanında saman yığını
    const x = snap(p.x - 5 * u, u), y = snap(p.y, u);
    ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(x + u, y, 12 * u, 1.5 * u);
    ctx.fillStyle = '#d6b47e'; ctx.fillRect(x, y - 6 * u, 10 * u, 6 * u);
    ctx.fillStyle = ['#a8473a', '#8a4a2a', '#6b4f2a'][s.k % 3]; ctx.fillRect(x - u, y - 9 * u, 12 * u, 3 * u);
    ctx.fillStyle = '#3b2a1e'; ctx.fillRect(x + 4 * u, y - 3 * u, 2 * u, 3 * u);
    ctx.fillStyle = '#f0d890'; ctx.fillRect(x + 1 * u, y - 5 * u, 1.5 * u, 1.5 * u);
    ctx.fillStyle = '#d8b850'; ctx.fillRect(x + 12 * u, y - 4 * u, 5 * u, 4 * u); ctx.fillRect(x + 13 * u, y - 5 * u, 3 * u, u); // saman
  },
  cali(ctx, p, u, s) {
    const x = snap(p.x, u), y = snap(p.y, u), w = 7 * u * s.f;
    ctx.fillStyle = '#2f5a24'; ctx.fillRect(x - w / 2, y - 3 * u, w, 3 * u);
    ctx.fillStyle = '#4a7e34'; ctx.fillRect(x - w / 2 + u, y - 4 * u, w - 2 * u, u);
    if (s.k % 3 === 0) { ctx.fillStyle = '#c83a3a'; ctx.fillRect(x - u, y - 3 * u, u, u); ctx.fillRect(x + u, y - 2 * u, u, u); } // kuşburnu
  }
};

function pine(ctx, p, u, k, greens, trunk) {
  const x = snap(p.x, 1), y = snap(p.y, 1);
  ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(x - 4 * u, y, 8 * u, 1.5 * u);
  ctx.fillStyle = trunk; ctx.fillRect(x - u * 0.6, y - 3 * u, 1.2 * u, 3 * u);
  ctx.fillStyle = greens[k % greens.length];
  ctx.fillRect(x - 5 * u, y - 6 * u, 10 * u, 3.5 * u);
  ctx.fillRect(x - 3.5 * u, y - 9 * u, 7 * u, 3.5 * u);
  ctx.fillRect(x - 2 * u, y - 12 * u, 4 * u, 3.5 * u);
  ctx.fillStyle = greens[(k + 1) % greens.length]; ctx.fillRect(x + u, y - 6 * u, 4 * u, 3 * u); ctx.fillRect(x + 0.5 * u, y - 9 * u, 3 * u, 3 * u); // gölgeli yan
}
