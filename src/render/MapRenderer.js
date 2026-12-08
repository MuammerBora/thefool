// BUDALA — Piksel harita çizici
// Haritayı bir canvas'a çizer: sis, açılmış yollar ve kutular, köprüler, düğümler, sisli çıkışlar, figürler.
// Kural bilmez; neyin açık olduğunu yolcunun sis kaydından (player.fog) okur.
// Her şey ekran koordinatında çizilir (yazılar keskin kalsın diye); dünya -> ekran dönüşümü kameradadır.

import { MiniGames } from '../rules/MiniGames.js';
import { spriteFor, characterCanvas } from './CharacterSprites.js';
import { CharacterLook } from './CharacterLook.js';
import { GameConfig } from '../core/GameConfig.js';
import { RegionPainter, REGION_BASE } from './Regions.js';

const COLORS = Object.freeze({
  fog: '#121018',
  fogDot: '#1b1824',
  ground: { D: '#5d7a3a', L: '#3e6a5c', S: '#2f5a34', R: '#6b6150', mountain: '#7c776c', bridge: '#4f6a70' },
  road: '#b8945e',
  roadEdge: '#6e5534',
  mountainRoad: '#a29d92',
  water: '#4f8fb8',
  plank: '#8b5a2b',
  plankDark: '#5a3818',
  stub: '#8a7a5e',
  tile: { plain: '#d8c08a', sans: '#e8b83a', tuccar: '#4f8a3c', yonelim: '#7a5aa8' },
  tileEdge: '#2a2118',
  stag: '#d9c48c',
  wolf: '#8d8d8d',
  label: '#efe3cc',
  labelShadow: '#000',
  open: '#8cc06b',
  locked: '#a8473a'
});

// Sabit sözde rastgele: süs nesneleri her açılışta aynı yerde dursun
// Yerleşim büyüklükleri: kaç halka blok, zemin yarıçapı (dünya birimi)
// (FAZ 11.9.2) Yol arkadaşlarının görünümü (karakter çizicisinden; dört yöne döner)
const COMPANIONS = Object.freeze({
  bora: { gender: 'erkek', look: { sac: 'kisa', sacRenk: '#2a1e16', baslik: 'baret', kiyafet: 'gomlek', renk: '#3d6a9a', aksesuar: 'kemer' } },
  miray: { gender: 'kiz', look: { sac: 'uzun', sacRenk: '#8a5a2a', baslik: 'tac', kiyafet: 'elbise', renk: '#4a9a8a', aksesuar: 'yok' } },
  rifat: { gender: 'erkek', look: { sac: 'kazinmis', sacRenk: '#d8d4cc', baslik: 'kasket', kiyafet: 'ceket', renk: '#6b5a3a', aksesuar: 'yok' } },
  yigit: { gender: 'erkek', look: { sac: 'kivircik', sacRenk: '#2a1e16', baslik: 'yok', kiyafet: 'gomlek', renk: '#7a3a2e', aksesuar: 'kemer' } },
  asker: { gender: 'erkek', look: { sac: 'kisa', sacRenk: '#5a3a22', baslik: 'migfer', kiyafet: 'mont', renk: '#4a5a3a', aksesuar: 'kemer' } },
  tuana: { gender: 'kiz', look: { sac: 'toplu', sacRenk: '#5a3a22', baslik: 'yok', kiyafet: 'elbise', renk: '#d07a9a', aksesuar: 'canta' } }
});
// (FAZ 12) Parseller Camii'nin kavşağa (LLS12) göre yeri ve evsiz arsası (dünya birimi)
const MOSQUE = Object.freeze({ dx: 20, dy: 96, scale: 0.6, clearX: 42, clearUp: 48, clearDown: 10 });
const SETTLEMENT = Object.freeze({
  village: { houses: 9, spread: 34, ground: 62 },
  town: { houses: 16, spread: 50, ground: 88 },
  bigtown: { houses: 20, spread: 58, ground: 100, city: true }, // Mibo mahallesi (Harita 2.3); şehrin evleri sokaklarda (#drawCity)
  landmark: { houses: 0, spread: 30, ground: 60 }
});

// Her yerleşimin uzaktan tanınan simgesi (map.json theme/visual'e göre)
const SETTLEMENT_ICON = Object.freeze({
  LL20: 'degirmen', SS20: 'buyuk', RS20: 'tasocagi', SR20: 'ahir', RR20: 'han', KÖPRÜ_NODE: 'kopru',
  RRR12: 'asit', SSSS25: 'kule', 'SSSL25#': 'bozkurt', LLL20: 'balikci', SSS20: 'orman', LLK12: 'kale_harabe', SL8: 'terk_koy', MEYDAN: 'meydan'
});

// (kullanıcı, 2026-12-06) Bulutlar gri tonlarda, sabit, yoğun ve kabarık
const REVEAL_INNER = 160; // açılan yolun tam görünen zemini (dünya birimi; önce 110)
const REVEAL_OUTER = 270; // çevresinde yarı saydam açılan arazi
const CACHE_MARGIN = 320; // sabit katman önbelleğinin ekran dışı payı (piksel)

// FAZ 11 (kullanıcı): yüksekten geçen yol ve kanyon yolu; RRS, RRSR'nin altından tünelle geçer
const HIGH_ROADS = new Set(['RRSR']);
const BIG_NODES = new Set(['AMBAR', 'BOSTAN', 'HARMAN', 'LSK8', 'RRSS12', 'RRRR25#', 'RRSD12', 'L10', 'S10', 'SRRS25', 'R10', 'RRS20', 'D15', 'LLLL25#', 'RRSS25#', 'RRRL25#']);
const CANYON_ROADS = new Set(['RRSU']);
const TUNNELS = [{ under: 'RRS', over: 'RRSR' }];

const CLOUD_TONES = ['#c9ccd1', '#d4d6da', '#bfc3c9', '#dcdde0', '#b7bcc3', '#cfd1d4'];

function noise(i, salt) {
  const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return x - Math.floor(x);
}

export class MapRenderer {
  #graph;
  #layout;
  #sprites = new Map(); // "cinsiyet|renk" -> offscreen canvas

  #labels = null;
  #ambient = null; // { smoke, river, forest }: sabit katman çizilirken toplanır
  #lastFog = null;
  #snowy = false;
  #tint = { r: 0, g: 0, b: 0, a: 0 }; // vakit rengi (yumuşak geçiş)
  #cacheCam = null; // önbelleğin çizildiği kamera merkezi
  #cache = null;     // sabit katmanın tuvali
  #cacheKey = null;

  // Sabit katmanı değiştiren her şey. (FAZ 11 ölçümü: dalgalar için saniyede 5 kez baştan çizmek 40–60 ms'lik düzenli
  // takılma yapıyordu; deniz dalgası artık dinamik katmanda, sabit katman yalnız kamera/sis/yer değişince ya da 8 sn'de bir.)
  #staticKey(view, scene, fog) {
    const c = view.cam;
    return [view.width, view.height, c.zoom.toFixed(4), scene.viewer.index,
      fog.roads.length, fog.nodes.length, JSON.stringify(fog.partial ?? {}), JSON.stringify(scene.viewer.position),
      scene.preview ?? 0, scene.aheadPreview ?? 0, scene.ghost ?? 0, scene.window ?? 0,
      [...(scene.pending ?? [])].join(','), Math.floor((scene.time ?? 0) / 8000)].join('|'); // 8 sn'de bir güvenlik yenilemesi
  }

  #cacheContext(view, dpr) {
    const w = Math.round(view.width * dpr), h = Math.round(view.height * dpr);
    if (!this.#cache || this.#cache.width !== w || this.#cache.height !== h) {
      this.#cache = (typeof OffscreenCanvas !== 'undefined') ? new OffscreenCanvas(w, h)
        : Object.assign(document.createElement('canvas'), { width: w, height: h });
    }
    const c = this.#cache.getContext('2d');
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, w, h);
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.imageSmoothingEnabled = false;
    return c;
  }

  constructor(graph, layout) {
    this.#graph = graph;
    this.#layout = layout;
    this.#regions = new RegionPainter(graph, layout);
  }
  #regions;

  // view: { width, height, cam: { x, y, zoom } }
  // scene: { viewer, figures: [{ index, gender, color, x, y, active, finished, hop, frame, flip, dust }], exits: [{ code, node, number, lock }], time }
  // Dönen: tıklanabilir alanlar [{ type: 'figure'|'exit', id, x, y, w, h }]
  draw(ctx, view, scene) {
    const hits = [];
    const z = view.cam.zoom;
    const liveView = view;
    const liveS = (p) => ({ x: (p.x - liveView.cam.x) * z + liveView.width / 2, y: (p.y - liveView.cam.y) * z + liveView.height / 2 });
    let S = liveS;

    const fog = scene.viewer.fog;
    const roads = fog.roads.map((c) => this.#graph.getRoad(c)).filter(Boolean);
    const nodes = fog.nodes.map((id) => this.#graph.getNode(id)).filter(Boolean);
    // Yarım açık yollar (yolcunun önündeki pencere): girilen uçtan ilk N kutu
    const partials = [];
    for (const [code, sides] of Object.entries(fog.partial ?? {})) {
      const road = this.#graph.getRoad(code);
      if (!road || fog.roads.includes(code)) continue;
      for (const [from, n] of Object.entries(sides)) {
        let path;
        try { path = this.#graph.pathFrom(code, from); } catch { path = [...road.middleTiles.map((t) => t.id)].reverse(); }
        // Figür henüz varmadıysa o kutular açılmamış görünür (sis adım adım açılır)
        let shown = n;
        while (shown > 0 && scene.pending?.has(path[shown - 1])) shown--;
        if (shown <= 0) continue;
        partials.push({ road, from, samples: this.#layout.roadSamplesUpTo(code, from, shown), tiles: path.slice(0, Math.min(shown, path.length - 1)) });
      }
    }

    // (FAZ 10, donma düzeltmesi) Harita her karede baştan çiziliyordu (açık haritada kare başı 25–35 ms). Sabit katman
    // (zemin, yollar, evler, yazılar) önbellek tuvaline bir kez çizilir; kamera, sis, yolcunun yeri değişince ya da
    // dalgalar için saniyede 5 kez yenilenir. Her karede yalnız arabalar, kalabalık, işaretler ve figürler çizilir.
    const live = ctx;
    const dpr = live.getTransform?.().a || 1; // ekran ölçeği (MapView devicePixelRatio ile ölçekler)
    const key = `${dpr}|${this.#staticKey(view, scene, fog)}`;
    // Önbellek ekrandan her yönde CACHE_MARGIN büyük çizilir: kamera kayarken (yürüyüşte izleme) yalnız kaydırılır,
    // kenara yaklaşınca yeniden çizilir (FAZ 11 ölçümü: izleme sırasında her kare baştan çizim 40–60 ms'ydi)
    const M = CACHE_MARGIN;
    const shift = this.#cacheCam ? { x: (this.#cacheCam.x - view.cam.x) * z, y: (this.#cacheCam.y - view.cam.y) * z } : null;
    const stale = !shift || Math.abs(shift.x) > M - 8 || Math.abs(shift.y) > M - 8;
    if (key !== this.#cacheKey || !this.#cache || stale) {
      const big = { width: view.width + 2 * M, height: view.height + 2 * M, cam: { ...view.cam } };
      this.#cacheCam = { x: view.cam.x, y: view.cam.y };
      view = big;
      S = (p) => ({ x: (p.x - big.cam.x) * z + big.width / 2, y: (p.y - big.cam.y) * z + big.height / 2 });
      ctx = this.#cacheContext(view, dpr);
      this.#labels = []; // (kullanıcı, 2026-12-06) yazılar evlerin/yolların arkasında kalmasın: hepsi sonra çizilir
      this.#ambient = { smoke: [], river: [], forest: [], village: [], field: [], windows: [], lamps: [] }; // hareketli ayrıntıların yerleri (dünya koordinatı)

    // 1) Açılmış bölgelerin zemini
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // (kullanıcı, 2026-12-06) Yolla birlikte çevresi de biraz açılsın: dışta yarı saydam geniş bant (bulutların arasından
    // görünen arazi), içte tam zemin. Yalnız görünüm; sis kuralı (FogOfWar) aynı.
    const bands = [...roads.map((r) => ({ road: r, pts: this.#layout.roadSamples(r.code).map(S) })),
      ...partials.map((p) => ({ road: p.road, pts: p.samples.map(S) }))];
    // FAZ 11: sis dışı şeritler (ırmak ağzı, kıyı): bir düğümü açılınca görünür (yalnız görünüm)
    const reveals = this.#regions.active ? this.#regions.openReveals(fog) : [];
    for (const rv of reveals) {
      const color = this.#regions.revealColor(rv);
      if (rv.poly) { // alan: yumuşak kenarlı dolu çokgen
        const poly = rv.poly.map(S);
        ctx.beginPath(); poly.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath();
        ctx.strokeStyle = color; ctx.fillStyle = color;
        ctx.globalAlpha = 0.5; ctx.lineWidth = 140 * z; ctx.stroke();
        ctx.globalAlpha = 1; ctx.fill();
        continue;
      }
      const pts = rv.pts.map(S);
      ctx.strokeStyle = color; ctx.globalAlpha = 0.5; ctx.lineWidth = rv.width * 1.5 * z; this.#strokePath(ctx, pts);
      ctx.globalAlpha = 1; ctx.lineWidth = rv.width * z; this.#strokePath(ctx, pts);
    }
    // Yolda yürüyen yolcular için açık yolların dünya noktaları (sokaklar hariç: orada kalabalık var)
    this.#ambient.roads = roads.filter((r) => !r.street && r.kind !== 'bridge').map((r) => ({ code: r.code, pts: this.#layout.roadSamples(r.code) }));
    for (const r of roads.filter((x) => x.street)) { const pts = this.#layout.roadSamples(r.code); for (let i = 4; i < pts.length - 2; i += 10) this.#ambient.lamps.push(pts[i]); }
    ctx.globalAlpha = 0.5;
    for (const b of bands) { ctx.strokeStyle = this.#groundColor(b.road); ctx.lineWidth = Math.max(8, REVEAL_OUTER * z); this.#strokePath(ctx, b.pts); }
    ctx.globalAlpha = 1;
    for (const b of bands) { ctx.strokeStyle = this.#groundColor(b.road); ctx.lineWidth = Math.max(6, REVEAL_INNER * z); this.#strokePath(ctx, b.pts); }
    for (const node of nodes) {
      const p = S(this.#layout.pointOf(node.id));
      ctx.fillStyle = COLORS.ground[node.region] ?? COLORS.ground.D;
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(6, (node.kind === 'start' ? 150 : SETTLEMENT[node.kind]?.ground ?? 70) * z), 0, Math.PI * 2);
      ctx.fill();
    }

    // 1a') FAZ 11 bölgeleri (deniz, dağ, kanyon, orman, ova...): yalnız açılmış zeminin içinde (source-atop)
    this.#ambient.sea = []; this.#ambient.eyes = []; this.#ambient.cells = null;
    if (this.#regions.active) {
      const half = { x: view.width / 2 / z, y: view.height / 2 / z };
      const box = { x0: view.cam.x - half.x, x1: view.cam.x + half.x, y0: view.cam.y - half.y, y1: view.cam.y + half.y };
      const world = [...roads.map((r) => ({ pts: this.#layout.roadSamples(r.code) })), ...partials.map((p) => ({ pts: p.samples })),
        ...reveals.map((rv) => (rv.poly ? { pts: rv.pts, radius: 70, dense: true } : { pts: rv.pts, radius: rv.width * 0.75 })),
        ...nodes.map((n) => ({ pts: [this.#layout.pointOf(n.id)], radius: n.kind === 'start' ? 150 : (SETTLEMENT[n.kind]?.ground ?? 70) }))];
      const cells = this.#regions.revealedCells(world, box);
      const inner = this.#regions.revealedCells(world, box, true);
      ctx.save();
      ctx.globalCompositeOperation = 'source-atop';
      const tall = this.#regions.paint(ctx, S, z, cells, inner, this.#ambient);
      ctx.restore();
      this.#ambient.cells = cells;
      for (const node of nodes.filter((n) => n.kind !== 'start' && n.id !== 'RRRL25#')) { // yerleşimlerin kendi zemini (Ahlatçık karlı kalır) bölge boyasının üstünde kalsın
        const p = S(this.#layout.pointOf(node.id));
        ctx.fillStyle = COLORS.ground[node.region] ?? COLORS.ground.D;
        ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(6, (node.kind === 'start' ? 150 : SETTLEMENT[node.kind]?.ground ?? 70) * z * 0.8), 0, Math.PI * 2); ctx.fill();
      }
      // Uzun süsler (dağ, ağaç, kaya kulesi) kırpılmadan: bulutların arasından yükselirler; yerleşim zemininde olmaz
      const away = (sp) => !nodes.some((n) => { const q = this.#layout.pointOf(n.id); return Math.hypot(q.x - sp.x, q.y - sp.y) < (n.kind === 'start' ? 160 : (SETTLEMENT[n.kind]?.ground ?? 70) + 20); });
      this.#regions.drawTall(ctx, S, z, tall.filter(away));
    }

    // 1b) Göl ve büyük ağaçlı orman (map.json > dekor; yanındaki yerlerden biri açılınca görünür)
    this.#drawDecorAreas(ctx, fog, S, z, null); // dalgalar dinamik katmanda (#drawWaves)

    // 1c) Sisin kenarı: piksel bulutlar (zemin bitişinde)
    const bigView = view;
    const skipPuff = this.#regions.active ? (x, y) => this.#regions.insideReveal(reveals, (x - bigView.width / 2) / z + bigView.cam.x, (y - bigView.height / 2) / z + bigView.cam.y) : null;
    this.#drawClouds(ctx, [...roads.filter((r) => !r.street).map((r) => ({ key: r.code, samples: this.#layout.roadSamples(r.code) })),
      ...partials.filter((p) => !p.road.street).map((p) => ({ key: p.road.code + p.from, samples: p.samples })),
], nodes, S, z, view.width, view.height, skipPuff);

    // 2) Süsler (ağaç, kaya, başak, dere)
    for (const road of roads) this.#drawDecor(ctx, road, S, z);
    // (hata, kullanıcı 2026-12-06) yarım açık yollarda da süs: D yolundaki başak ilerledikçe görünür, D15'te birden değil
    for (const part of partials) if (part.samples.length > 4) this.#drawDecor(ctx, part.road, S, z, part.samples);

    // 2a) Mibo: açılmış sokakların iki yanında sıra evler (yolların ve kutuların altında)
    this.#drawCity(ctx, roads, partials, S, z);

    // 2b) Köy ve kasabalar: evler yolların ve kutuların altında kalır (kutular her zaman görünsün)
    for (const node of nodes) {
      if (SETTLEMENT[node.kind]) this.#drawSettlement(ctx, node, S(this.#layout.pointOf(node.id)), z);
    }

    // 3) Sisli çıkışlar: açılmış düğümden çıkan, henüz açılmamış yolların ucu ve gittiği yerin adı
    for (const node of nodes) {
      for (const code of this.#graph.roadsAt(node.id)) {
        if (fog.roads.includes(code)) continue;
        const stub = this.#layout.roadStub(code, node.id, 0.22).map(S);
        if (fog.partial?.[code]?.[node.id]) stub.length = 0; // pencere zaten açık
        ctx.setLineDash([Math.max(2, 10 * z), Math.max(2, 8 * z)]);
        ctx.strokeStyle = COLORS.stub;
        ctx.lineWidth = Math.max(2, 8 * z);
        this.#strokePath(ctx, stub);
        ctx.setLineDash([]);
        const road = this.#graph.getRoad(code);
        const toward = road.from === node.id ? road.to : road.from;
        if (z > 0.3) {
          const tip = this.#layout.roadStub(code, node.id, 0.3).map(S);
          this.#label(ctx, `→ ${this.#graph.getNode(toward).name}`, tip[tip.length - 1], 11, '#c9b99a');
        }
      }
    }

    // 3b) Pusula/Dürbün: yolcunun durduğu kavşaktan çıkan sisli yolların ilk N kutusu (soluk)
    //     Harita: yolda yürürken önündeki kavşak açıldıysa oradan çıkan yolların ilk kutusu da görünür
    const pos = scene.viewer.position;
    let here = pos.nodeId ? this.#graph.canonicalId(pos.nodeId) : null;
    let previewN = here ? scene.preview : 0;
    if (!here && pos.roadCode && scene.aheadPreview > 0) {
      const road = this.#graph.getRoad(pos.roadCode);
      const ahead = road.from === this.#graph.canonicalId(pos.fromNodeId) ? road.to : road.from;
      if (fog.nodes.includes(ahead)) { here = ahead; previewN = scene.aheadPreview; }
    }
    if (previewN > 0 && here) {
      const size = Math.max(4, Math.round(14 * z));
      ctx.globalAlpha = 0.75;
      for (const code of this.#graph.roadsAt(here)) {
        if (fog.roads.includes(code) || code === pos.roadCode) continue;
        let path;
        try { path = this.#graph.pathFrom(code, here); } catch { continue; } // tek yönlü yolun ters ucu
        for (const id of path.slice(0, Math.min(previewN, path.length - 1))) {
          this.#drawTile(ctx, this.#graph.getTile(id)?.type ?? 'plain', S(this.#layout.pointOf(id)), size);
        }
      }
      ctx.globalAlpha = 1;
    }

    // 3c) Önündeki 2 kutu: yarı saydam (kavşağı geçerse oradan çıkan yolların ilk kutuları da)
    if (scene.ghost > 0) this.#drawGhost(ctx, scene.viewer, fog, scene.ghost, scene.window ?? 0, S, z);

    // 4) Yollar, köprüler, kutular (yüksek yol en son: alttaki yolun üstünden geçer)
    const hi = (r) => (HIGH_ROADS.has(r.code) ? 1 : 0);
    for (const road of [...roads].sort((a, b) => hi(a) - hi(b))) this.#drawRoad(ctx, road, S, z);
    for (const part of [...partials].sort((a, b) => hi(a.road) - hi(b.road))) this.#drawPartialRoad(ctx, part, S, z);
    this.#drawTunnels(ctx, fog, partials, S, z);

    // 5) Düğümler (köy ve kasabalar bloklar halinde evler; Büyük Kasaba'da kale)
    for (const node of nodes) {
      if (!SETTLEMENT[node.kind]) this.#drawNode(ctx, node, S(this.#layout.pointOf(node.id)), z);
    }
    // 5a) Şehrin adı: bir mahallesi açılınca mahallelerin ortasında
    this.#drawCityTitles(ctx, nodes, S, z);
    // 5a') Sıraya alınan bütün yazılar: evlerin, yolların, kalabalığın üstünde
    const queued = this.#labels; this.#labels = null;
    for (const l of queued) { ctx.globalAlpha = l.alpha; this.#label(ctx, l.text, l.p, l.size, l.color); }
    ctx.globalAlpha = 1;
      this.#cacheKey = key;
    }
    ctx = live;
    view = liveView;
    S = liveS;
    this.#drawCloudSea(ctx, view, scene.time ?? 0);
    this.#drawDarkEdges(ctx, view, z);
    {
      const ox = ((this.#cacheCam.x - view.cam.x) * z - M) * dpr, oy = ((this.#cacheCam.y - view.cam.y) * z - M) * dpr;
      ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(this.#cache, Math.round(ox), Math.round(oy)); ctx.restore();
    }
    // Yeni açılan kutular: bulut dağılır gibi (yürüyüşle akıcı açılma)
    for (const d of scene.dissolves ?? []) {
      const p = S(d);
      const k = Math.min(1, d.age);
      const unit = Math.max(2, Math.round(5 * z));
      ctx.globalAlpha = 1 - k;
      for (let i = 0; i < 3; i++) {
        const a = d.seed * 2.1 + i * 2.09;
        const r = (10 + 26 * k) * z;
        ctx.drawImage(this.#puffSprite(unit, (d.seed + i * 7) % 24, CLOUD_TONES[(d.seed + i) % CLOUD_TONES.length]),
          Math.round(p.x + Math.cos(a) * r - 4 * unit), Math.round(p.y + Math.sin(a) * r - 4 * unit - 8 * k * z));
      }
      ctx.globalAlpha = 1;
    }
    this.#labels = null;
    // 4a') Baca dumanı, su parıltısı, ormandan havalanan kuşlar (yalnız ekrandakiler)
    this.#lastFog = fog;
    this.#drawAmbient(ctx, view, S, z, scene.time ?? 0);
    // 4a) Şehirde dönen atlı arabalar ve kalabalık (yalnız çizim; her karede)
    this.#drawCarriages(ctx, fog, S, z, scene.time ?? 0);
    this.#drawRiders(ctx, fog, S, z, scene.time ?? 0);
    this.#drawCrowd(ctx, roads, partials, nodes, S, z, scene.time ?? 0);
    // (FAZ 11.9.2, kullanıcı) Oyun oynanabilecek tanıdıklar: göze batmayan küçük zar
    for (const id of MiniGames.npcNodes(scene.viewer, GameConfig.miniGames.npcs)) {
      if (!nodes.some((n) => n.id === id)) continue;
      const p = S(this.#layout.pointOf(id));
      const d = Math.max(7, Math.round(12 * Math.min(1.4, z + 0.3))), x = Math.round(p.x + 22 * Math.max(0.6, z)), y = Math.round(p.y - 30 * Math.max(0.6, z));
      ctx.fillStyle = 'rgba(0,0,0,0.5)'; ctx.fillRect(x + 2, y + 2, d, d);
      ctx.fillStyle = '#f4ecd8'; ctx.fillRect(x, y, d, d);
      ctx.strokeStyle = '#3b2a1e'; ctx.lineWidth = 1; ctx.strokeRect(x + 0.5, y + 0.5, d - 1, d - 1);
      const q = Math.max(1, Math.round(d / 6));
      ctx.fillStyle = '#3b2a1e'; ctx.fillRect(x + q, y + q, q * 1.4, q * 1.4); ctx.fillRect(x + d - q * 2.4, y + d - q * 2.4, q * 1.4, q * 1.4);
      ctx.fillStyle = '#c8402e'; ctx.fillRect(x + d / 2 - q * 0.7, y + d / 2 - q * 0.7, q * 1.4, q * 1.4);
    }
    // 5b) Taşınan emanetin hedefi: sarı, sallanan "!"; açılmış emanetin sahibi: kırmızı, sabit "!"
    const marks = [];
    const errandTarget = scene.viewer.bundle?.items?.find((i) => i.id === 'emanet' && i.hedef)?.hedef;
    if (errandTarget) marks.push({ id: errandTarget, bob: true, fill: '#f0d070' });
    const opened = scene.viewer.story?.acikEmanet?.hedef;
    if (opened) marks.push({ id: opened, bob: false, round: true, fill: '#c8402e' });
    // Görev hedefi: mavi, sallanan "?"
    for (const q of Object.values(scene.viewer.story?.gorevler ?? {})) {
      if (q.durum === 'aktif' && q.hedef) marks.push({ id: q.hedef, bob: true, fill: '#6fb0e8', glyph: 'yildiz' });
    }
    for (const mark of marks) {
      if (!nodes.some((n) => n.id === mark.id)) continue;
      const p = S(this.#layout.pointOf(mark.id));
      const bob = mark.bob ? Math.sin((scene.time ?? 0) / 300) * 4 : 0;
      const y = p.y - Math.max(30, (SETTLEMENT[this.#graph.getNode(mark.id).kind]?.ground ?? 60) * z) + bob;
      if (mark.round) {
        // Açılmış emanet: sabit kırmızı yuvarlak ünlem
        ctx.fillStyle = '#000'; ctx.beginPath(); ctx.arc(p.x, y - 10, 16, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = mark.fill; ctx.beginPath(); ctx.arc(p.x, y - 10, 13, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff4e0'; ctx.fillRect(p.x - 2, y - 19, 4, 11); ctx.fillRect(p.x - 2, y - 5, 4, 4);
      } else if (mark.glyph === 'yildiz') {
        // Görev hedefi: mavi, sallanan piksel yıldız
        const star = (r, color) => {
          ctx.fillStyle = color;
          ctx.beginPath();
          for (let i = 0; i < 10; i++) {
            const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.45 : r;
            ctx.lineTo(p.x + Math.cos(a) * rr, y - 10 + Math.sin(a) * rr);
          }
          ctx.closePath(); ctx.fill();
        };
        star(17, '#000'); star(14, mark.fill); star(6, '#d8ecfa');
      } else {
        ctx.fillStyle = '#000'; ctx.fillRect(p.x - 11, y - 24, 22, 28);
        ctx.fillStyle = mark.fill; ctx.fillRect(p.x - 9, y - 22, 18, 24);
        ctx.fillStyle = '#3b2a1e'; ctx.fillRect(p.x - 2, y - 19, 4, 12); ctx.fillRect(p.x - 2, y - 4, 4, 4);
      }
    }

    // 6) Yön seçimi: çıkışlara numara
    for (const exit of scene.exits ?? []) {
      const stub = this.#layout.roadStub(exit.code, exit.node, 0.12).map(S);
      const p = stub[stub.length - 1];
      const r = 14;
      ctx.fillStyle = exit.lock ? COLORS.locked : exit.quest ? '#f0d070' : COLORS.open;
      ctx.strokeStyle = '#000';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.rect(p.x - r, p.y - r, r * 2, r * 2);
      ctx.fill();
      ctx.stroke();
      if (exit.quest) { // (FAZ 11.9.2) görev yönü: altın kutu ve üstünde yıldız
        ctx.fillStyle = '#f0d070'; ctx.strokeStyle = '#000'; ctx.lineWidth = 2;
        ctx.font = 'bold 18px "Courier New", monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.strokeText('★', p.x + r, p.y - r); ctx.fillText('★', p.x + r, p.y - r);
      }
      ctx.fillStyle = '#1d1a16';
      ctx.font = 'bold 16px "Courier New", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(exit.number), p.x, p.y + 1);
      hits.push({ type: 'exit', id: exit.code, x: p.x - r, y: p.y - r, w: r * 2, h: r * 2 });
    }

    // 6b) Öbür yolcunun durduğu yer: bakanın sisinde kalıyorsa yalnız o kutu ve küçük bir zemin görünür (map.json: "diğerinin yalnız durduğu kutu görünür").
    //     (Hata düzeltmesi 2026-12-05: sis yürüdükçe açılınca öbür yolcu boşlukta yüzüyordu.)
    for (const f of scene.figures) {
      if (f.index === scene.viewer.index || !f.pointId) continue;
      const tile = this.#graph.getTile(f.pointId);
      const revealed = tile ? fog.roads.includes(tile.roadCode) : fog.nodes.includes(this.#graph.canonicalId(f.pointId));
      if (revealed) continue;
      const at = S(this.#layout.pointOf(f.pointId) ?? f);
      const region = tile ? this.#graph.getRoad(tile.roadCode)?.region : this.#graph.getNode(f.pointId)?.region;
      ctx.fillStyle = COLORS.ground[region] ?? COLORS.ground.D;
      ctx.beginPath(); ctx.arc(at.x, at.y, Math.max(10, 46 * z), 0, Math.PI * 2); ctx.fill();
      if (tile) this.#drawTile(ctx, tile.type ?? 'plain', at, Math.max(4, Math.round(14 * z)));
    }

    this.#snowy = scene.atmos?.hava === 'kar';
    // 7) Figürler (iki yolcunun konumu her zaman görünür)
    const size = Math.round(Math.max(28, Math.min(72, 40 * z)));
    const groups = new Map();
    for (const f of scene.figures) {
      const key = `${Math.round(f.x)}|${Math.round(f.y)}`;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(f);
    }
    for (const group of groups.values()) {
      group.forEach((f, i) => {
        const p = S(f);
        const offset = (i - (group.length - 1) / 2) * size * 0.6;
        const x = Math.round(p.x + offset - size / 2);
        // Dururken nefes alır (göğüs hafifçe kalkar); oyun başında evin önünde derin nefes çeker
        const breath = f.walking ? 0 : (Math.sin((scene.time ?? 0) / (f.atStart ? 520 : 900) + f.index) > 0.55 ? size / 16 * (f.atStart ? 1 : 0.5) : 0);
        const hop = (f.hop ?? 0) * size * 0.18 + breath; // adım atarken hafif zıplama
        const ride = f.horse ? size * 0.62 : 0; // at üstünde yolcu yukarıda oturur
        const y = Math.round(p.y - size * 0.95 - hop - ride);
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.beginPath();
        ctx.ellipse(p.x + offset, p.y, size * (f.horse ? 0.75 : 0.32), size * 0.1, 0, 0, Math.PI * 2);
        ctx.fill();
        // Alageyik / Kurt eşliği (16: uzaktan, soluk; 25: yanında)
        if (f.spirit) this.#drawSpirit(ctx, f, p.x + offset, p.y, size, scene.time ?? 0);
        if (f.pet) this.#drawPet(ctx, f, p.x + offset, p.y, size, scene.time ?? 0);
        ctx.globalAlpha = f.finished ? 0.6 : 1;
        // Yol arkadaşları: yolcunun arkasında (ekranda üstünde) kalanlar yolcudan önce çizilir
        const drawMates = (behindPass) => {
          // (FAZ 11.9.2, kullanıcı) Yol arkadaşları yolcu gibi dört yöne döner; yolcunun arkasından yürür, içinden geçmez.
          // bora_miray: ikisi kol kola önde (yürüme yönünde), yolcu birkaç adım arkada
          const people = f.companion === 'bora_miray' ? ['bora', 'miray'] : [f.companion];
          const couple = f.companion === 'bora_miray';
          const dir = f.dir ?? 'on';
          const face = f.flip ? -1 : 1;
          people.forEach((who, k) => {

            const bs = Math.round(size * 0.9);
            let dx, dy;
            if (f.horse) { // (FAZ 11.9.2) at üstündeyken atın gövdesinin arkasında kaybolmasın: atın önünde, yanında yürür
              const hf = f.flip ? -1 : 1;
              dx = (couple ? 1 : -1) * hf * size * (1.45 + 0.55 * k); dy = size * 0.12;
            } else if (dir === 'yan') { dx = (couple ? 1 : -1) * face * size * (0.8 + 0.55 * k); dy = -size * 0.08; }
            else if (dir === 'arka') { dx = size * (0.45 - 0.9 * k); dy = (couple ? -1 : 1) * size * 0.35; }
            else { dx = size * (0.45 - 0.9 * k); dy = (couple ? 1 : -1) * size * 0.35; }
            const bx = Math.round(p.x + offset + dx - bs / 2), by = Math.round(p.y + dy - bs * 0.95 - hop * 0.6);
            if ((dy < 0) === behindPass) this.#drawCompanion(ctx, who, bx, by, bs, f.horse ? 'yan' : dir, f.flip, f.frame ?? 0, scene.time ?? 0);
          });
        };
        if (COMPANIONS[f.companion] || f.companion === 'bora_miray') drawMates(true);
        if (f.horse) this.#drawHorse(ctx, f, p.x + offset, p.y - hop * 0.5, size);
        // FAZ 11: katmanlı yolcu, dört yön; at üstünde yana bakar ve bacaklar sabit
        const img = characterCanvas(f.look ?? CharacterLook.defaults(f.gender, f.color), f.gender, f.horse ? 'yan' : (f.dir ?? 'on'), f.horse ? 0 : (f.frame ?? 0), 4);
        if (f.flip) {
          ctx.save();
          ctx.translate(x + size, y);
          ctx.scale(-1, 1);
          ctx.drawImage(img, 0, 0, size, size);
          ctx.restore();
        } else {
          ctx.drawImage(img, x, y, size, size);
        }
        this.#drawStatus(ctx, f, p.x + offset, y, size, scene.time ?? 0);
        if (f.atStart && breath) { // derin nefes: ağzının önünde küçük buhar
          const u = size / 16;
          ctx.fillStyle = 'rgba(255,255,255,0.75)';
          ctx.fillRect(p.x + offset + (f.flip ? -6 : 4) * u, y + 4.5 * u, 2 * u, 1.5 * u); ctx.fillRect(p.x + offset + (f.flip ? -8 : 6) * u, y + 3.5 * u, 1.5 * u, 1.2 * u);
        }
        if (COMPANIONS[f.companion] || f.companion === 'bora_miray') {
          drawMates(false);
        } else if (f.companion) {
          // Görevde yanında yürüyen (ör. kayıp çocuk): figürün yanında küçük, elinden tutar gibi
          const u = size / 16;
          const cx = Math.round(p.x + offset + size * 0.42), cy = Math.round(p.y - hop * 0.6);
          ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(cx - 3 * u, cy - u, 6 * u, 1.5 * u);
          ctx.fillStyle = '#4a3a2a'; ctx.fillRect(cx - 2 * u, cy - 3 * u, 1.5 * u, 3 * u); ctx.fillRect(cx + 0.5 * u, cy - 3 * u, 1.5 * u, 3 * u);
          ctx.fillStyle = '#7a9a5a'; ctx.fillRect(cx - 2.5 * u, cy - 7.5 * u, 5 * u, 4.5 * u);
          ctx.fillStyle = '#e8c39e'; ctx.fillRect(cx - 2 * u, cy - 10.5 * u, 4 * u, 3 * u);
          ctx.fillStyle = '#5a3a22'; ctx.fillRect(cx - 2 * u, cy - 11 * u, 4 * u, 1.2 * u);
          ctx.fillStyle = '#e8c39e'; ctx.fillRect(cx - 4 * u, cy - 6.5 * u, 1.5 * u, 1.5 * u); // uzanan el
        }
        if (f.dust > 0) {
          // ayak tozu
          ctx.fillStyle = `rgba(216, 192, 138, ${0.5 * f.dust})`;
          const d = size * 0.08;
          ctx.fillRect(p.x + offset - size * 0.3, p.y - d, d, d);
          ctx.fillRect(p.x + offset + size * 0.22, p.y - d * 1.5, d, d);
        }
        ctx.globalAlpha = 1;
        if (f.active) this.#marker(ctx, p.x + offset, y - 6 - Math.abs(Math.sin(scene.time / 260)) * 6, f.color);
        hits.push({ type: 'figure', id: f.index, x, y, w: size, h: size });
        // Uçan yazılar
        const mine = (scene.floats ?? []).filter((fl) => fl.index === f.index && fl.age >= 0);
        mine.forEach((fl, k) => {
          const rise = fl.age * size * 1.2;
          ctx.globalAlpha = Math.max(0, 1 - fl.age * fl.age);
          this.#label(ctx, fl.text, { x: p.x + offset, y: y - 26 - rise - k * 2 - f.index * 14 }, 15, fl.color);
          ctx.globalAlpha = 1;
        });
      });
    }
    // 8) Hava ve vakit (FAZ 11; yalnız görsel): vakit rengi, akşam/gece ışıkları, yağmur ya da kar
    this.#atmosNow = scene.atmos ?? null;
    if (scene.atmos) this.#drawAtmosphere(ctx, view, S, z, scene.atmos, scene.time ?? 0);
    return hits;
  }

  // Dünyanın tamamı sis: koyu zemin ve seyrek noktalar
  // FAZ 11 (kullanıcı): bilinmeyen dünya siyah değil, bulut denizi: yoğun, kabarık, gri tonlu piksel bulut kümeleri.
  // Bir kez dokuya çizilir (dikişsiz); iki katman haritaya sabit basılır (kullanıcı: kaymasın). Kare başı 2 boyama.
  #cloudTiles = null;
  #drawCloudSea(ctx, view, time) {
    if (!this.#cloudTiles) {
      this.#cloudTiles = [
        { tile: this.#makeCloudTile(1024, 11, 34), par: 1, scale: 1, drift: 0 },   // yoğun zemin katmanı (haritaya sabit)
        { tile: this.#makeCloudTile(896, 29, 12), par: 1, scale: 1.3, drift: 0 }   // üstte kabarık kümeler (sabit)
      ];
      for (const L of this.#cloudTiles) L.pattern = ctx.createPattern(L.tile, 'repeat');
    }
    const z = view.cam.zoom;
    for (const L of this.#cloudTiles) {
      const s = Math.max(0.22, z * L.scale);
      const ox = view.width / 2 - view.cam.x * z * L.par + time * L.drift;
      const oy = view.height / 2 - view.cam.y * z * L.par + time * L.drift * 0.35;
      L.pattern.setTransform(new DOMMatrix().translate(ox, oy).scale(s));
      ctx.fillStyle = L.pattern;
      ctx.fillRect(0, 0, view.width, view.height);
    }
  }

  // (kullanıcı, 2026-12-06) Hiç açılmayacak köşe ve kenar sisleri: yollardan uzaklaştıkça koyulaşır, en uçta kapkaranlık.
  // Bir kez: dünya ızgarasında (60 birim) her hücrenin en yakın yola uzaklığı (çok kaynaklı BFS); küçük saydamlık resmi.
  // Her karede: o resim yumuşatılarak tek drawImage ile bulut denizinin üstüne basılır.
  #dark = null;
  #buildDarkMask() {
    const cell = 60, pad = 2400;
    const pts = [];
    for (const r of this.#graph.allRoads()) { const s = this.#layout.roadSamples(r.code); for (let i = 0; i < s.length; i += 2) pts.push(s[i]); }
    for (const id of this.#graph.allNodeIds()) { const p = this.#layout.pointOf(id); if (p) pts.push(p); }
    const minX = Math.min(...pts.map((p) => p.x)) - pad, minY = Math.min(...pts.map((p) => p.y)) - pad;
    const maxX = Math.max(...pts.map((p) => p.x)) + pad, maxY = Math.max(...pts.map((p) => p.y)) + pad;
    const cols = Math.ceil((maxX - minX) / cell), rows = Math.ceil((maxY - minY) / cell);
    const dist = new Float32Array(cols * rows).fill(Infinity);
    const queue = [];
    for (const p of pts) {
      const c = Math.floor((p.x - minX) / cell), r = Math.floor((p.y - minY) / cell), i = r * cols + c;
      if (dist[i] !== 0) { dist[i] = 0; queue.push(i); }
    }
    for (let h = 0; h < queue.length; h++) {
      const i = queue[h], c = i % cols, r = (i / cols) | 0, d = dist[i] + 1;
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nc = c + dc, nr = r + dr;
        if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
        const j = nr * cols + nc;
        if (dist[j] > d) { dist[j] = d; queue.push(j); }
      }
    }
    const canvas = (typeof OffscreenCanvas !== 'undefined') ? new OffscreenCanvas(cols, rows) : Object.assign(document.createElement('canvas'), { width: cols, height: rows });
    const g = canvas.getContext('2d');
    const img = g.createImageData(cols, rows);
    for (let i = 0; i < dist.length; i++) {
      const world = dist[i] * cell;
      const t = Math.max(0, Math.min(1, (world - 420) / 1100));
      img.data[i * 4] = 10; img.data[i * 4 + 1] = 10; img.data[i * 4 + 2] = 16;
      img.data[i * 4 + 3] = Math.round(255 * Math.min(0.97, t ** 1.2 * 1.05));
    }
    g.putImageData(img, 0, 0);
    this.#dark = { canvas, minX, minY, cell, cols, rows };
  }

  #drawDarkEdges(ctx, view, z) {
    if (!this.#dark) this.#buildDarkMask();
    const d = this.#dark;
    const x = (d.minX - view.cam.x) * z + view.width / 2, y = (d.minY - view.cam.y) * z + view.height / 2;
    ctx.save();
    ctx.imageSmoothingEnabled = true; // yumuşak geçiş
    ctx.drawImage(d.canvas, x, y, d.cols * d.cell * z, d.rows * d.cell * z);
    ctx.restore();
    // Izgaranın dışı (çok uzak): tam karanlık
    ctx.fillStyle = 'rgb(10,10,16)';
    const w = d.cols * d.cell * z, h = d.rows * d.cell * z;
    if (y > 0) ctx.fillRect(0, 0, view.width, y);
    if (y + h < view.height) ctx.fillRect(0, y + h, view.width, view.height - y - h);
    if (x > 0) ctx.fillRect(0, 0, x, view.height);
    if (x + w < view.width) ctx.fillRect(x + w, 0, view.width - x - w, view.height);
  }

  // Dikişsiz bulut dokusu: zemin + bulut kümeleri (her küme farklı boyda yığılmış topaklar; altı gölgeli, üstü açık).
  // banks: kümelerin sayısı. Tek tip damlalar puantiye gibi tekrar ediyordu; kümeler düzensiz ve farklı yoğunlukta.
  #makeCloudTile(size, salt, banks) {
    const c = (typeof OffscreenCanvas !== 'undefined') ? new OffscreenCanvas(size, size) : Object.assign(document.createElement('canvas'), { width: size, height: size });
    const g = c.getContext('2d');
    const px = 4;
    if (salt === 11) { g.fillStyle = '#a9aeb5'; g.fillRect(0, 0, size, size); }
    const blob = (cx, cy, r, color) => {
      g.fillStyle = color;
      for (let y = -r; y <= r; y += px) {
        const w = Math.round(Math.sqrt(Math.max(0, r * r - y * y)) * (y > 0 ? 1.25 : 1.5) / px) * px;
        for (const dx of [-size, 0, size]) for (const dy of [-size, 0, size]) g.fillRect(Math.round((cx - w + dx) / px) * px, Math.round((cy + y + dy) / px) * px, w * 2, px);
      }
    };
    let k = 0;
    for (let i = 0; i < banks; i++) {
      const bx = noise(i, salt) * size, by = noise(i, salt + 3) * size;
      const big = 0.7 + noise(i, salt + 5) * 1.4;                  // kümenin boyu
      const parts = 4 + Math.floor(noise(i, salt + 6) * 9);
      const tone = CLOUD_TONES[Math.floor(noise(i, salt + 9) * CLOUD_TONES.length)];
      const puffs = [];
      for (let j = 0; j < parts; j++, k++) {
        const ang = noise(k, salt + 11) * Math.PI * 2, dist = noise(k, salt + 12) * 70 * big;
        puffs.push({ x: bx + Math.cos(ang) * dist * 1.6, y: by + Math.sin(ang) * dist * 0.6, r: (14 + noise(k, salt + 13) * 34) * big });
      }
      for (const p of puffs) blob(p.x, p.y + p.r * 0.4, p.r, '#8e939a');          // alt gölge
      for (const p of puffs) blob(p.x, p.y, p.r, tone);                            // gövde
      for (const p of puffs) blob(p.x - p.r * 0.3, p.y - p.r * 0.4, p.r * 0.5, '#e9eaec'); // üst ışık
    }
    // Aralara seyrek, küçük tek bulutlar
    for (let i = 0; i < banks * 2; i++) {
      const r = 6 + noise(i, salt + 21) * 10;
      const x = noise(i, salt + 22) * size, y = noise(i, salt + 23) * size;
      blob(x, y + r * 0.4, r, '#9a9fa6'); blob(x, y, r, CLOUD_TONES[i % CLOUD_TONES.length]);
    }
    return c;
  }

  // Yarı saydam önizleme: yolcunun önündeki N kutu; yol biterse varılan yer ve oradan çıkan yolların ilk kutuları
  #drawGhost(ctx, viewer, fog, n, window, S, z) {
    const pos = viewer.position;
    const size = Math.max(4, Math.round(14 * z));
    const tiles = [];
    const nodes = [];
    const spread = (nodeId, left, cameBy) => {
      if (left <= 0) return;
      for (const code of this.#graph.roadsAt(nodeId)) {
        if (code === cameBy || fog.roads.includes(code)) continue;
        let path;
        try { path = this.#graph.pathFrom(code, nodeId); } catch { continue; }
        tiles.push(...path.slice(0, Math.min(left, path.length - 1)));
      }
    };
    if (pos.nodeId) {
      spread(this.#graph.canonicalId(pos.nodeId), n, null);
    } else if (pos.roadCode) {
      let path;
      try { path = this.#graph.pathFrom(pos.roadCode, pos.fromNodeId); } catch { return; }
      const start = pos.step + window; // net açık kutulardan sonra
      const ahead = path.slice(start, start + n);
      for (const id of ahead) {
        if (this.#graph.getTile(id)) tiles.push(id);
        else nodes.push(this.#graph.canonicalId(id));
      }
      const end = path[path.length - 1];
      const used = Math.max(0, path.length - start); // sona kadar kaç adım
      if (used < n) spread(this.#graph.canonicalId(end), n - used, pos.roadCode);
    }
    const hidden = tiles.filter((id) => !fog.roads.includes(this.#graph.getTile(id)?.roadCode));
    if (!hidden.length && !nodes.length) return;
    ctx.save();
    ctx.globalAlpha = 0.45;
    for (const id of hidden) this.#drawTile(ctx, this.#graph.getTile(id)?.type ?? 'plain', S(this.#layout.pointOf(id)), size);
    for (const id of nodes) {
      if (fog.nodes.includes(id)) continue;
      const node = this.#graph.getNode(id);
      if (node) this.#drawNode(ctx, node, S(this.#layout.pointOf(id)), z);
    }
    ctx.restore();
  }

  #groundColor(road) {
    if (road.kind === 'mountain') return COLORS.ground.mountain;
    if (road.kind === 'bridge') return COLORS.ground.bridge;
    if (road.street) return '#5e5446'; // Mibo sokağı: taş döşeme
    return COLORS.ground[road.region] ?? COLORS.ground.D;
  }

  #strokePath(ctx, points) {
    if (points.length < 2) return;
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
    ctx.stroke();
  }

  #drawRoad(ctx, road, S, z) {
    const path = this.#layout.roadSamples(road.code).map(S);
    if (road.kind === 'bridge') {
      // Baştan sona köprü: tahta şerit
      ctx.strokeStyle = COLORS.plankDark;
      ctx.lineWidth = Math.max(5, 26 * z);
      this.#strokePath(ctx, path);
      ctx.strokeStyle = COLORS.plank;
      ctx.lineWidth = Math.max(3, 20 * z);
      ctx.setLineDash([Math.max(2, 8 * z), Math.max(1, 3 * z)]);
      this.#strokePath(ctx, path);
      ctx.setLineDash([]);
      return;
    }
    this.#roadSurface(ctx, road, path, z);

    // Yol ortasındaki köprüler
    for (const bridge of this.#layout.roadBridges(road.code)) {
      const a = this.#layout.pointOf(road.middleTiles[bridge.afterTile - 1]?.id ?? road.from);
      const b = this.#layout.pointOf(road.middleTiles[bridge.afterTile]?.id ?? road.to);
      const p = S(bridge);
      const angle = Math.atan2(b.y - a.y, b.x - a.x);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(angle);
      const w = Math.max(10, 30 * z);
      const h = Math.max(8, 34 * z);
      // Suya düşen gölge, tahtalar tek tek, iki yanda korkuluk direkleri
      ctx.fillStyle = 'rgba(10, 30, 50, 0.35)';
      ctx.fillRect(-w / 2 + 3 * z, -h / 2 + 6 * z, w, h);
      ctx.fillStyle = COLORS.plankDark;
      ctx.fillRect(-w / 2 - 2, -h / 2 - 2, w + 4, h + 4);
      const planks = Math.max(3, Math.round(w / Math.max(3, 5 * z)));
      for (let i = 0; i < planks; i++) {
        ctx.fillStyle = i % 2 ? COLORS.plank : '#9a6a38';
        ctx.fillRect(-w / 2 + (w * i) / planks, -h / 2, w / planks - Math.max(1, z), h);
      }
      ctx.fillStyle = '#4a2e14';
      for (const yy of [-h / 2 - 3 * z, h / 2 + 1 * z]) {
        ctx.fillRect(-w / 2 - 2, yy, w + 4, Math.max(1, 2 * z));
        for (let i = 0; i <= 3; i++) ctx.fillRect(-w / 2 - 2 + ((w + 2) * i) / 3, yy - 2 * z, Math.max(1, 2 * z), Math.max(2, 4 * z));
      }
      ctx.restore();
    }

    // Kutular
    const size = Math.max(4, Math.round(14 * z));
    for (const tile of road.middleTiles) {
      const p = S(this.#layout.pointOf(tile.id));
      this.#drawTile(ctx, tile.type, p, size);
    }
  }

  // FAZ 11: yolun malzemesi bölgesine göre (kullanıcı): ovada tekerlek izli toprak, ormanda kenarı çimenli koyu patika,
  // nehir boyunda yer yer su birikintisi, dağda düzensiz taşlı yol ve kenarında kaya, şehirde taş döşeme + kaldırım.
  #roadMaterial(road) {
    if (road.street) return 'tas';
    if (road.kind === 'mountain' || road.region === 'R') return 'dag';
    return { S: 'orman', L: 'nehir', D: 'ova' }[road.region] ?? 'ova';
  }

  #roadSurface(ctx, road, path, z) {
    const m = this.#roadMaterial(road);
    const pal = {
      ova: ['#6e5534', '#b8945e'], orman: ['#3e3020', '#93704a'], nehir: ['#5e4a30', '#b39566'],
      dag: ['#4e4a44', '#948e82'], tas: ['#5a5248', '#cbc2ac']
    }[m];
    const salt = road.code.length * 7 + road.code.charCodeAt(0) + road.code.charCodeAt(road.code.length - 1) * 3;
    const high = HIGH_ROADS.has(road.code), canyon = CANYON_ROADS.has(road.code);
    if (high) this.#ledge(ctx, path, z, salt);
    if (canyon) this.#cliffs(ctx, path, z, salt);
    // (kullanıcı, 2026-12-06) yollar daha az yapay: genişlik yol boyunca dalgalanır, kenarlar düzensiz
    if (z < 0.2 || path.length < 3) {
      ctx.strokeStyle = pal[0]; ctx.lineWidth = Math.max(4, 24 * z); this.#strokePath(ctx, path);
      ctx.strokeStyle = pal[1]; ctx.lineWidth = Math.max(2, (m === 'dag' ? 15 : 16) * z); this.#strokePath(ctx, path);
      return;
    }
    this.#strokeVar(ctx, path, pal[0], 24 * z, salt, 0.2);
    this.#strokeVar(ctx, path, pal[1], (m === 'dag' ? 15 : 16) * z, salt, 0.24);
    if (z < 0.35) return;
    const norm = (i) => {
      const a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)];
      const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
      return { nx: -dy / l, ny: dx / l };
    };
    const u = Math.max(1, 2 * z);
    if (m === 'ova' || m === 'nehir') {
      // Tekerlek izleri: iki ince koyu çizgi
      ctx.strokeStyle = 'rgba(90, 66, 38, 0.45)'; ctx.lineWidth = Math.max(1, 1.5 * z);
      for (const d of [-4.5, 4.5]) this.#strokePath(ctx, path.map((p, i) => { const n = norm(i); return { x: p.x + n.nx * d * z, y: p.y + n.ny * d * z }; }));
      if (m === 'nehir') for (let i = 4; i < path.length - 4; i += 9) {
        if (noise(i, salt) < 0.55) continue;
        const n = norm(i), side = noise(i, salt + 1) > 0.5 ? 1 : -1;
        ctx.fillStyle = 'rgba(90, 120, 140, 0.55)'; ctx.fillRect(path[i].x + n.nx * side * 3 * z - 3 * u, path[i].y + n.ny * side * 3 * z - u, 6 * u, 2 * u);
        ctx.fillStyle = 'rgba(200, 225, 235, 0.6)'; ctx.fillRect(path[i].x + n.nx * side * 3 * z - 2 * u, path[i].y + n.ny * side * 3 * z - u, 2 * u, u);
      }
    } else if (m === 'orman') {
      // Kenarlarda çimen tutamları, ortada birkaç taş
      for (let i = 2; i < path.length - 2; i += 2) {
        const n = norm(i);
        for (const side of [-1, 1]) {
          if (noise(i, salt + side) < 0.45) continue;
          const x = path[i].x + n.nx * side * 8 * z, y = path[i].y + n.ny * side * 8 * z;
          ctx.fillStyle = noise(i, salt + 5) > 0.5 ? '#4a7a32' : '#5f8f3a';
          ctx.fillRect(x - u, y - 2 * u, u, 2 * u); ctx.fillRect(x + u * 0.5, y - 3 * u, u, 3 * u); ctx.fillRect(x + 2 * u, y - 1.5 * u, u, 1.5 * u);
        }
        if (noise(i, salt + 9) > 0.86) { ctx.fillStyle = '#6a5a44'; ctx.fillRect(path[i].x - u, path[i].y - u * 0.5, 2 * u, u); }
      }
    } else if (m === 'dag') {
      // Taşlı, düzensiz: yolun içinde çakıllar, kenarında kaya parçaları (üstü açık, yanı koyu)
      for (let i = 1; i < path.length - 1; i += 2) {
        const n = norm(i);
        const off = (noise(i, salt) - 0.5) * 10 * z;
        ctx.fillStyle = noise(i, salt + 2) > 0.5 ? '#7a756b' : '#aaa498';
        ctx.fillRect(path[i].x + n.nx * off - u, path[i].y + n.ny * off - u * 0.5, 2 * u, u);
        if (noise(i, salt + 4) > 0.7) {
          const side = noise(i, salt + 6) > 0.5 ? 1 : -1;
          const x = path[i].x + n.nx * side * 12 * z, y = path[i].y + n.ny * side * 12 * z;
          ctx.fillStyle = '#4a463e'; ctx.fillRect(x - 2.5 * u, y - u, 5 * u, 3 * u);
          ctx.fillStyle = '#9a9488'; ctx.fillRect(x - 2.5 * u, y - 2 * u, 5 * u, 1.5 * u);
        }
      }
    } else if (m === 'tas') {
      // Taş döşeme: enine derzler, iki yanda açık kaldırım
      ctx.strokeStyle = '#e6dec8'; ctx.lineWidth = Math.max(1, 2 * z);
      for (const d of [-7, 7]) this.#strokePath(ctx, path.map((p, i) => { const n = norm(i); return { x: p.x + n.nx * d * z, y: p.y + n.ny * d * z }; }));
      ctx.strokeStyle = 'rgba(110, 100, 84, 0.55)'; ctx.lineWidth = Math.max(1, z);
      for (let i = 1; i < path.length - 1; i++) {
        const n = norm(i), o = i % 2 ? 2 * z : -2 * z;
        ctx.beginPath();
        ctx.moveTo(path[i].x + n.nx * (-5 * z) + o * n.ny, path[i].y + n.ny * (-5 * z) - o * n.nx);
        ctx.lineTo(path[i].x + n.nx * (5 * z) + o * n.ny, path[i].y + n.ny * (5 * z) - o * n.nx);
        ctx.stroke();
      }
    }
  }

  // Tünel: alttaki yolun, yüksek yolun altına girdiği yerde iki karanlık ağız; alttaki yolun yakın kutuları yeniden çizilir
  #tunnelAt = new Map();
  #drawTunnels(ctx, fog, partials, S, z) {
    for (const t of TUNNELS) {
      const overOpen = fog.roads.includes(t.over) || partials.some((p) => p.road.code === t.over);
      const underOpen = fog.roads.includes(t.under) || partials.some((p) => p.road.code === t.under);
      if (!overOpen || !underOpen) continue;
      if (!this.#tunnelAt.has(t.under)) {
        const A = this.#layout.roadSamples(t.under), B = this.#layout.roadSamples(t.over);
        let best = Infinity, at = 0;
        A.forEach((p, i) => { for (const q of B) { const d = Math.hypot(p.x - q.x, p.y - q.y); if (d < best) { best = d; at = i; } } });
        this.#tunnelAt.set(t.under, best < 60 ? at : -1);
      }
      const i = this.#tunnelAt.get(t.under);
      if (i < 0) continue;
      const A = this.#layout.roadSamples(t.under);
      for (const dir of [-1, 1]) {
        let j = i; while (j > 0 && j < A.length - 1 && Math.hypot(A[j].x - A[i].x, A[j].y - A[i].y) < 52) j += dir;
        const p = S(A[j]), q = S(A[Math.max(0, Math.min(A.length - 1, j + dir))]);
        const ang = Math.atan2(q.y - p.y, q.x - p.x);
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(ang + Math.PI / 2);
        const w = Math.max(8, 34 * z), h = Math.max(4, 14 * z);
        ctx.fillStyle = '#3a352f'; ctx.fillRect(-w / 2 - 4 * z, -h * 1.1, w + 8 * z, h * 1.5); // taş kemer
        ctx.fillStyle = '#7a7266'; ctx.fillRect(-w / 2 - 4 * z, -h * 1.1, w + 8 * z, Math.max(1, 3 * z));
        ctx.fillStyle = '#0a0806'; ctx.beginPath(); ctx.ellipse(0, h * 0.35, w * 0.36, h * 0.95, 0, Math.PI, 0); ctx.fill();
        ctx.restore();
      }
      const road = this.#graph.getRoad(t.under);
      const size = Math.max(4, Math.round(14 * z));
      ctx.globalAlpha = 0.85;
      for (const tile of road?.middleTiles ?? []) {
        const tp = this.#layout.pointOf(tile.id);
        if (Math.hypot(tp.x - A[i].x, tp.y - A[i].y) < 45) this.#drawTile(ctx, tile.type, S(tp), size);
      }
      ctx.globalAlpha = 1;
    }
  }

  // Genişliği yol boyunca yumuşakça değişen çizgi (yuvarlak uçlu parçalar; birleşim yerleri görünmez)
  #strokeVar(ctx, path, color, base, salt, amp) {
    ctx.strokeStyle = color; ctx.lineCap = 'round';
    const step = 3;
    for (let i = 0; i < path.length - 1; i += step) {
      const t = i * 0.21 + salt;
      ctx.lineWidth = Math.max(2, base * (1 + amp * (0.6 * Math.sin(t) + 0.4 * Math.sin(t * 2.7 + 1.3))));
      ctx.beginPath(); ctx.moveTo(path[i].x, path[i].y);
      for (let j = i + 1; j <= Math.min(path.length - 1, i + step); j++) ctx.lineTo(path[j].x, path[j].y);
      ctx.stroke();
    }
  }

  // Dağın yüksek yerinden geçen yol (Aşıt – Yüksek Geçit, RRSR): altında kaya duvarı ve derin gölge, kenarında taş korkuluk
  #ledge(ctx, path, z, salt) {
    const off = (d) => path.map((p) => ({ x: p.x, y: p.y + d * z }));
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = Math.max(6, 46 * z); this.#strokePath(ctx, off(26));
    ctx.strokeStyle = '#2e2a26'; ctx.lineWidth = Math.max(6, 44 * z); this.#strokePath(ctx, off(14));
    ctx.strokeStyle = '#4e4840'; ctx.lineWidth = Math.max(5, 40 * z); this.#strokePath(ctx, off(6));
    ctx.strokeStyle = '#6a6256'; ctx.lineWidth = Math.max(5, 38 * z); this.#strokePath(ctx, path);
    if (z < 0.35) return;
    const u = Math.max(1, 2 * z);
    for (let i = 1; i < path.length - 1; i += 2) { // duvar taşları
      const p = path[i];
      ctx.fillStyle = noise(i, salt) > 0.5 ? '#3a352f' : '#58514a';
      ctx.fillRect(p.x - 2 * u, p.y + 10 * z + (i % 4) * u, 4 * u, u);
    }
  }

  // Kanyon yolu (Kartal Kayası – Kapkaç Ayrımı, RRSU): bir yanı dibi görünmeyen uçurum, öbür yanı kızıl kaya duvarı
  #cliffs(ctx, path, z, salt) {
    const norm = (i) => {
      const a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)];
      const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1;
      return { nx: -dy / l, ny: dx / l };
    };
    const side = (d) => path.map((p, i) => { const n = norm(i); return { x: p.x + n.nx * d * z, y: p.y + n.ny * d * z }; });
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    // uçurum: koyulaşan katmanlar
    for (const [d, w, c] of [[40, 34, '#140a06'], [30, 18, '#2a140a'], [22, 8, '#5a2e18']]) { ctx.strokeStyle = c; ctx.lineWidth = Math.max(3, w * z); this.#strokePath(ctx, side(d)); }
    // kaya duvarı: gölgeli yüz ve aydınlık üst
    ctx.strokeStyle = '#5a2c18'; ctx.lineWidth = Math.max(4, 22 * z); this.#strokePath(ctx, side(-26));
    ctx.strokeStyle = '#a8603a'; ctx.lineWidth = Math.max(2, 8 * z); this.#strokePath(ctx, side(-34));
    if (z < 0.35) return;
    const u = Math.max(1, 2 * z);
    const edge = side(17), wall = side(-22);
    for (let i = 1; i < path.length - 1; i++) {
      if (noise(i, salt) > 0.55) { ctx.fillStyle = '#7a4024'; ctx.fillRect(edge[i].x - u, edge[i].y - u * 0.5, 2 * u, u); } // kırık kenar
      if (noise(i, salt + 3) > 0.8) { ctx.fillStyle = '#3e1a0c'; ctx.fillRect(wall[i].x - u, wall[i].y - 2 * u, u, 4 * u); } // duvarda yarık
    }
  }

  // Yarım açık yol: yalnız açık kısmın çizgisi ve kutuları (yol ortası köprüler tam açılınca)
  #drawPartialRoad(ctx, part, S, z) {
    const path = part.samples.map(S);
    if (part.road.kind === 'bridge') {
      ctx.strokeStyle = COLORS.plankDark; ctx.lineWidth = Math.max(5, 26 * z); this.#strokePath(ctx, path);
      ctx.strokeStyle = COLORS.plank; ctx.lineWidth = Math.max(3, 20 * z); this.#strokePath(ctx, path);
    } else {
      this.#roadSurface(ctx, part.road, path, z);
    }
    const size = Math.max(4, Math.round(14 * z));
    for (const id of part.tiles) this.#drawTile(ctx, this.#graph.getTile(id)?.type ?? 'plain', S(this.#layout.pointOf(id)), size);
  }

  #drawTile(ctx, type, p, size) {
    const x = Math.round(p.x - size / 2);
    const y = Math.round(p.y - size / 2);
    if (size >= 8) {
      ctx.fillStyle = COLORS.tileEdge;
      ctx.fillRect(x - 2, y - 2, size + 4, size + 4);
    }
    if (type === 'yonelim') {
      // Alageyik / Kurt: çapraz ikiye bölünmüş kutu
      ctx.fillStyle = COLORS.stag;
      ctx.beginPath();
      ctx.moveTo(x, y); ctx.lineTo(x + size, y); ctx.lineTo(x, y + size); ctx.closePath();
      ctx.fill();
      ctx.fillStyle = COLORS.wolf;
      ctx.beginPath();
      ctx.moveTo(x + size, y); ctx.lineTo(x + size, y + size); ctx.lineTo(x, y + size); ctx.closePath();
      ctx.fill();
      return;
    }
    ctx.fillStyle = COLORS.tile[type] ?? COLORS.tile.plain;
    ctx.fillRect(x, y, size, size);
    if (size < 12) return;
    ctx.fillStyle = '#2a2118';
    ctx.font = `bold ${Math.round(size * 0.8)}px "Courier New", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (type === 'sans') ctx.fillText('?', p.x, p.y + 1);
    if (type === 'tuccar') {
      ctx.fillStyle = '#e8c95a';
      ctx.beginPath();
      ctx.arc(p.x, p.y, size * 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#2a2118';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }

  // Bölgeye göre süs: D başak, L dere, S ağaç, R kaya, dağ yolu kaya
  // FAZ 11 (kullanıcı: 2.2D derinlik): ağaçlarda gölge + gövde + üç katman yaprak; çalı, mantar, çiçek; dağda üstü açık,
  // yanı koyu kaya basamakları; nehirde kumsal kıyı, geniş su ve sazlık; ovada başak tarlası. Hareketli şeyler için
  // yerler (dere, ağaç) #ambient'e yazılır (duman, parıltı, kuş sürüsü dinamik katmanda çizilir).
  #drawDecor(ctx, road, S, z, partSamples = null) {
    if (z < 0.3 || road.kind === 'bridge' || road.street) return; // şehir sokağında süs yerine evler (#drawCity)
    const samples = partSamples ?? this.#layout.roadSamples(road.code);
    const kind = road.kind === 'mountain' ? 'rock' : ({ D: 'wheat', L: 'water', S: 'tree', R: 'rock' })[road.region];
    const salt = road.code.length * 13 + road.code.charCodeAt(0);
    const at = (i, dist) => {
      const q = samples[Math.min(i + 1, samples.length - 1)], o = samples[Math.max(i - 1, 0)];
      const dx = q.x - o.x, dy = q.y - o.y, len = Math.hypot(dx, dy) || 1;
      return { x: samples[i].x + (-dy / len) * dist, y: samples[i].y + (dx / len) * dist };
    };

    if (kind === 'water') {
      // Kumsal kıyı + geniş su + koyu orta + sazlık
      const bank = samples.map((_, i) => S(at(i, 36)));
      ctx.strokeStyle = '#c9b98a'; ctx.lineWidth = Math.max(5, 26 * z); this.#strokePath(ctx, bank);
      ctx.strokeStyle = COLORS.water; ctx.lineWidth = Math.max(3, 18 * z); this.#strokePath(ctx, bank);
      ctx.strokeStyle = '#3f7aa0'; ctx.lineWidth = Math.max(1, 6 * z); this.#strokePath(ctx, bank);
      const u = Math.max(1, 2 * z);
      for (let i = 3; i < samples.length - 3; i += 4) {
        const w = at(i, 36);
        this.#ambient?.river.push(w);
        if (noise(i, salt) > 0.6) {
          const r = S(at(i, 36 + 14 * (noise(i, salt + 1) > 0.5 ? 1 : -1)));
          ctx.fillStyle = '#4a7a3a';
          for (let k = 0; k < 3; k++) ctx.fillRect(r.x + k * 1.6 * u, r.y - (3 + k % 2) * u, u * 0.8, (3 + k % 2) * u);
          ctx.fillStyle = '#7a5a32'; ctx.fillRect(r.x + 1.6 * u, r.y - 4.5 * u, u, 1.5 * u);
        }
      }
      return;
    }
    for (let i = 2; i < samples.length - 2; i += 3) {
      const tur = this.#regions.active ? this.#regions.regionAt(samples[i].x, samples[i].y)?.tur : null;
      if (tur === 'duz' || tur === 'cayir') continue; // (kullanıcı) dümdüz çayır / ova: süs yok
      if (tur === 'ciftlik' && noise(i, salt + 7) > 0.12) continue; // (FAZ 11.9.2) çiftlik: yol kenarında seyrek ağaç
      const side = noise(i, salt) > 0.5 ? 1 : -1;
      const dist = 30 + noise(i, salt + 1) * 22;
      const w = at(i, dist * side);
      const p = S(w);
      const s = Math.max(2, Math.round(4 * z));
      // Dış halka (yarı açık arazi): her iki örnekte bir, daha uzakta bir süs daha
      if (i % 2 === 0) {
        const w2 = at(i, (78 + noise(i, salt + 11) * 40) * -side);
        const p2 = S(w2);
        if (kind === 'tree') this.#tree(ctx, p2.x, p2.y, s * (0.7 + noise(i, salt + 12) * 0.6), noise(i, salt + 13));
        else if (kind === 'rock') { ctx.fillStyle = '#4a453c'; ctx.fillRect(p2.x - s * 2, p2.y - s, s * 4, s * 1.6); ctx.fillStyle = '#8a8478'; ctx.fillRect(p2.x - s * 2, p2.y - s * 1.6, s * 4, s * 0.7); }
        else if (kind === 'wheat') { for (let k = -1; k <= 1; k++) { ctx.fillStyle = '#c9a43a'; ctx.fillRect(p2.x + k * s * 1.4, p2.y - s * 1.6, s * 0.7, s * 2.4); } }
        if (kind === 'wheat' && i % 8 === 0) this.#ambient?.field.push(w2);
      }
      if (kind === 'tree') {
        const big = 0.8 + noise(i, salt + 3) * 0.7;
        this.#tree(ctx, p.x, p.y, s * big, noise(i, salt + 2));
        if (noise(i, salt + 4) > 0.6) this.#tree(ctx, p.x + s * 3 * side, p.y + s * 1.2, s * big * 0.75, noise(i, salt + 5));
        if (i % 6 === 2) this.#ambient?.forest.push(w);
        // Yerde: çalı, mantar ya da çiçek
        const f = S(at(i + 1, (dist - 14) * side)), d = noise(i, salt + 7);
        if (d > 0.75) { ctx.fillStyle = '#2f5a2a'; ctx.fillRect(f.x - s, f.y - s, s * 2.5, s * 1.5); ctx.fillStyle = '#4f8a3a'; ctx.fillRect(f.x - s * 0.5, f.y - s * 1.5, s * 1.5, s); }
        else if (d > 0.6) { ctx.fillStyle = '#efe3cc'; ctx.fillRect(f.x, f.y - s * 0.6, s * 0.4, s * 0.6); ctx.fillStyle = '#c8402e'; ctx.fillRect(f.x - s * 0.3, f.y - s, s, s * 0.45); }
        else if (d > 0.45) { for (let k = 0; k < 3; k++) { ctx.fillStyle = ['#f0d070', '#e8a0c0', '#ffffff'][k]; ctx.fillRect(f.x + k * s * 0.9, f.y - (k % 2) * s * 0.6, s * 0.5, s * 0.5); } }
      } else if (kind === 'rock') {
        // Kaya basamağı: gölge, koyu ön yüz, açık üst yüz (yükseklik hissi); bazen üst üste iki basamak
        const k = 1 + noise(i, salt + 3) * 1.2;
        ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(p.x - s * 2.2 * k, p.y + s * 0.6, s * 4.6 * k, s * 0.8);
        ctx.fillStyle = '#4a453c'; ctx.fillRect(p.x - s * 2 * k, p.y - s * k, s * 4 * k, s * 1.6 * k);
        ctx.fillStyle = '#8a8478'; ctx.fillRect(p.x - s * 2 * k, p.y - s * 1.6 * k, s * 4 * k, s * 0.7 * k);
        ctx.fillStyle = '#a8a294'; ctx.fillRect(p.x - s * 1.6 * k, p.y - s * 1.6 * k, s * 1.4 * k, s * 0.35 * k);
        if (noise(i, salt + 6) > 0.6) {
          ctx.fillStyle = '#5a554c'; ctx.fillRect(p.x - s * 0.8 * k, p.y - s * 2.6 * k, s * 2.4 * k, s * 1.1 * k);
          ctx.fillStyle = '#9a9488'; ctx.fillRect(p.x - s * 0.8 * k, p.y - s * 3 * k, s * 2.4 * k, s * 0.5 * k);
        }
        if (road.kind === 'mountain' && noise(i, salt + 8) > 0.55) { ctx.fillStyle = '#eef2f4'; ctx.fillRect(p.x - s * 1.8 * k, p.y - s * 1.75 * k, s * 2.2 * k, s * 0.3 * k); } // karlı tepe
        if (noise(i, salt + 9) > 0.7) { ctx.fillStyle = '#6a7a42'; ctx.fillRect(p.x + s * 2.2 * k, p.y, s * 0.5, s); ctx.fillRect(p.x + s * 2.8 * k, p.y + s * 0.3, s * 0.5, s * 0.7); } // kenarda ot
      } else if (kind === 'wheat') {
        ctx.fillStyle = 'rgba(120, 90, 40, 0.25)'; ctx.fillRect(p.x - s * 2.2, p.y - s * 0.5, s * 5, s * 1.2);
        for (let k = -1; k <= 1; k++) {
          ctx.fillStyle = '#b8962e'; ctx.fillRect(p.x + k * s * 1.5, p.y - s * 2, s * 0.8, s * 3);
          ctx.fillStyle = '#f0d070'; ctx.fillRect(p.x + k * s * 1.5, p.y - s * 2.6, s * 0.8, s * 0.9);
        }
      }
    }
  }

  // Hava ve vakit: önce vakit rengi (yumuşak geçiş), sonra akşam/gece ışıkları, ateş böcekleri, en üstte yağış
  #drawAtmosphere(ctx, view, S, z, atmos, time) {
    const T = { sabah: [255, 214, 170, 0.10], ogle: [0, 0, 0, 0], aksam: [255, 120, 50, 0.17], gece: [14, 22, 58, 0.42] }[atmos.vakit] ?? [0, 0, 0, 0];
    let [r, g, b, a] = T;
    if (atmos.hava === 'yagmur') { r = (r + 40) / 2; g = (g + 55) / 2; b = (b + 72) / 2; a += 0.12 * atmos.siddet; }
    if (atmos.hava === 'kar') { r = (r + 210) / 2; g = (g + 225) / 2; b = (b + 245) / 2; a += 0.08 * atmos.siddet; }
    const k = 0.04; // yumuşak geçiş
    const t = this.#tint;
    t.r += (r - t.r) * k; t.g += (g - t.g) * k; t.b += (b - t.b) * k; t.a += (a - t.a) * k;
    if (t.a > 0.005) { ctx.fillStyle = `rgba(${t.r | 0},${t.g | 0},${t.b | 0},${t.a.toFixed(3)})`; ctx.fillRect(0, 0, view.width, view.height); }
    const A = this.#ambient;
    const dark = atmos.vakit === 'gece' ? 1 : atmos.vakit === 'aksam' ? 0.6 : 0;
    const inView = (p) => p.x > -20 && p.y > -20 && p.x < view.width + 20 && p.y < view.height + 20;
    const u = Math.max(1, 2 * z);
    if (dark && A && z >= 0.25) {
      // Yanan pencereler ve Mibo fenerleri
      let n = 0;
      for (const w of A.windows) {
        const p = S(w);
        if (!inView(p) || ++n > 160) continue;
        const flick = 0.75 + 0.25 * Math.sin(time / 600 + w.x);
        ctx.fillStyle = `rgba(255, 200, 110, ${0.22 * dark * flick})`; ctx.fillRect(p.x - 4 * u, p.y - 4 * u, 8 * u, 8 * u);
        ctx.fillStyle = `rgba(255, 220, 130, ${0.9 * dark})`; ctx.fillRect(p.x - u * 0.7, p.y - u * 0.7, 1.5 * u, 1.5 * u);
      }
      for (const l of A.lamps) {
        const p = S(l);
        if (!inView(p)) continue;
        ctx.fillStyle = `rgba(255, 190, 90, ${0.18 * dark})`; ctx.beginPath(); ctx.arc(p.x, p.y - 6 * z, 16 * z, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#3a2e22'; ctx.fillRect(p.x + 9 * z, p.y - 10 * z, u * 0.7, 10 * z);
        ctx.fillStyle = `rgba(255, 215, 120, ${dark})`; ctx.fillRect(p.x + 8 * z, p.y - 12 * z, 1.6 * u, 1.6 * u);
      }
      // Ateş böcekleri (ormanda)
      let f = 0;
      for (let i = 0; i < A.forest.length && f < 40; i++) {
        const p = S(A.forest[i]);
        if (!inView(p)) continue;
        for (let j = 0; j < 2; j++, f++) {
          const on = Math.sin(time / 300 + i * 3 + j * 5) > 0.3;
          if (!on) continue;
          ctx.fillStyle = `rgba(210, 255, 120, ${0.85 * dark})`;
          ctx.fillRect(p.x + Math.sin(time / 900 + i + j) * 14 * z, p.y - 12 * z + Math.cos(time / 700 + j) * 8 * z, u, u);
        }
      }
    }
    // Yağış: ekran boyutunda, sayısı şiddete bağlı (yalnız görünen alanda üretilir)
    if (atmos.hava === 'yagmur') {
      const n = Math.round(110 * atmos.siddet);
      ctx.strokeStyle = 'rgba(205, 222, 240, 0.75)'; ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const x = (noise(i, 3) * view.width + time * 0.12) % view.width;
        const y = (noise(i, 7) * view.height + time * (0.9 + noise(i, 9) * 0.4)) % view.height;
        ctx.moveTo(x, y); ctx.lineTo(x - 3, y + 10);
      }
      ctx.stroke();
    } else if (atmos.hava === 'kar') {
      const n = Math.round(140 * atmos.siddet);
      ctx.fillStyle = 'rgba(250, 252, 255, 0.9)';
      const wind = atmos.siddet > 0.8 ? 0.06 : 0.02;
      for (let i = 0; i < n; i++) {
        const sz = noise(i, 5) > 0.7 ? 4 : 3;
        const x = ((noise(i, 3) * view.width + time * wind + Math.sin(time / 900 + i) * 12) % view.width + view.width) % view.width;
        const y = (noise(i, 7) * view.height + time * (0.04 + noise(i, 9) * 0.05)) % view.height;
        ctx.fillRect(x, y, sz, sz);
      }
    }
  }

  // Deniz ve göl dalgaları (dinamik katman): yalnız açık alanlarda
  #drawWaves(ctx, fog, S, z, time) {
    if (z < 0.15) return;
    const s = Math.max(1, 2.2 * z);
    for (const area of this.#graph.decor ?? []) {
      if (!['deniz', 'gol'].includes(area.tur) || !(area.gorunur ?? []).some((id) => fog.nodes.includes(id))) continue;
      for (const w of this.#decorPlan(area).spots) {
        const c = S({ x: w.x + Math.sin(time / (area.tur === 'deniz' ? 1100 : 1400) + w.k) * 10, y: w.y });
        ctx.fillStyle = 'rgba(220,235,245,0.6)';
        ctx.fillRect(c.x, c.y, 6 * s * w.f, Math.max(1, s)); ctx.fillRect(c.x + 3 * s, c.y - s, 4 * s * w.f, Math.max(1, s));
      }
    }
  }

  // FAZ 11 deniz ve bölge canlılığı (dinamik katman): seyrek dalga, yunus sıçraması, oltalı balıkçı sandalları,
  // iskeleden ırmakla Şile'ye ve Liman'a giden iki sandal, kara ormanda yanıp sönen gözler. Yalnız açılmış yerlerde.
  #drawSeaLife(ctx, view, S, z, time) {
    const A = this.#ambient;
    if (!A?.cells || z < 0.15) return;
    const inView = (p) => p.x > -60 && p.y > -60 && p.x < view.width + 60 && p.y < view.height + 60;
    const u = Math.max(1, 2 * z);
    let n = 0;
    for (const w of A.sea) {
      const p = S(w);
      if (!inView(p) || ++n > 120) continue;
      if (w.kind === 'dalga') {
        if (w.k % 3) continue; // az dalga (kullanıcı)
        const ph = Math.sin(time / 1300 + w.k);
        ctx.fillStyle = `rgba(220,235,245,${0.35 + 0.25 * ph})`;
        ctx.fillRect(p.x + ph * 4 * z, p.y, 6 * u, u * 0.8); ctx.fillRect(p.x + ph * 4 * z + 2 * u, p.y - u * 0.8, 3 * u, u * 0.8);
      } else if (w.kind === 'balikci') this.#fisherBoat(ctx, p, u, time, w.k);
    }
    // Yunus: her 5 sn'de bir başka dalgada sıçrar
    const waves = A.sea.filter((w) => w.kind === 'dalga');
    if (waves.length) {
      const slot = Math.floor(time / 5000), ph = (time % 5000) / 1400;
      if (ph < 1) {
        const w = waves[(slot * 7919) % waves.length], p = S(w);
        if (inView(p)) {
          const x = p.x + (ph - 0.5) * 30 * z, y = p.y - Math.sin(ph * Math.PI) * 16 * z;
          const tilt = (ph - 0.5) * 1.4;
          ctx.save(); ctx.translate(x, y); ctx.rotate(tilt);
          ctx.fillStyle = '#5a6e80'; ctx.fillRect(-5 * u, -1.2 * u, 10 * u, 2.4 * u); ctx.fillRect(4 * u, -0.6 * u, 2.5 * u, 1.2 * u);
          ctx.fillStyle = '#9fb3c4'; ctx.fillRect(-4 * u, 0.4 * u, 8 * u, 0.9 * u);
          ctx.fillStyle = '#4a5c6c'; ctx.fillRect(-0.5 * u, -2.6 * u, 1.6 * u, 1.6 * u); ctx.fillRect(-6.5 * u, -1.8 * u, 1.6 * u, 3.6 * u);
          ctx.restore();
          if (ph > 0.85) { ctx.fillStyle = 'rgba(240,250,255,0.8)'; ctx.fillRect(x - 3 * u, p.y - u, 2 * u, u); ctx.fillRect(x + 2 * u, p.y - 2 * u, u, u); }
        }
      }
    }
    // İki sandal: iskele ↔ Şile ve iskele ↔ Liman, gidip gelir; yalnız açılmış hücrelerde görünür
    this.#regions.boats.forEach((b, i) => {
      if (!b.total) return;
      const speed = 22; // dünya birimi / sn
      const period = (b.total / speed) * 1000 * 2;
      const t = ((time + i * period * 0.37) % period) / period;
      const back = t > 0.5;
      const d = (back ? 1 - (t - 0.5) * 2 : t * 2) * b.total;
      let j = 1; while (j < b.cum.length - 1 && b.cum[j] < d) j++;
      const a = b.pts[j - 1], c = b.pts[j], f = (d - b.cum[j - 1]) / ((b.cum[j] - b.cum[j - 1]) || 1);
      const wp = { x: a.x + (c.x - a.x) * f, y: a.y + (c.y - a.y) * f };
      if (!A.cells.has(RegionPainter.cellOf(wp.x, wp.y))) return;
      const p = S(wp);
      if (!inView(p)) return;
      this.#rowBoat(ctx, p, u, time, (c.x - a.x) * (back ? -1 : 1) < 0, i);
    });
    // Kara orman: karanlıkta parlayan iki göz (ara sıra kırpar)
    if (z >= 0.3) for (const e of A.eyes) {
      const p = S(e);
      if (!inView(p)) continue;
      const blink = ((time / 260 + e.k) % 23) < 1.2;
      if (blink || Math.sin(time / 3000 + e.k) < -0.3) continue;
      ctx.fillStyle = '#e8d84a'; ctx.fillRect(p.x - 2 * u, p.y, u, u * 0.8); ctx.fillRect(p.x + u, p.y, u, u * 0.8);
    }
  }

  // Yüksek Geçit'te nöbet tutan ve volta atan askerler, Dağ Kapısı'nda ocaktan uçan kıvılcımlar, Kartal Kayası'nda süzülen kartal
  #atmosNow = null;
  #drawLandmarkLife(ctx, view, S, z, time) {
    const fog = this.#lastFog;
    if (!fog || z < 0.25) return;
    const s = 3 * z;
    const open = (id) => fog.nodes.includes(id);
    if (open('RRSD12')) {
      const p = S(this.#layout.pointOf('RRSD12'));
      const soldier = (x, y, flip) => {
        const b = (dx, dy, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(Math.round(x + dx * s), Math.round(y + dy * s), Math.ceil(w * s), Math.ceil(h * s)); };
        b(-1.5, -1, 3, 1, 'rgba(0,0,0,0.3)');
        b(-1, -4, 0.8, 3, '#2a2a22'); b(0.2, -4, 0.8, 3, '#2a2a22');
        b(-1.4, -8, 2.8, 4, '#4a5a3a'); b(-1, -10, 2, 2, '#e0b48a'); b(-1.3, -11, 2.6, 1.4, '#7c776c');
        b(flip ? -2.6 : 1.6, -14, 0.5, 13, '#5a3a22'); b(flip ? -2.8 : 1.4, -15, 0.9, 1.5, '#c8c8cc'); // mızrak
      };
      soldier(p.x - 9 * s, p.y + 2 * s, false); soldier(p.x + 9 * s, p.y + 2 * s, true); // kapı nöbetçileri
      const walk = Math.sin(time / 2600); // surda volta
      soldier(p.x + walk * 14 * s, p.y - 20 * s, walk < Math.sin((time - 50) / 2600));
      soldier(p.x - 24 * s, p.y - 31 * s, false); // burçta
    }
    if (open('R10')) {
      const p = S(this.#layout.pointOf('R10'));
      for (let i = 0; i < 6; i++) {
        const ph = ((time / 900) + i / 6) % 1;
        ctx.fillStyle = ph < 0.5 ? '#f8d860' : '#e8742a';
        ctx.globalAlpha = 1 - ph;
        ctx.fillRect(p.x + (-8 + Math.sin(i * 2.3) * 6 * ph) * s, p.y + (-10 - ph * 18) * s, Math.max(1, s * 0.6), Math.max(1, s * 0.6));
      }
      ctx.globalAlpha = 1;
      // örsün başında ihtiyar: çekiç iner kalkar
      const up = Math.sin(time / 220) > 0;
      ctx.fillStyle = '#4a3a2a'; ctx.fillRect(p.x + 7 * s, p.y - 13 * s, 3 * s, 5 * s);
      ctx.fillStyle = '#e0b48a'; ctx.fillRect(p.x + 7.3 * s, p.y - 15.5 * s, 2.4 * s, 2.4 * s);
      ctx.fillStyle = '#e8e4dc'; ctx.fillRect(p.x + 7.3 * s, p.y - 13.4 * s, 2.4 * s, 1.4 * s); // ak sakal
      ctx.fillStyle = '#5a3a22'; ctx.fillRect(p.x + 5 * s, p.y + (up ? -14 : -9) * s, 0.8 * s, 4 * s);
      ctx.fillStyle = '#3a3a3e'; ctx.fillRect(p.x + 4 * s, p.y + (up ? -15 : -10) * s, 2.6 * s, 1.6 * s);
    }
    if (open('L10')) { // deniz feneri: kandil titrer; akşam ve gece dönen ışık huzmesi
      const p = S(this.#layout.pointOf('L10'));
      const lx = p.x + 10 * s, ly = p.y - 37 * s;
      ctx.fillStyle = `rgba(255,235,150,${0.55 + 0.35 * Math.sin(time / 140)})`; ctx.fillRect(lx - 3 * s, ly - 2 * s, 6 * s, 5 * s);
      const dark = ['aksam', 'gece'].includes(this.#atmosNow?.vakit);
      const a = time / 1400, len = (dark ? 260 : 120) * s;
      const g = ctx.createLinearGradient(lx, ly, lx + Math.cos(a) * len, ly + Math.sin(a) * len * 0.45);
      g.addColorStop(0, `rgba(255,240,170,${dark ? 0.55 : 0.22})`); g.addColorStop(1, 'rgba(255,240,170,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(lx, ly);
      ctx.lineTo(lx + Math.cos(a - 0.12) * len, ly + Math.sin(a - 0.12) * len * 0.45);
      ctx.lineTo(lx + Math.cos(a + 0.12) * len, ly + Math.sin(a + 0.12) * len * 0.45);
      ctx.closePath(); ctx.fill();
    }
    if (open('RRSS25#')) { // Yüksek Yayla: rüzgârda dalgalanan büyük bayrak
      const p = S(this.#layout.pointOf('RRSS25#'));
      const px = p.x + 16 * s, py = p.y - 30 * s;
      ctx.fillStyle = '#3b2a1e'; ctx.fillRect(px, py, Math.max(1, s), 32 * s);
      for (let i = 0; i < 12; i++) {
        const wv = Math.sin(time / 160 - i * 0.6) * (1 + i * 0.18) * s;
        ctx.fillStyle = i % 4 === 3 ? '#a8382a' : '#c8402e';
        ctx.fillRect(px + s + i * 1.4 * s, py + wv, 1.5 * s, 9 * s);
      }
      ctx.fillStyle = '#efe3cc'; ctx.fillRect(px + 6 * s, py + 3 * s + Math.sin(time / 160 - 3) * 1.6 * s, 3 * s, 3 * s);
    }
    if (open('RRSS12')) { // Kartal Kayası ateşi: titreyen alev, kıvılcım, duman
      const p = S(this.#layout.pointOf('RRSS12'));
      const fx = p.x, fy = p.y - 2 * s;
      for (let i = 0; i < 4; i++) {
        const h = (4 + Math.sin(time / 90 + i * 1.7) * 1.5 + i % 2) * s;
        ctx.fillStyle = ['#e8742a', '#f0a030', '#f8d050', '#c8402e'][i];
        ctx.fillRect(fx + (i - 2) * 1.2 * s, fy - h, 1.6 * s, h);
      }
      ctx.fillStyle = 'rgba(255,200,120,0.18)'; ctx.beginPath(); ctx.arc(fx, fy - 2 * s, 9 * s, 0, Math.PI * 2); ctx.fill();
      for (let i = 0; i < 3; i++) {
        const ph = ((time / 1400) + i / 3) % 1;
        ctx.fillStyle = `rgba(190,190,195,${0.5 * (1 - ph)})`;
        ctx.fillRect(fx + Math.sin(time / 500 + i) * 2 * s - s, fy - 6 * s - ph * 18 * s, 2 * s * (1 + ph), 2 * s * (1 + ph));
      }
    }
    if (open('RRRR25#')) { // Gözetleme Kulesi: dönen gök küresi, rüzgârda çırpınan bayraklar
      const p = S(this.#layout.pointOf('RRRR25#'));
      const cx = p.x, cy = p.y - 18 * s;
      ctx.strokeStyle = '#c8a040'; ctx.lineWidth = Math.max(1, 0.8 * s);
      ctx.beginPath(); ctx.ellipse(cx, cy, 5 * s, 5 * s, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(cx, cy, 5 * s * Math.abs(Math.cos(time / 1600)), 5 * s, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(cx, cy, 5 * s, 1.8 * s, 0.4, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#e8d070'; ctx.fillRect(cx - 0.8 * s, cy - 0.8 * s, 1.6 * s, 1.6 * s);
      const cols = ['#c8402e', '#e8c040', '#3d7cc8', '#5f9e4a', '#efe8da'];
      for (let i = 0; i < 10; i++) { // sütunlar arası ipte bayraklar
        const x = p.x + (-24 + i * 5) * s, y0 = p.y - 31 * s + Math.abs(i - 4.5) * 0.6 * s;
        const wv = Math.sin(time / 170 + i) * 1.2 * s;
        ctx.fillStyle = cols[i % cols.length]; ctx.fillRect(x + wv * 0.3, y0, 2.4 * s, 3 * s + wv * 0.4);
      }
      ctx.fillStyle = '#3a3630'; ctx.fillRect(p.x - 24 * s, p.y - 31.5 * s, 48 * s, Math.max(1, 0.4 * s));
    }
    if (open('RRSS12')) {
      const p = S(this.#layout.pointOf('RRSS12'));
      const a = time / 2400;
      const x = p.x + Math.cos(a) * 40 * s, y = p.y - 30 * s + Math.sin(a) * 14 * s;
      const flap = Math.sin(time / 180) > 0.3;
      ctx.fillStyle = '#4a2e14';
      ctx.fillRect(x - 5 * s, y + (flap ? -1 : 0.5) * s, 4 * s, s); ctx.fillRect(x + 1 * s, y + (flap ? -1 : 0.5) * s, 4 * s, s);
      ctx.fillRect(x - 1 * s, y, 2 * s, 1.5 * s);
      ctx.fillStyle = '#f0ede4'; ctx.fillRect(x - 0.5 * s, y - 0.8 * s, s, s);
    }
  }

  #fisherBoat(ctx, p, u, time, k) {
    const bob = Math.round(Math.sin(time / 600 + k) * u * 0.5);
    const x = Math.round(p.x), y = Math.round(p.y + bob);
    ctx.fillStyle = 'rgba(10,30,50,0.4)'; ctx.fillRect(x - 6 * u, y + u, 12 * u, u);
    ctx.fillStyle = '#5a3818'; ctx.fillRect(x - 6 * u, y - u, 12 * u, 2 * u); ctx.fillRect(x - 5 * u, y + u, 10 * u, u * 0.6);
    ctx.fillStyle = '#8b5a2b'; ctx.fillRect(x - 6 * u, y - 1.6 * u, 12 * u, u * 0.7);
    // balıkçı: hasır şapka, gövde
    ctx.fillStyle = '#3e5a7a'; ctx.fillRect(x - 2 * u, y - 5 * u, 2.5 * u, 3.5 * u);
    ctx.fillStyle = '#e0b48a'; ctx.fillRect(x - 1.7 * u, y - 7 * u, 2 * u, 2 * u);
    ctx.fillStyle = '#d8c070'; ctx.fillRect(x - 2.7 * u, y - 7.6 * u, 4 * u, u);
    // olta: kamış, ip, sallanan şamandıra
    ctx.strokeStyle = '#3a2412'; ctx.lineWidth = Math.max(1, u * 0.6);
    ctx.beginPath(); ctx.moveTo(x, y - 4 * u); ctx.lineTo(x + 9 * u, y - 10 * u); ctx.stroke();
    const fx = x + 11 * u, fy = y + 2 * u + Math.round(Math.sin(time / 450 + k) * u * 0.6);
    ctx.strokeStyle = 'rgba(230,230,230,0.7)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(x + 9 * u, y - 10 * u); ctx.lineTo(fx, fy); ctx.stroke();
    ctx.fillStyle = '#d83a2a'; ctx.fillRect(fx - u * 0.5, fy - u * 0.5, u, u);
  }

  #rowBoat(ctx, p, u, time, flip, i) {
    const x = Math.round(p.x), y = Math.round(p.y + Math.sin(time / 500 + i) * u * 0.5);
    const s = flip ? -1 : 1;
    ctx.fillStyle = 'rgba(220,240,250,0.45)'; ctx.fillRect(x - s * 9 * u - (s < 0 ? 0 : 3 * u), y + u, 3 * u, u * 0.6); // iz
    ctx.fillStyle = '#4a2c12'; ctx.fillRect(x - 7 * u, y - u, 14 * u, 2.4 * u);
    ctx.fillStyle = '#9a6a38'; ctx.fillRect(x - 7 * u, y - 1.6 * u, 14 * u, u * 0.8);
    // kürekçi ve yolcu
    const row = Math.sin(time / 280 + i);
    ctx.fillStyle = '#7a3a2a'; ctx.fillRect(x - s * 2 * u - u, y - 5 * u, 2.4 * u, 4 * u);
    ctx.fillStyle = '#e0b48a'; ctx.fillRect(x - s * 2 * u - u, y - 7 * u, 2 * u, 2 * u);
    ctx.fillStyle = '#2e4a6a'; ctx.fillRect(x + s * 3 * u - u, y - 4.5 * u, 2.4 * u, 3.5 * u);
    ctx.fillStyle = '#e8c09a'; ctx.fillRect(x + s * 3 * u - u, y - 6.5 * u, 2 * u, 2 * u);
    ctx.fillStyle = '#c8402e'; ctx.fillRect(x + s * 3 * u - u, y - 7 * u, 2 * u, u * 0.7); // yazma
    ctx.strokeStyle = '#3a2412'; ctx.lineWidth = Math.max(1, u * 0.7);
    ctx.beginPath(); ctx.moveTo(x - s * 2 * u, y - 3 * u); ctx.lineTo(x - s * (2 + row * 4) * u, y + 2 * u); ctx.stroke();
  }

  // Hareketli ayrıntılar (dinamik katman; yalnız ekrandaki yerler, sınırlı sayıda)
  #drawAmbient(ctx, view, S, z, time) {
    this.#drawWaves(ctx, view.fog ?? this.#lastFog, S, z, time);
    this.#drawSeaLife(ctx, view, S, z, time);
    this.#drawLandmarkLife(ctx, view, S, z, time);
    const A = this.#ambient;
    if (!A || z < 0.3) return;
    const inView = (p) => p.x > -40 && p.y > -60 && p.x < view.width + 40 && p.y < view.height + 40;
    const u = Math.max(1, 2 * z);
    // Baca dumanı: yükselip açılan, sönen gri topaklar
    let n = 0;
    for (const sm of A.smoke) {
      const p = S(sm);
      if (!inView(p) || ++n > 40) continue;
      for (let j = 0; j < 3; j++) {
        const ph = ((time / 2200) + j / 3 + (sm.k % 7) / 7) % 1;
        ctx.fillStyle = `rgba(200, 200, 204, ${0.55 * (1 - ph)})`;
        const r = (1.2 + ph * 2.2) * u;
        ctx.fillRect(p.x + Math.sin(time / 700 + j + sm.k) * 2 * u + ph * 4 * u - r / 2, p.y - ph * 22 * z - r / 2, r, r);
      }
    }
    // Su parıltısı: derede yer yer yanıp sönen beyaz çizgiler
    n = 0;
    for (let i = 0; i < A.river.length; i++) {
      const p = S(A.river[i]);
      if (!inView(p) || ++n > 80) continue;
      const b = (Math.floor(time / 350) + i * 3) % 9;
      if (b > 1) continue;
      ctx.fillStyle = b ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.9)';
      ctx.fillRect(p.x - u + Math.sin(i) * 4 * z, p.y + Math.cos(i) * 3 * z, 3 * u, u * 0.8);
    }
    const px = (x, y, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(Math.round(x), Math.round(y), Math.ceil(w), Math.ceil(h)); };
    // Köy: dolaşan, gagalayan tavuklar; çit yanında koyun; kapı önünde oturup kalkan yaşlı kadın
    for (const v of A.village) {
      const c = S(v);
      if (!inView(c)) continue;
      for (let j = 0; j < 3; j++) {
        const t = time / 1000 + j * 5 + v.k;
        const peck = Math.floor(t * 2) % 5 === 0 ? u : 0;
        const x = c.x + (Math.sin(t / 3.1 + j) * 22 + (j - 1) * 14) * z, y = c.y + (34 + Math.cos(t / 4.3 + j * 2) * 7) * z;
        px(x - u, y - 2 * u + peck, 3 * u, 2 * u, '#f4f2ec'); px(x + (Math.sin(t / 3.1 + j) > 0 ? 1.5 : -1.5) * u, y - 3 * u + peck, u, u, '#c8402e');
        px(x, y, u * 0.6, u, '#d9a020');
      }
      const sx = c.x - 38 * z + Math.sin(time / 5200 + v.k) * 6 * z, sy = c.y + 20 * z;
      px(sx - 3 * u, sy - 3 * u, 6 * u, 3 * u, '#efe8da'); px(sx + 2.5 * u, sy - 3.5 * u, 2 * u, 2 * u, '#3a3a3a'); px(sx - 2 * u, sy, u, 1.5 * u, '#3a3a3a'); px(sx + u, sy, u, 1.5 * u, '#3a3a3a');
      const sit = Math.floor((time / 6000) + v.k) % 2 === 0;
      const ox = c.x + 30 * z, oy = c.y - 4 * z;
      px(ox - u, oy - (sit ? 5 : 7) * u, 3 * u, (sit ? 4 : 6) * u, '#5a4a6a'); px(ox - u, oy - (sit ? 7 : 9) * u, 3 * u, 2 * u, '#f1c79b'); px(ox - 1.5 * u, oy - (sit ? 7.5 : 9.5) * u, 4 * u, 1.2 * u, '#c8553d');
      if (sit) px(ox - 2 * u, oy - u, 5 * u, u, '#7a5a32');
    }
    // Tarlada gidip gelen çiftçi (yürür, durur, etrafa bakar)
    for (const f of A.field) {
      const c = S(f);
      if (!inView(c)) continue;
      const cyc = ((time / 1000) + f.x % 13) % 18;
      const walk = cyc < 6 ? cyc / 6 : cyc < 9 ? 1 : cyc < 15 ? 1 - (cyc - 9) / 6 : 0;
      const x = c.x + (walk * 40 - 20) * z, y = c.y + 6 * z;
      const step = (cyc < 6 || (cyc >= 9 && cyc < 15)) && Math.floor(time / 200) % 2 ? u : 0;
      px(x - u, y - 7 * u, 3 * u, 4 * u, '#4a7a9a'); px(x - u, y - 9 * u, 3 * u, 2 * u, '#f1c79b'); px(x - 2 * u, y - 10 * u, 5 * u, u, '#d9b84a');
      px(x - u, y - 3 * u, u, 3 * u - step, '#4b4a6b'); px(x + u, y - 3 * u, u, 3 * u - (u - step), '#4b4a6b');
    }
    // Ormanda süzülerek düşen yapraklar
    let leaves = 0;
    for (let i = 0; i < A.forest.length && leaves < 24; i++) {
      const c = S(A.forest[i]);
      if (!inView(c)) continue;
      for (let j = 0; j < 2; j++, leaves++) {
        const ph = ((time / 4000) + (i * 0.37 + j * 0.5)) % 1;
        px(c.x + Math.sin(ph * 9 + i) * 8 * z + j * 10 * z, c.y - 20 * z + ph * 34 * z, 1.5 * u, u, ph > 0.5 ? '#c9a03a' : '#6aa05a');
      }
    }
    // Nehirde arada sıçrayan balık
    if (A.river.length) {
      const cyc = Math.floor(time / 5000), t = (time % 5000) / 700;
      const c = S(A.river[(cyc * 13) % A.river.length]);
      if (t < 1 && inView(c)) {
        const x = c.x + (t - 0.5) * 16 * z, y = c.y - Math.sin(t * Math.PI) * 10 * z;
        px(x - 1.5 * u, y - u * 0.5, 3 * u, u, '#c9d4dc'); px(x + 1.5 * u * (t < 0.5 ? 1 : -1), y - u, u, u, '#9aa8b4');
        if (t > 0.85) { px(c.x + 6 * z, c.y - u, 3 * u, u * 0.7, 'rgba(255,255,255,0.8)'); }
      }
    }
    // Açık yollarda yürüyen yolcular (en çok 4): yolun bir ucundan öbürüne gidip gelir, arada dinlenir
    let walkers = 0;
    for (const r of A.roads ?? []) {
      if (walkers >= 4 || r.pts.length < 10) continue;
      const salt = r.code.charCodeAt(0) * 7 + r.code.length * 31;
      const period = 40000 + (salt % 20) * 1000;
      const ph = ((time + salt * 997) % period) / period;
      const f = ph < 0.45 ? ph / 0.45 : ph < 0.5 ? 1 : ph < 0.95 ? 1 - (ph - 0.5) / 0.45 : 0;
      const idx = Math.min(r.pts.length - 1, Math.floor(f * (r.pts.length - 1)));
      const c = S(r.pts[idx]);
      if (!inView(c)) continue;
      walkers++;
      const moving = (ph < 0.45 || (ph >= 0.5 && ph < 0.95)) && Math.floor(time / 220) % 2;
      const cloth = ['#7a3a2e', '#3d6a9a', '#5a7a3a', '#8a6a2a'][salt % 4];
      const x = c.x + 9 * z, y = c.y + 2 * z;
      px(x - u, y - 7 * u, 3 * u, 4 * u, cloth); px(x - u, y - 9 * u, 3 * u, 2 * u, '#e3b48a'); px(x - u, y - 10 * u, 3 * u, u, '#3b2a1e');
      px(x - u, y - 3 * u, u, moving ? 2 * u : 3 * u, '#3b2a1e'); px(x + u, y - 3 * u, u, moving ? 3 * u : 2 * u, '#3b2a1e');
      px(x + 2 * u, y - 10 * u, u * 0.7, 9 * u, '#7a4b25'); // asa
    }
    // Kuş sürüsü: her 9 sn'de bir görünen bir ormandan 4 kuş havalanır
    const spots = A.forest.filter((w) => inView(S(w)));
    if (spots.length) {
      const cycle = Math.floor(time / 9000);
      const t = (time % 9000) / 3000;
      if (t < 1) {
        const o = S(spots[(cycle * 7) % spots.length]);
        for (let b = 0; b < 4; b++) {
          const x = o.x + t * 140 * z + b * 7 * z - (b % 2) * 3 * z;
          const y = o.y - 20 * z - t * 90 * z - b * 4 * z + (b % 2) * 5 * z;
          const wing = Math.floor(time / 120 + b) % 2;
          ctx.fillStyle = '#2a2622';
          ctx.fillRect(x - 2 * u, y - (wing ? u : 0), 2 * u, u); ctx.fillRect(x, y, u, u); ctx.fillRect(x + u, y - (wing ? u : 0), 2 * u, u);
        }
      }
    }
  }

  // Derinlikli ağaç: yere gölge, gövde, koyu–orta–açık yaprak katmanları
  #tree(ctx, x, y, s, n) {
    ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.fillRect(x - s * 1.8, y + s * 1.4, s * 4, s * 0.8);
    ctx.fillStyle = '#4a2e1a'; ctx.fillRect(x - s * 0.4, y, s * 0.9, s * 2);
    const dark = n > 0.5 ? '#173d1f' : '#1f4a25', mid = n > 0.5 ? '#245a2c' : '#2c6b33', light = n > 0.5 ? '#3a7a3e' : '#4a8a42';
    ctx.fillStyle = dark; ctx.fillRect(x - s * 2.2, y - s * 2.2, s * 4.4, s * 2.6);
    ctx.fillStyle = mid; ctx.fillRect(x - s * 1.8, y - s * 3.4, s * 3.6, s * 2);
    ctx.fillStyle = light; ctx.fillRect(x - s * 1.1, y - s * 4.2, s * 2, s * 1.3);
    ctx.fillStyle = '#6aa05a'; ctx.fillRect(x - s * 0.8, y - s * 4, s * 0.7, s * 0.5);
  }

  #drawNode(ctx, node, p, z) {
    const s = Math.max(BIG_NODES.has(node.id) ? 0.6 : 2, 3 * z); // bir "piksel" (büyük yapılar uzaktan küçülür)
    const box = (x, y, w, h, color) => {
      ctx.fillStyle = color;
      ctx.fillRect(Math.round(p.x + x * s), Math.round(p.y + y * s), Math.ceil(w * s), Math.ceil(h * s));
    };
    const house = (ox, oy, roof) => {
      box(ox - 4, oy - 3, 8, 6, '#c9a46a');
      box(ox - 5, oy - 6, 10, 3, roof);
      box(ox - 1, oy, 2, 3, '#3b2a1e');
    };
    switch (node.kind) {
      case 'start': {
        // (kullanıcı, 2026-12-06) Budala'nın evi: kırmızı çatılı, derinlikli ev; çit, kuyu, ağaçlar, arkada başak tarlası
        const sh = 'rgba(0,0,0,0.3)';
        for (let r = 0; r < 4; r++) for (let c = 0; c < 9; c++) { box(-20 + c * 3.5, 9 + r * 3, 1, 2.5, '#b8962e'); box(-20 + c * 3.5, 8.4 + r * 3, 1, 0.8, '#f0d070'); } // başak (önde, güneyde)
        box(-11, -7, 18, 1, sh);
        box(-12, -10, 16, 9, '#d6b47e'); box(1, -10, 3, 9, '#b8955e');       // ön ve yan duvar
        box(-13.5, -15, 19, 5, '#b8402e'); box(-13.5, -15, 19, 1.5, '#d86a4e'); box(-13.5, -10.6, 19, 0.6, sh); // kırmızı çatı
        box(0, -18, 2, 3.5, '#6a4a3a');                                       // baca
        box(-6, -5, 3, 4, '#5a3a22'); box(-10, -8, 2.5, 2.5, '#f0d890'); box(-2, -8, 2.5, 2.5, '#f0d890'); // kapı, pencereler
        for (let i = 0; i < 7; i++) box(-16 + i * 4, -1, 0.8, 3, '#8a6a3a'); box(-16, 0, 25, 0.6, '#8a6a3a'); // çit
        box(9, -6, 5, 4, '#8a8478'); box(10, -5, 3, 2, '#3a6a8a');           // kuyu
        for (const [tx, ty, k] of [[-22, -12, 1.1], [16, -14, 1], [20, -4, 0.8]]) { box(tx, ty + 3, 1.2 * k, 3, '#4a2e1a'); box(tx - 3 * k, ty - 2 * k, 7 * k, 5 * k, '#245a2c'); box(tx - 2 * k, ty - 4 * k, 5 * k, 3 * k, '#3a7a3e'); }
        break;
      }
      case 'crossroad':
        if (node.id === 'RRSD12') { // (kullanıcı, FAZ 11) Yüksek Geçit: taş kale, zindan, garnizon (askerler dinamik katmanda)
          box(-30, -2, 60, 5, 'rgba(0,0,0,0.35)');
          box(-26, -20, 52, 20, '#6e675c'); box(-26, -20, 52, 2, '#8e877a'); box(18, -20, 8, 20, '#4e4840'); // sur
          for (let i = -26; i < 26; i += 5) box(i, -23, 3, 3, '#7e776a');                                 // mazgallar
          box(-30, -32, 11, 32, '#625b50'); box(-30, -32, 11, 2, '#8e877a'); box(-22, -32, 3, 32, '#463f38'); // sol burç
          box(19, -32, 11, 32, '#58514a'); box(19, -32, 11, 2, '#8e877a');                                    // sağ burç
          for (const bx of [-30, 19]) for (let i = 0; i < 3; i++) box(bx + i * 4, -35, 3, 3, '#7e776a');
          box(-26, -26, 2, 3, '#1a1612'); box(23, -26, 2, 3, '#1a1612');                                    // mazgal delikleri
          box(-6, -14, 12, 14, '#1a1612'); box(-7, -15, 14, 2, '#8e877a');                                    // kapı
          for (let i = -5; i < 6; i += 3) box(i, -14, 1, 14, '#5a5248');                                       // parmaklıklı kapı
          box(10, -6, 6, 4, '#0e0c0a'); box(10, -6, 6, 1, '#5a5248'); box(12, -6, 1, 4, '#5a5248'); box(14, -6, 1, 4, '#5a5248'); // zindan penceresi
          box(-25, -46, 1, 14, '#3a2a1e'); box(-24, -46, 8, 5, '#a8473a'); box(-24, -44, 8, 1, '#e8d070');    // sancak
          break;
        }
        if (node.id === 'RRSS12') { // (FAZ 11.9.1) Kartal Kayası: Yiğit'in yaktığı ateş (alevler dinamik katmanda), taş halka, kütükler
          box(-12, 2, 24, 3, 'rgba(0,0,0,0.3)');
          for (const [x, y] of [[-8, -1], [-5, -4], [0, -5], [5, -4], [8, -1], [5, 2], [0, 3], [-5, 2]]) { box(x - 1.5, y - 1, 3, 2.5, '#6e675c'); box(x - 1.5, y - 1, 3, 0.8, '#8e877a'); }
          box(-5, -1, 10, 2, '#5a3818'); box(-3, -3, 6, 2, '#6a4220'); box(-2, 0, 4, 1, '#2a1a0e'); // çapraz kütükler, kor
          box(11, -1, 8, 3, '#7a5030'); box(11, -1, 8, 0.8, '#9a6a38');                              // oturulacak kütük
          box(-20, -4, 5, 4, '#7c776c'); box(-20, -4, 5, 1, '#9a9488');                              // kaya
          break;
        }
        if (node.id === 'D15') { // (kullanıcı) Üç Yol Çeşmesi: tabela yok, yalnız yol ayrımının toprak düzlüğü
          box(-7, -4, 14, 8, '#a88a5a'); box(-5, -5, 10, 10, '#a88a5a'); box(-4, -2, 2, 1, '#8a6e44'); box(2, 1, 3, 1, '#8a6e44');
          break;
        }
        if (node.id === 'L10') { // Balıkçı İskelesi: tahta iskele ve deniz feneri (ışığı dinamik katmanda)
          box(-24, 2, 22, 4, '#7a5030'); for (let i = -24; i < -2; i += 4) box(i, 6, 1, 4, '#4a2e14');      // iskele
          box(-20, -2, 4, 4, '#3e5a7a'); box(-19, -5, 2, 3, '#e0b48a');                                    // iskeledeki balıkçı
          box(-14, -14, 0.6, 12, '#3a2412');
          box(4, 2, 14, 3, 'rgba(0,0,0,0.3)');
          box(6, -30, 8, 32, '#e8e2d0'); box(12, -30, 2, 32, '#bab4a2');                                    // kule
          for (const y of [-24, -14, -4]) box(6, y, 8, 4, '#b8402e');                                       // kırmızı kuşaklar
          box(4, -34, 12, 4, '#3a3a3e'); box(6, -40, 8, 6, '#f0d878'); box(5, -43, 10, 3, '#3a3a3e'); box(9, -46, 2, 3, '#3a3a3e'); // fener odası
          box(9, -2, 2, 4, '#5a3a22');
          break;
        }
        if (node.id === 'S10') { // Yalnız Çınar: koca çınar ve dibinde terk edilmiş eski zindanın ağzı
          box(24, -2, 18, 3, 'rgba(0,0,0,0.3)');
          box(31, -20, 4, 18, '#5a3a22'); box(20, -38, 26, 14, '#2e6232'); box(24, -44, 18, 8, '#3a7a3e'); box(28, -48, 10, 5, '#4a8a46'); box(40, -32, 6, 6, '#245428');
          box(8, -8, 18, 12, '#6a665e'); box(8, -8, 18, 2, '#8a857a'); box(11, -5, 12, 9, '#141210');            // yıkık zindan ağzı
          box(12, -2, 10, 1, '#4a463e'); box(13, 1, 8, 1, '#4a463e');                                         // inen basamaklar
          box(10, -5, 1, 9, '#3a3630'); box(22, -5, 1, 9, '#3a3630'); box(14, -5, 1, 4, '#5a5248'); box(18, -5, 1, 3, '#5a5248'); // kırık parmaklık
          box(26, -4, 4, 3, '#7a766c'); box(4, 1, 3, 2, '#7a766c');                                           // dağılmış taşlar
          break;
        }
        if (node.id === 'SRRS25') { // Çapraz Hanı: tahta evli küçük orman kasabası
          const cabin = (ox, oy, k) => {
            box(ox - 6, oy + 4, 13, 1.5, 'rgba(0,0,0,0.3)');
            box(ox - 5, oy - 4, 10, 8, '#8a5a32'); for (let i = 0; i < 4; i++) box(ox - 5, oy - 4 + i * 2, 10, 0.6, '#5a3818'); // kütük duvar
            box(ox + 3, oy - 4, 2, 8, '#6a4220');
            box(ox - 6.5, oy - 8, 13, 4, k ? '#5a3a22' : '#6a4a2a'); box(ox - 6.5, oy - 8, 13, 1, '#8a6a42');                 // tahta çatı
            box(ox - 1, oy, 2, 4, '#2a1a0e'); box(ox - 4, oy - 2, 2, 2, '#f0d890');
          };
          for (const [ox, oy, k] of [[-22, -42, 1], [-8, -36, 0], [6, -42, 1], [20, -36, 0], [32, -26, 1], [42, -12, 0], [46, 4, 1]]) cabin(ox, oy, k);
          box(-9, -14, 18, 12, '#9a6a38'); box(-10, -19, 20, 5, '#7a3a22'); box(-10, -19, 20, 1.2, '#a85a3a');               // han
          box(-2, -8, 4, 6, '#2a1a0e'); box(-7, -11, 3, 3, '#f0d890'); box(4, -11, 3, 3, '#f0d890');
          box(12, -6, 1, 6, '#5a3a22'); box(16, -6, 1, 6, '#5a3a22'); box(11, -5, 7, 1, '#5a3a22');                         // at bağlama direği
          break;
        }
        if (node.id === 'R10') { // Dağ Kapısı: ihtiyar demircinin ocağı ve örsü
          box(-14, -2, 30, 4, 'rgba(0,0,0,0.3)');
          box(-14, -14, 12, 14, '#6a5a4a'); box(-14, -14, 12, 2, '#8a7a66'); box(-11, -9, 6, 6, '#e8742a'); box(-10, -8, 4, 3, '#f8c840'); // ocak
          box(-12, -22, 4, 8, '#5a4a3a');                                                                     // baca
          box(2, -6, 10, 3, '#3a3a3e'); box(5, -3, 4, 4, '#2a2a2e'); box(1, -6, 2, 2, '#3a3a3e');               // örs
          box(14, -4, 2, 6, '#5a3a22'); box(13, -8, 4, 4, '#8a7a66');                                         // su kovası
          break;
        }
        if (node.id === 'RRS20') { // Taşoluk Tepesi: eski maden ocakları (Rıfat Bey'in çalıştığı yer)
          box(-22, -16, 30, 20, '#6b6258'); box(-18, -20, 22, 6, '#7c776c'); box(-12, -23, 12, 4, '#8a847a');
          box(-14, -10, 12, 14, '#1a1612'); // maden ağzı
          box(-16, -12, 2, 16, '#7a5a32'); box(-2, -12, 2, 16, '#7a5a32'); box(-16, -13, 16, 2, '#7a5a32');
          box(-12, 4, 2, 1, '#5a5248'); box(-4, 4, 2, 1, '#5a5248'); box(-14, 5, 30, 1, '#8a847a'); box(-14, 7, 30, 1, '#8a847a'); // raylar
          for (let i = -13; i < 16; i += 4) box(i, 4, 1, 5, '#5a3a22');
          box(6, -1, 9, 5, '#4a4a4a'); box(7, -3, 7, 2, '#9a5a3a'); box(7, 4, 2, 2, '#222'); box(12, 4, 2, 2, '#222'); // cevher arabası
          box(17, -6, 1, 8, '#7a5a32'); box(15, -7, 5, 1.5, '#9a9488'); // kazma
          box(-28, 0, 5, 4, '#9a9488'); box(-26, -2, 3, 2, '#b0aaa0'); box(20, 2, 4, 3, '#9a9488');
          break;
        }
        if (node.id === 'AMBAR') { // (FAZ 11.9.2, kullanıcı) Ambarlı: kırmızı çiftlik ambarı, saman balyaları, çit, at arabası
          box(-24, 4, 48, 3, 'rgba(0,0,0,0.3)');
          box(-16, -14, 24, 18, '#b03a2e'); box(-16, -14, 24, 1.2, '#c85040'); box(4, -14, 4, 18, '#8a2c22');          // gövde
          box(-18, -22, 28, 8, '#7a2a20'); box(-14, -26, 20, 4, '#7a2a20'); box(-9, -28, 10, 2, '#7a2a20');          // dam
          box(-7, -19, 6, 4, '#efe8da'); box(-6, -18, 4, 2, '#3b2a1e');                                              // saman kapağı
          box(-10, -8, 12, 12, '#efe8da'); box(-9, -7, 10, 10, '#8a2c22');                                           // büyük kapı
          for (let i = 0; i < 10; i++) { box(-9 + i, -7 + i, 1.2, 1.2, '#efe8da'); box(0 - i, -7 + i, 1.2, 1.2, '#efe8da'); } // X
          box(12, -2, 6, 5, '#d8b850'); box(12, -2, 6, 1, '#f0d070'); box(15, -6, 6, 4, '#d8b850'); box(19, 0, 6, 4, '#c8a840'); // balyalar
          for (let i = 0; i < 6; i++) box(-24 + i * 3, -2, 1, 5, '#8a6a3a'); box(-24, -1, 17, 0.8, '#8a6a3a'); box(-24, 2, 17, 0.8, '#8a6a3a'); // çit
          break;
        }
        if (node.id === 'BOSTAN') { // Bostanlar: sebze sıraları, korkuluk, kulübe
          box(-20, 4, 40, 2, 'rgba(0,0,0,0.25)');
          for (let r = 0; r < 4; r++) { box(-20, -8 + r * 4, 26, 2, '#7a5a32'); for (let i = 0; i < 6; i++) box(-19 + i * 4.4, -9 + r * 4, 2, 1.6, r % 2 ? '#c8402e' : '#5a9a3a'); }
          box(10, -10, 10, 8, '#a8743e'); box(9, -13, 12, 3, '#6b4f2a'); box(13, -6, 3, 4, '#3b2a1e');                 // kulübe
          box(-2, -20, 1, 12, '#5a3a22'); box(-6, -17, 9, 1, '#5a3a22'); box(-3, -22, 3, 3, '#e8c39e'); box(-4, -23, 5, 1.5, '#c9a46a'); box(-4, -16, 5, 4, '#5a7aa8'); // korkuluk
          break;
        }
        if (node.id === 'HARMAN') { // Harman Yeri: yuvarlak harman, döven, saman yığınları
          box(-14, -6, 28, 12, '#c8b070'); box(-12, -8, 24, 2, '#c8b070'); box(-12, 6, 24, 2, '#c8b070');
          box(-8, -2, 10, 3, '#7a5a32'); box(-7, -3, 8, 1, '#5a3a22');                                               // döven
          box(12, -14, 8, 10, '#d8b850'); box(13, -16, 6, 2, '#d8b850'); box(14, -17, 4, 1, '#d8b850'); box(19, -10, 1, 6, '#b89838'); // yığın
          box(-22, -10, 7, 8, '#d8b850'); box(-21, -12, 5, 2, '#d8b850');
          break;
        }
        if (node.id === 'LSK8') { // (FAZ 11.9.2, kullanıcı) Kuyubaşı: su çekilen taş kuyu (çatılı, makaralı, kovalı)
          box(-10, 2, 20, 3, 'rgba(0,0,0,0.3)');
          box(-8, -6, 16, 8, '#8a847a'); box(-8, -6, 16, 1.5, '#b0aaa0');                       // taş bilezik
          for (const [x, y] of [[-6, -3], [-1, -3], [4, -3], [-4, 0], [1, 0]]) box(x, y, 3, 1, '#6e675c'); // taş araları
          box(-6, -7, 12, 1.5, '#1e2a34');                                                    // kuyunun ağzı (karanlık su)
          box(-8, -19, 1.6, 13, '#5a3a22'); box(6.4, -19, 1.6, 13, '#5a3a22');                // direkler
          box(-10, -22, 20, 2, '#8a4a2a'); box(-8, -24, 16, 2, '#a8573a'); box(-5, -25.5, 10, 1.5, '#8a4a2a'); // çatı
          box(-6.4, -16, 12.8, 1.2, '#7a5a32');                                               // makara mili
          box(7.6, -17, 1, 3, '#7a5a32'); box(8.6, -15, 2, 1, '#7a5a32');                     // kol
          box(-0.3, -15, 0.6, 7, '#c9b98a');                                                  // ip
          box(-2, -9, 4, 3, '#7a6a5a'); box(-2, -9, 4, 0.8, '#9a8a7a');                       // kova
          box(10, -2, 5, 3, '#7a6a5a'); box(10.5, -1.5, 4, 1, '#3a6a8a');                     // yanında dolu kova
          break;
        }
        box(-6, -6, 12, 12, '#6b6150');
        box(-5, -5, 10, 10, '#9a907c');
        box(-1, -10, 2, 10, '#5a3a22');
        box(-5, -11, 10, 3, '#c9a46a');
        break;
      case 'village':
        house(-5, 1, '#a8473a');
        house(6, -1, '#8a4a2a');
        break;
      case 'town':
        box(-14, -10, 28, 18, '#7a6a52');
        house(-7, 2, '#a8473a');
        house(0, -3, '#6b4f2a');
        house(7, 2, '#a8473a');
        break;
      case 'bigtown':
        box(-16, -12, 32, 22, '#5a5248');
        box(-16, -15, 4, 3, '#5a5248');
        box(12, -15, 4, 3, '#5a5248');
        house(-7, 2, '#a8473a');
        house(7, 2, '#a8473a');
        box(-3, -12, 6, 10, '#8a8478');
        box(-4, -15, 8, 3, '#a8473a');
        break;
      case 'end':
        if (node.id === 'LLLL25#') { // (FAZ 11.9) Urla Limanı: rıhtım, üç direkli büyük gemi "Mavi Martı"
          box(-40, 0, 40, 5, '#7a5030'); for (let i = -40; i < 0; i += 5) box(i, 5, 1.2, 5, '#4a2e14'); // rıhtım
          box(-36, -4, 3, 4, '#5a3818'); box(-8, -4, 3, 4, '#5a3818');                                 // babalar
          box(-86, 8, 52, 4, 'rgba(10,30,50,0.4)');                                                       // gölge
          box(-84, -2, 48, 10, '#5a3418'); box(-80, 8, 40, 3, '#3a2010'); box(-84, -2, 48, 2, '#8a5a2e'); // gövde
          for (let i = -78; i < -42; i += 8) box(i, 2, 3, 2, '#e8d890');                                   // lomboz
          box(-38, -6, 6, 6, '#6a4220');                                                                    // kıç
          for (const [mx, h] of [[-74, 40], [-60, 48], [-46, 36]]) {
            box(mx, -2 - h, 2, h, '#4a2e14');
            box(mx - 8, -h + 2, 18, 12, '#efe8da'); box(mx - 7, -h + 16, 16, 10, '#e2d9c6');                // yelkenler
          }
          box(-61, -56, 10, 4, '#3d7cc8'); box(-58, -55, 4, 2, '#f0f0f0');                                  // flama
          box(-1, -14, 2, 18, '#3b2a1e'); box(1, -14, 9, 6, '#c8553d');
          break;
        }
        if (node.id === 'RRRR25#') { // (FAZ 11.9.1) Gözetleme Kulesi: terk edilmiş açık hava gök gözlemevi / rüzgâr tapınağı
          box(-30, 4, 60, 4, 'rgba(0,0,0,0.3)');
          box(-28, -2, 56, 7, '#7a756b'); box(-28, -2, 56, 1.5, '#a29d92');                          // taş sahanlık
          for (const [x, h, broken] of [[-26, 30, 0], [-16, 36, 0], [-6, 22, 1], [6, 38, 0], [16, 26, 1], [24, 32, 0]]) {
            box(x - 2, -2 - h, 4, h, '#8e877a'); box(x + 1, -2 - h, 1, h, '#5e574c');                  // sütun
            if (broken) { box(x - 2, -4 - h, 2, 2, '#8e877a'); box(x + 3, 1, 3, 2, '#7a756b'); }      // kırık tepe, yerde parça
            else { box(x - 3, -4 - h, 6, 2, '#a29d92'); }
          }
          box(-26, -34, 50, 1.5, '#5e574c'); box(-26, -33, 22, 0.8, '#5e574c');                       // üst kiriş kalıntısı
          box(-3, -12, 6, 10, '#6e675c'); box(-4, -13, 8, 2, '#8e877a');                              // kürenin kaidesi
          break;
        }
        if (node.id === 'RRSS25#') { // (FAZ 11.9) Çepni Tepesi: Temel Gazi'nin taş kulübesi, bayrak direği
          box(-24, 2, 30, 4, 'rgba(0,0,0,0.3)');
          box(-22, -12, 22, 14, '#8a847a'); box(-24, -17, 26, 5, '#5a4a3e'); box(-24, -17, 26, 1.2, '#7a6a5a');
          box(-14, -6, 5, 8, '#3a2a1e'); box(-20, -9, 4, 4, '#f0d890'); box(-6, -9, 4, 4, '#f0d890');
          box(-4, -22, 3, 5, '#6a5a4a');                                                                    // baca
          box(4, -6, 6, 3, '#6a4a2a'); box(4, -9, 1, 3, '#6a4a2a'); box(9, -9, 1, 3, '#6a4a2a');           // tabure
          break;
        }
        if (node.id === 'RRRL25#') { // (FAZ 11.9) Ahlatçık: damları karlı köy evleri, kardan adam, çeşme
          const ev = (ox, oy) => {
            box(ox - 6, oy + 4, 13, 1.5, 'rgba(40,50,70,0.25)');
            box(ox - 5, oy - 4, 10, 8, '#a89070'); box(ox + 3, oy - 4, 2, 8, '#887050');
            box(ox - 6.5, oy - 8, 13, 4, '#6a4a3a'); box(ox - 7, oy - 9.5, 14, 2.2, '#f4f7fb');            // karlı dam
            box(ox - 1, oy, 2, 4, '#3a2a1e'); box(ox - 4, oy - 2, 2, 2, '#f0d890');
          };
          for (const [ox, oy] of [[-30, -16], [-14, -26], [16, -24], [30, -10], [-34, 6]]) ev(ox, oy);
          box(14, 2, 8, 7, '#ffffff'); box(15, -5, 6, 7, '#ffffff'); box(16, -7, 4, 2, '#2a2a2a'); box(15, -5, 6, 1, '#2a2a2a'); // kardan adam
          box(17, -3, 1, 1, '#111'); box(19, -3, 1, 1, '#111'); box(18, -1, 2, 1, '#e8742a'); box(14, 0, 8, 1.2, '#c8402e');
          box(12, 3, 3, 0.8, '#5a3a22'); box(21, 3, 3, 0.8, '#5a3a22');
          box(-1, -14, 2, 18, '#3b2a1e'); box(1, -14, 9, 6, '#c8553d');
          break;
        }
        box(-8, 2, 16, 4, '#e8c95a');
        box(-1, -14, 2, 18, '#3b2a1e');
        box(1, -14, 9, 6, '#c8553d');
        box(3, -12, 2, 2, '#efe3cc');
        break;
      default:
        box(-4, -4, 8, 8, '#9a907c');
    }
    if (z > 0.28) this.#label(ctx, node.name, { x: p.x, y: p.y + 14 * s }, node.kind === 'end' ? 14 : 12, COLORS.label);
  }

  // Köy / kasaba / Büyük Kasaba / özel mekân: düzensiz zemin, sokak çevresinde kümelenen evler (merkeze yakın olan büyük),
  // ortada o yere özgü bir yapı (değirmen, han, köprü, kale...). Çizim kural bilmez; yalnız map.json düğümünü okur.
  #drawSettlement(ctx, node, p, z) {
    const cfg = SETTLEMENT[node.kind];
    const wpt = this.#layout.pointOf(node.id); // dünya konumu (baca dumanı için)
    if (this.#ambient && ['village', 'town'].includes(node.kind) && wpt) this.#ambient.village.push({ x: wpt.x, y: wpt.y, k: [...node.id].reduce((a, c) => a + c.charCodeAt(0), 0) });
    const s = Math.max(1, 2.2 * z); // bir "piksel"
    const salt = [...node.id].reduce((a, c) => a + c.charCodeAt(0), 0);
    const icon = SETTLEMENT_ICON[node.id];
    const box = (x, y, w, h, color) => {
      ctx.fillStyle = color;
      ctx.fillRect(Math.round(p.x + x * s), Math.round(p.y + y * s), Math.max(1, Math.ceil(w * s)), Math.max(1, Math.ceil(h * s)));
    };
    const ruined = node.kind === 'landmark';
    const roofs = node.region === 'R' ? ['#6b6258', '#7a5a42', '#5a4a3e'] : ['#a8473a', '#8a4a2a', '#6b4f2a', '#9a5a3a', '#7a3a2e'];
    const walls = node.region === 'R' ? ['#9a9488', '#8a847a', '#a8a090'] : ['#c9a46a', '#d6b47e', '#bfa070'];
    const bigColors = ['#c8553d', '#3d7ac8', '#d9b03a', '#5a9a4a', '#9a4ab0'];
    const house = (cx, cy, f, k) => {
      const w = Math.max(4, Math.round(7 * f)), h = Math.max(3, Math.round(5 * f)), roofH = Math.max(2, Math.round(3 * f));
      box(cx - w / 2 + 1, cy - h / 2 + 1, w + 1, h, 'rgba(0,0,0,0.35)');
      const wall = ruined ? '#6a665e' : walls[k % walls.length];
      box(cx - w / 2, cy - h / 2, w, h, wall);
      box(cx + w / 2 - Math.max(1, w * 0.22), cy - h / 2, Math.max(1, w * 0.22), h, 'rgba(0,0,0,0.22)'); // yan duvar (derinlik)
      if (!ruined) {
        const roof = (cfg.castle || cfg.city) && f > 1.1 ? bigColors[k % bigColors.length] : roofs[k % roofs.length];
        box(cx - w / 2 - 1, cy - h / 2 - roofH, w + 2, roofH, roof);
        box(cx - w / 2 - 1, cy - h / 2 - roofH, w + 2, Math.max(0.6, roofH * 0.35), 'rgba(255,255,255,0.18)'); // çatının ışık alan yüzü
        box(cx - w / 2 - 1, cy - h / 2 - 0.6, w + 2, 0.6, 'rgba(0,0,0,0.3)'); // saçak gölgesi
        if (this.#ambient && wpt && k % 2 === 1 && this.#ambient.windows.length < 400) this.#ambient.windows.push({ x: wpt.x + (cx - w / 4) * 2.2, y: wpt.y + cy * 2.2 });
        if (k % 3 === 0 && f > 0.8) {
          box(cx + w / 2 - 2.5, cy - h / 2 - roofH - 1.5, 1.5, 2, '#5a4a3e'); // baca
          if (this.#ambient && wpt && this.#ambient.smoke.length < 120) this.#ambient.smoke.push({ x: wpt.x + (cx + w / 2 - 1.75) * 2.2, y: wpt.y + (cy - h / 2 - roofH - 1.5) * 2.2, k: k + salt });
        }
        box(cx - 0.75, cy + h / 2 - 2.5, 1.5, 2.5, '#3b2a1e');
        if (f > 1.2) { box(cx - w / 2 + 1, cy - h / 2 + 1, 1.5, 1.5, '#f0d890'); box(cx + w / 2 - 2.5, cy - h / 2 + 1, 1.5, 1.5, '#f0d890'); }
      } else {
        box(cx - w / 2, cy - h / 2 - 1, 2, 1, '#4a463e'); box(cx + w / 2 - 3, cy - h / 2 - 2, 3, 2, '#4a463e'); // çökmüş dam
      }
    };
    // Düzensiz zemin: birkaç üst üste daire (yuvarlak leke yerine)
    ctx.fillStyle = ruined ? 'rgba(70, 66, 58, 0.55)' : 'rgba(120, 100, 70, 0.5)';
    for (let i = 0; i < 6; i++) {
      const a = noise(i, salt) * Math.PI * 2, r = cfg.spread * 0.35 * noise(i + 7, salt);
      ctx.beginPath();
      ctx.arc(p.x + Math.cos(a) * r * s, p.y + Math.sin(a) * r * s, cfg.spread * (0.55 + 0.25 * noise(i + 3, salt)) * s, 0, Math.PI * 2);
      ctx.fill();
    }
    // Sokaklar: merkezden 3-4 yöne açık renkli şeritler; evler bunların iki yanına dizilir
    const streets = cfg.castle ? 5 : 3 + (salt % 2);
    const dirs = Array.from({ length: streets }, (_, i) => (i / streets) * Math.PI * 2 + noise(i, salt) * 0.6);
    ctx.strokeStyle = 'rgba(190, 165, 120, 0.5)';
    ctx.lineWidth = Math.max(1, 3 * s);
    for (const d of dirs) {
      ctx.beginPath(); ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x + Math.cos(d) * cfg.spread * 0.95 * s, p.y + Math.sin(d) * cfg.spread * 0.95 * s);
      ctx.stroke();
    }
    // Evler: sokak boyunca iki yanda, merkeze yakın olan büyük
    for (let k = 0; k < cfg.houses; k++) {
      const d = dirs[k % streets] + (k % 2 ? 0.28 : -0.28) + (noise(k, salt) - 0.5) * 0.2;
      const t = 0.3 + 0.65 * noise(k + 11, salt);
      const r = cfg.spread * t;
      const f = 0.75 + 0.75 * (1 - t) * (cfg.castle ? 1.2 : 1);
      house(Math.cos(d) * r, Math.sin(d) * r, f, k + salt);
    }
    // Surlar (Büyük Kasaba)
    if (cfg.castle) {
      ctx.strokeStyle = '#5a5248'; ctx.lineWidth = Math.max(2, 3 * s);
      ctx.beginPath(); ctx.arc(p.x, p.y, cfg.spread * 1.08 * s, 0, Math.PI * 2); ctx.stroke();
      for (let a = 0; a < 10; a++) {
        const ang = (a / 10) * Math.PI * 2 + 0.2;
        const tx = Math.cos(ang) * cfg.spread * 1.08, ty = Math.sin(ang) * cfg.spread * 1.08;
        box(tx - 3, ty - 3, 6, 6, '#6b6258');
      }
    }
    this.#drawLandmarkIcon(ctx, icon, box);
    if (node.id === 'LLL20') {
      // Şile (kullanıcı, 2026-12-06): birkaç ev daha ve üç hayvan (koyun, inek, kedi)
      for (let k = 0; k < 5; k++) house(-30 + k * 13, 22 + (k % 2) * 6, 0.9, k + 3);
      box(26, -14, 7, 4, '#efe3cc'); box(32, -15, 2, 3, '#3b2a1e'); box(27, -10, 1, 2, '#3b2a1e'); box(31, -10, 1, 2, '#3b2a1e');      // koyun
      box(-38, -6, 9, 5, '#f4f0e6'); box(-36, -5, 3, 2, '#3b2a1e'); box(-31, -4, 2, 2, '#3b2a1e'); box(-40, -7, 2, 3, '#f4f0e6');       // inek
      box(-38, -1, 1, 2, '#3b2a1e'); box(-31, -1, 1, 2, '#3b2a1e');
      box(20, 10, 3, 2, '#d98a3a'); box(22, 8, 2, 2, '#d98a3a'); box(22, 7, 0.7, 1, '#d98a3a'); box(23.3, 7, 0.7, 1, '#d98a3a');       // kedi
    }
    if (z > 0.2) this.#label(ctx, node.name, { x: p.x, y: p.y + (cfg.spread + 8) * s }, node.kind === 'bigtown' ? 14 : 12, ruined ? '#c9c0b0' : COLORS.label);
  }

  // Mibo (Harita 2.3): açılmış sokakların çevresi tek parça şehir zemini; içi ev blokları, ağaçlar, küçük meydanlar.
  // Evler yolların (kutuların) üstüne binmez. Konumlar bir kez hesaplanır (açılan sokak kümesine göre önbellek).
  #cityCache = new Map();

  #cityPlan(streets) {
    const key = streets.map((st) => st.key).sort().join('|');
    if (this.#cityCache.has(key)) return this.#cityCache.get(key);
    const pts = streets.flatMap((st) => st.samples.filter((_, i) => i % 4 === 0));
    // Dışbükey zarf + dışa doğru genişletme
    const sorted = [...pts].sort((p, q) => p.x - q.x || p.y - q.y);
    const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
    const half = (list) => { const h = []; for (const p of list) { while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop(); h.push(p); } h.pop(); return h; };
    let hull = [...half(sorted), ...half([...sorted].reverse())];
    const c = hull.reduce((acc, p) => ({ x: acc.x + p.x / hull.length, y: acc.y + p.y / hull.length }), { x: 0, y: 0 });
    hull = hull.map((p) => { const d = Math.hypot(p.x - c.x, p.y - c.y) || 1; return { x: p.x + (p.x - c.x) / d * 60, y: p.y + (p.y - c.y) / d * 60 }; });
    const inside = (p) => { let ins = false; for (let i = 0, j = hull.length - 1; i < hull.length; j = i++) { const a = hull[i], b = hull[j]; if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) ins = !ins; } return ins; };
    const xs = hull.map((p) => p.x), ys = hull.map((p) => p.y);
    const box = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    // Yakındaki bütün yol noktaları (evler yola binmesin) ve yerleşim merkezleri (kendi çizimleri var)
    const roadPts = this.#graph.allRoads().flatMap((r) => this.#layout.roadSamples(r.code))
      .filter((p) => p.x > box.x0 - 40 && p.x < box.x1 + 40 && p.y > box.y0 - 40 && p.y < box.y1 + 40);
    const centers = this.#graph.allNodeIds().map((id) => ({ node: this.#graph.getNode(id), p: this.#layout.pointOf(id) }))
      .filter(({ node }) => SETTLEMENT[node.kind]).map(({ node, p }) => ({ p, r: (SETTLEMENT[node.kind].spread ?? 40) + 18 }));
    // (FAZ 12, kullanıcı) Parseller Camii: kavşağın (LLS12) altında tek minareli cami; o arsaya ev konmaz
    const mp = this.#graph.getNode('LLS12') ? this.#layout.pointOf('LLS12') : null;
    const mosque = mp ? { x: mp.x + MOSQUE.dx, y: mp.y + MOSQUE.dy } : null;
    const onMosque = (p) => mosque && Math.abs(p.x - mosque.x) < MOSQUE.clearX && p.y > mosque.y - MOSQUE.clearUp && p.y < mosque.y + MOSQUE.clearDown;
    const houses = [];
    const step = 26;
    let k = 0;
    for (let y = box.y0; y <= box.y1; y += step) {
      for (let x = box.x0; x <= box.x1; x += step) {
        k++;
        const jx = (noise(k, 11) - 0.5) * 10, jy = (noise(k, 12) - 0.5) * 8;
        const p = { x: x + jx + ((y / step) % 2 ? step / 2 : 0), y: y + jy };
        if (!inside(p)) continue;
        if (onMosque(p)) continue;
        if (centers.some((cc) => Math.hypot(cc.p.x - p.x, cc.p.y - p.y) < cc.r)) continue;
        let near = Infinity;
        for (const q of roadPts) { const d = Math.abs(q.x - p.x) + Math.abs(q.y - p.y); if (d < near) near = d; if (near < 24) break; }
        if (near < 24) continue;
        const r = noise(k, 21);
        if (r < 0.07) continue;                                   // avlu / boş arsa
        // Yola yakın evler büyük ve renkli (çarşı sırası), içeridekiler küçük
        houses.push({ x: p.x, y: p.y, tree: r < 0.17, f: near < 46 ? 1.15 + 0.3 * noise(k, 3) : 0.8 + 0.25 * noise(k, 4), k });
      }
    }
    const plan = { hull, houses, mosque: mosque && inside(mosque) ? mosque : null };
    this.#cityCache.set(key, plan);
    return plan;
  }

  #drawCity(ctx, roads, partials, S, z) {
    const streets = [
      ...roads.filter((r) => r.street).map((r) => ({ key: r.code, samples: this.#layout.roadSamples(r.code) })),
      ...partials.filter((p) => p.road.street).map((p) => ({ key: p.road.code + p.from, samples: p.samples }))
    ];
    if (!streets.length) return;
    const plan = this.#cityPlan(streets);
    // Şehir zemini: yumuşak kenarlı tek parça
    const hull = plan.hull.map(S);
    ctx.fillStyle = 'rgb(88, 76, 60)';
    ctx.strokeStyle = 'rgb(88, 76, 60)';
    ctx.lineWidth = Math.max(4, 50 * z);
    ctx.beginPath(); hull.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath();
    ctx.fill(); ctx.stroke();
    // Caddeler: açık renkli taş şerit
    ctx.strokeStyle = 'rgba(160, 140, 105, 0.45)';
    ctx.lineWidth = Math.max(3, 46 * z);
    for (const st of streets) this.#strokePath(ctx, st.samples.map(S));
    if (z < 0.14) return;

    const s = Math.max(1, 2.2 * z);
    const walls = ['#c9a46a', '#d6b47e', '#bfa070', '#b8a890', '#d0c0a0'];
    const roofs = ['#a8473a', '#8a4a2a', '#6b4f2a', '#9a5a3a', '#7a3a2e'];
    const bright = ['#c8553d', '#3d7ac8', '#d9b03a', '#5a9a4a', '#9a4ab0'];
    for (const h of plan.houses) {
      const c = S(h);
      if (h.tree) {
        ctx.fillStyle = '#4a2a1a'; ctx.fillRect(c.x - s, c.y, 2 * s, 3 * s);
        ctx.fillStyle = '#2f6a34'; ctx.fillRect(c.x - 3 * s, c.y - 4 * s, 6 * s, 5 * s);
        continue;
      }
      const w = Math.round(8 * h.f) * s, hh = Math.round(5 * h.f) * s, rh = Math.max(2, Math.round(3 * h.f)) * s;
      const x = Math.round(c.x - w / 2), y = Math.round(c.y - hh / 2);
      ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(x + s, y + s, w, hh);
      ctx.fillStyle = walls[h.k % walls.length]; ctx.fillRect(x, y, w, hh);
      ctx.fillStyle = h.f > 1.1 ? bright[h.k % bright.length] : roofs[h.k % roofs.length];
      ctx.fillRect(x - s, y - rh, w + 2 * s, rh);
      ctx.fillStyle = '#3b2a1e'; ctx.fillRect(Math.round(c.x - 0.75 * s), y + hh - 2.5 * s, Math.ceil(1.5 * s), Math.ceil(2.5 * s));
      if (h.f > 1.1) { ctx.fillStyle = '#f0d890'; ctx.fillRect(x + s, y + s, Math.ceil(1.5 * s), Math.ceil(1.5 * s)); }
    }
    if (plan.mosque) this.#drawMosque(ctx, S(plan.mosque), s * MOSQUE.scale);
  }

  // (FAZ 12, kullanıcı) Parseller Camii: avlu duvarı, kubbeli harim, tek minare (şerefe, kurşun külah, alem)
  #drawMosque(ctx, c, s) {
    const box = (x, y, w, h, col) => { ctx.fillStyle = col; ctx.fillRect(Math.round(c.x + x * s), Math.round(c.y + y * s), Math.ceil(w * s), Math.ceil(h * s)); };
    const stone = '#e6dcc6', stoneD = '#c9bca0', stoneDD = '#a89a7e', lead = '#7d8a96', leadL = '#a3b0bc', gold = '#e8c860';
    box(-24, -1, 50, 4, 'rgba(0,0,0,0.35)');                                             // gölge
    box(-23, -6, 46, 6, '#8e8270'); box(-23, -6, 46, 1, '#b0a48c');                       // avlu duvarı
    for (let i = -21; i < 22; i += 6) box(i, -5, 3, 3, '#4a3a2a');                        // duvar pencereleri
    box(-3, -5, 6, 5, '#3b2a1e'); box(-4, -7, 8, 2, stoneDD);                              // avlu kapısı
    box(-17, -15, 30, 10, stone); box(-17, -15, 30, 1, '#f4ecd8'); box(9, -15, 4, 10, stoneD); // harim
    for (const x of [-14, -9, -4, 1, 6]) { box(x, -12, 2, 4, '#3a4a5a'); box(x, -13, 2, 1, stoneDD); } // pencereler
    box(-18, -17, 32, 2, stoneDD);                                                         // saçak
    box(-15, -20, 7, 3, lead); box(5, -20, 7, 3, lead);                                    // yarım kubbeler
    box(-15, -20, 7, 1, leadL); box(5, -20, 7, 1, leadL);
    box(-9, -21, 18, 4, stoneD);                                                           // kasnak
    for (const [w, y] of [[16, -24], [14, -26], [12, -28], [9, -29.5], [5, -30.5]]) box(-w / 2, y, w, 3, lead); // ana kubbe
    box(-6, -27, 3, 2, leadL); box(-4, -29, 2, 1.5, leadL);
    box(-0.5, -33.5, 1, 3, gold); box(-1.5, -35, 3, 1.5, gold);                           // alem
    const mx = 17;                                                                          // tek minare (sağda)
    box(mx - 0.5, -6, 5, 6, stoneDD);                                                      // kaide
    box(mx, -36, 4, 30, stone); box(mx + 3, -36, 1, 30, stoneD);                           // gövde
    for (let y = -33; y < -8; y += 5) box(mx + 1.5, y, 1, 2, '#3a4a5a');                   // mazgal pencereler
    box(mx - 1.2, -38, 6.4, 2, stoneDD); box(mx - 1.2, -38.5, 6.4, 0.6, '#f4ecd8');        // şerefe
    box(mx + 0.4, -43, 3.2, 5, stone); box(mx + 2.6, -43, 1, 5, stoneD);                   // petek
    for (const [w, y] of [[4, -45], [3, -47], [2, -49], [1, -51]]) box(mx + 2 - w / 2, y, w, 2, lead); // külah
    box(mx + 1.6, -53.5, 0.8, 2.5, gold); box(mx + 1, -54.5, 2, 1, gold);                  // alem
  }

  // ---- Göl ve orman (Harita 2.5): kullanıcının çizdiği alanlar; ileride daha iyi piksellenecek ----
  #decorCache = new Map();

  #decorPlan(area) {
    if (this.#decorCache.has(area.ad)) return this.#decorCache.get(area.ad);
    const { worldScale, margin } = GameConfig.map;
    // Alan: ya elle verilmiş noktalar ya da onu çevreleyen yolların halkası (düğüm sırası; aradaki yolların eğrileri birleşir)
    const poly = area.halka ? this.#ringPolygon(area.halka)
      : area.nokta.map(([x, y]) => ({ x: x * worldScale + margin, y: y * worldScale + margin }));
    const inside = (p) => { let ins = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) ins = !ins; } return ins; };
    const xs = poly.map((p) => p.x), ys = poly.map((p) => p.y);
    const box = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    const roadPts = this.#graph.allRoads().flatMap((r) => this.#layout.roadSamples(r.code))
      .filter((p) => p.x > box.x0 - 80 && p.x < box.x1 + 80 && p.y > box.y0 - 80 && p.y < box.y1 + 80);
    const spots = [];
    const step = area.tur === 'orman' ? 38 : 46;
    let k = 0;
    for (let y = box.y0; y <= box.y1; y += step) {
      for (let x = box.x0; x <= box.x1; x += step) {
        k++;
        const p = { x: x + (noise(k, 31) - 0.5) * step * 0.7, y: y + (noise(k, 32) - 0.5) * step * 0.7 };
        if (!inside(p)) continue;
        if (roadPts.some((q) => Math.abs(q.x - p.x) + Math.abs(q.y - p.y) < 70)) continue;
        spots.push({ ...p, k, f: 0.8 + 0.6 * noise(k, 33) });
      }
    }
    const plan = { poly, spots };
    this.#decorCache.set(area.ad, plan);
    return plan;
  }

  // Düğüm halkası → çokgen: her ardışık iki düğümü bağlayan yolun eğrisi, doğru yönde
  #ringPolygon(ids) {
    const pts = [];
    for (let i = 0; i < ids.length; i++) {
      const a = ids[i], b = ids[(i + 1) % ids.length];
      const code = this.#graph.roadsAt(a).find((c) => { const r = this.#graph.getRoad(c); return (r.from === a && r.to === b) || (r.from === b && r.to === a); });
      if (!code) { pts.push(this.#layout.pointOf(a)); continue; }
      const road = this.#graph.getRoad(code);
      const smp = this.#layout.roadSamples(code);
      pts.push(...(road.from === a ? smp : [...smp].reverse()));
    }
    return pts;
  }

  #drawDecorAreas(ctx, fog, S, z, time) {
    const s = Math.max(1, 2.2 * z);
    for (const area of this.#graph.decor ?? []) {
      if (!(area.gorunur ?? []).some((id) => fog.nodes.includes(id))) continue;
      const plan = this.#decorPlan(area);
      const poly = plan.poly.map(S);
      const path = () => { ctx.beginPath(); poly.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath(); };
      ctx.lineJoin = 'round';
      if (area.tur === 'deniz') {
        path(); ctx.fillStyle = '#244c70'; ctx.strokeStyle = '#d9c99a'; ctx.lineWidth = Math.max(3, 22 * z); ctx.stroke(); ctx.fill();
        if (z < 0.15 || time === null) continue;
        for (const w of plan.spots) {
          const c = S({ x: w.x + Math.sin(time / 1100 + w.k) * 10, y: w.y });
          ctx.fillStyle = 'rgba(220,235,245,0.6)';
          ctx.fillRect(c.x, c.y, 6 * s * w.f, Math.max(1, s)); ctx.fillRect(c.x + 3 * s, c.y - s, 4 * s * w.f, Math.max(1, s));
        }
      } else if (area.tur === 'gol') {
        path(); ctx.fillStyle = '#c9b98a'; ctx.strokeStyle = '#c9b98a'; ctx.lineWidth = Math.max(4, 40 * z); ctx.stroke(); ctx.fill(); // kıyı
        path(); ctx.fillStyle = '#2f5f86'; ctx.strokeStyle = '#3a6f98'; ctx.lineWidth = Math.max(2, 18 * z); ctx.fill(); ctx.stroke();
        if (z < 0.15 || time === null) continue;
        for (const w of plan.spots) {
          const c = S({ x: w.x + Math.sin(time / 1400 + w.k) * 8, y: w.y });
          ctx.fillStyle = w.k % 3 ? 'rgba(200,225,240,0.55)' : 'rgba(255,255,255,0.75)';
          ctx.fillRect(c.x, c.y, 5 * s * w.f, Math.max(1, s));
          ctx.fillRect(c.x + 2 * s, c.y - s, 3 * s * w.f, Math.max(1, s));
        }
      } else if (area.tur === 'orman') {
        path(); ctx.fillStyle = '#1c3520'; ctx.strokeStyle = '#1c3520'; ctx.lineWidth = Math.max(4, 50 * z); ctx.stroke(); ctx.fill();
        if (z < 0.15) continue;
        const greens = ['#2a5a2e', '#22502a', '#336b36', '#2e6232'];
        for (const t of [...plan.spots].sort((a, b) => a.y - b.y)) {
          const c = S(t);
          const u = s * 1.7 * t.f; // koca ağaç
          ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(c.x - 5 * u, c.y + 1 * u, 10 * u, 2 * u);
          ctx.fillStyle = '#4a2a1a'; ctx.fillRect(c.x - 1.2 * u, c.y - 3 * u, 2.4 * u, 5 * u);
          ctx.fillStyle = greens[t.k % greens.length];
          ctx.fillRect(c.x - 6 * u, c.y - 7 * u, 12 * u, 5 * u);
          ctx.fillRect(c.x - 4.5 * u, c.y - 11 * u, 9 * u, 4.5 * u);
          ctx.fillRect(c.x - 2.5 * u, c.y - 14 * u, 5 * u, 3.5 * u);
          ctx.fillStyle = 'rgba(255,255,255,0.08)'; ctx.fillRect(c.x - 4 * u, c.y - 11 * u, 3 * u, 2 * u);
        }
      }
    }
  }

  // ---- Mibo'da sabit, uzun bir halkada dönen üç atlı araba (kullanıcı isteği; yalnız çizim) ----
  #carriageRoute = null;

  #carriageLoop() {
    if (this.#carriageRoute !== null) return this.#carriageRoute;
    // Şehrin çevre sokakları: Değirmen → Parseller Camii → Çarşı → Ahırkapı → Ormankapı → Kuyubaşı → Değirmen
    const legs = [['LLS', 'LL20'], ['LLSF', 'LLS12'], ['SSR', 'SS20'], ['SRS', 'SR20'], ['LSKO', 'SSS20'], ['LSK', 'LSK8']];
    const pts = [];
    for (const [code, from] of legs) {
      const road = this.#graph.getRoad(code);
      if (!road) { this.#carriageRoute = []; return this.#carriageRoute; }
      const smp = this.#layout.roadSamples(code);
      const seq = road.from === from ? smp : [...smp].reverse();
      for (const p of seq) pts.push({ x: p.x, y: p.y, code });
    }
    let total = 0;
    const cum = pts.map((p, i) => (total += i ? Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) : 0));
    this.#carriageRoute = pts.length ? { pts, cum, total } : [];
    return this.#carriageRoute;
  }

  // ---- Haritanın tamamında, bütün köy ve kasabalar arasında dolaşan iki atlı (kullanıcı isteği; yalnız çizim) ----
  #riderRoute = null;

  #riderLoop() {
    if (this.#riderRoute) return this.#riderRoute;
    const g = this.#graph;
    const towns = g.allNodeIds().filter((id) => ['village', 'town', 'bigtown'].includes(g.getNode(id).kind) && !g.getNode(id).sehir);
    towns.push('SS20'); // Mibo'ya da uğrar
    // En yakın komşu sırası, aralar en kısa yolla (Dijkstra, kutu sayısı)
    const shortest = (from, to) => {
      const dist = new Map([[from, 0]]), prev = new Map(), queue = [from];
      while (queue.length) {
        queue.sort((x, y) => dist.get(x) - dist.get(y));
        const n = queue.shift();
        if (n === to) break;
        for (const e of g.exitsFrom(n)) {
          const t = g.canonicalId(e.toward), d = dist.get(n) + Math.max(1, g.getRoad(e.code).steps);
          if (!dist.has(t) || d < dist.get(t)) { dist.set(t, d); prev.set(t, { n, code: e.code }); queue.push(t); }
        }
      }
      const legs = [];
      for (let c = to; prev.has(c); c = prev.get(c).n) legs.unshift({ code: prev.get(c).code, from: prev.get(c).n });
      return legs;
    };
    const order = [towns.shift()];
    while (towns.length) {
      const last = order[order.length - 1];
      towns.sort((x, y) => shortest(last, x).length - shortest(last, y).length);
      order.push(towns.shift());
    }
    const pts = [];
    for (let i = 0; i < order.length; i++) {
      for (const leg of shortest(order[i], order[(i + 1) % order.length])) {
        const road = g.getRoad(leg.code);
        if (!road.steps) continue;
        const smp = this.#layout.roadSamples(leg.code);
        for (const p of (road.from === leg.from ? smp : [...smp].reverse())) pts.push({ x: p.x, y: p.y, code: leg.code });
      }
    }
    let total = 0;
    const cum = pts.map((p, i) => (total += i ? Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) : 0));
    this.#riderRoute = { pts, cum, total };
    return this.#riderRoute;
  }

  #drawRiders(ctx, fog, S, z, time) {
    const route = this.#riderLoop();
    if (!route.pts.length || z < 0.15) return;
    const s = Math.max(1, 3 * z);
    for (let n = 0; n < 2; n++) {
      const speed = 70;
      const raw = (time / 1000) * speed + n * route.total / 2;
      const d = n ? route.total - (raw % route.total) : raw % route.total; // ikincisi ters yönde
      let lo = 0, hi = route.cum.length - 1;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (route.cum[mid] < d) lo = mid + 1; else hi = mid; }
      const i = Math.max(1, lo);
      const a = route.pts[i - 1], b = route.pts[i];
      if (!fog.roads.includes(b.code)) continue;
      const k = (d - route.cum[i - 1]) / Math.max(1, route.cum[i] - route.cum[i - 1]);
      const c = S({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k - 16 });
      const dir = (n ? a.x - b.x : b.x - a.x) >= 0 ? 1 : -1;
      const bob = Math.sin(time / 90 + n * 2) * 0.8;
      const X = (x) => c.x + dir * x * s;
      const box = (x, y, w, h, color) => { ctx.fillStyle = color; ctx.fillRect(Math.min(X(x), X(x + w)), c.y + (y + bob) * s, Math.abs(w * s), h * s); };
      box(-5, 5 - bob, 12, 2, 'rgba(0,0,0,0.35)');
      box(-5, -3, 10, 4, n ? '#efe3cc' : '#3a2a1e');                 // at
      box(4, -6, 3, 4, n ? '#efe3cc' : '#3a2a1e'); box(6, -5, 2, 2, '#222');
      box(-4, 1, 1, 4, '#2a1e14'); box(3, 1, 1, 4, '#2a1e14');
      box(-6, -3, 1, 3, n ? '#c9b98a' : '#1a1410');                 // kuyruk
      box(-2, -8, 3, 5, n ? '#3d7ac8' : '#c8553d');                 // binici
      box(-2, -10, 3, 2, '#e8c39e'); box(-3, -11, 5, 1, '#3b2a1e');   // baş, şapka
    }
  }

  #drawCarriages(ctx, fog, S, z, time) {
    const route = this.#carriageLoop();
    if (!route.pts || z < 0.2) return;
    const s = Math.max(1, 3 * z);
    const speed = 45; // dünya birimi / saniye
    for (let n = 0; n < 3; n++) {
      const d = ((time / 1000) * speed + (n * route.total) / 3) % route.total;
      let i = route.cum.findIndex((c) => c >= d);
      if (i < 1) i = 1;
      const a = route.pts[i - 1], b = route.pts[i];
      if (!fog.roads.includes(b.code)) continue; // sisteki sokakta görünmez
      const k = (d - route.cum[i - 1]) / Math.max(1, route.cum[i] - route.cum[i - 1]);
      const c = S({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k - 18 });
      const dir = b.x >= a.x ? 1 : -1;
      const bob = Math.sin(time / 120 + n) * 0.6 * s;
      const X = (x) => c.x + dir * x * s;
      const box = (x, y, w, h, color) => { ctx.fillStyle = color; ctx.fillRect(Math.min(X(x), X(x + w)), c.y + y * s, Math.abs(w * s), h * s); };
      // gölge, araba, tekerlekler
      box(-10, 4, 20, 2, 'rgba(0,0,0,0.35)');
      box(-10, -5, 10, 6, '#8a5a32'); box(-11, -7, 12, 2, ['#c8553d', '#3d7ac8', '#d9b03a'][n]);
      box(-9, 1, 3, 3, '#2a1e14'); box(-4, 1, 3, 3, '#2a1e14');
      box(0, -2, 4, 1, '#5a3a22'); // ok
      // at
      ctx.save(); ctx.translate(0, bob);
      box(3, -5, 7, 4, '#6b4226'); box(9, -8, 3, 4, '#6b4226'); box(11, -7, 2, 2, '#4a2a1a');
      box(3, -1, 1, 4, '#4a2a1a'); box(8, -1, 1, 4, '#4a2a1a');
      ctx.restore();
      // arabacı
      box(-4, -11, 3, 4, '#efe3cc'); box(-4, -13, 3, 2, '#e8c39e');
    }
  }

  // İç sokaklarda ve Meydan çevresinde gezinen insanlar: yürüyen, duran, sohbet eden küçük piksel figürler
  #drawCrowd(ctx, roads, partials, nodes, S, z, time) {
    if (z < 0.25) return;
    const s = Math.max(1, 1.8 * z);
    const clothes = ['#c8553d', '#3d7ac8', '#d9b03a', '#5a9a4a', '#9a4ab0', '#8a4a2a', '#efe3cc', '#4a4a5a'];
    const skins = ['#e8c39e', '#c99a6e', '#a8744a'];
    const person = (p, k, sway) => {
      const x = Math.round(p.x), y = Math.round(p.y - Math.abs(sway) * 0.4 * s);
      ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(x - 2 * s, y + 3 * s, 4 * s, 1.2 * s);
      ctx.fillStyle = clothes[k % clothes.length]; ctx.fillRect(x - 1.5 * s, y - 2 * s, 3 * s, 5 * s);
      ctx.fillStyle = skins[k % skins.length]; ctx.fillRect(x - 1.2 * s, y - 4.6 * s, 2.4 * s, 2.4 * s);
      if (k % 4 === 0) { ctx.fillStyle = '#5a3a22'; ctx.fillRect(x - 1.5 * s, y - 5.2 * s, 3 * s, 1 * s); } // şapka
    };
    const lists = [
      ...roads.filter((r) => r.inner).map((r) => ({ key: r.code, samples: this.#layout.roadSamples(r.code) })),
      ...partials.filter((p) => p.road.inner).map((p) => ({ key: p.road.code + p.from, samples: p.samples }))
    ];
    for (const st of lists) {
      const smp = st.samples;
      const salt = [...st.key].reduce((a, ch) => a * 5 + ch.charCodeAt(0), 7) % 7919;
      for (let i = 4, k = 0; i < smp.length - 2; i += 3, k++) {
        if (noise(k, salt) < 0.35) continue;
        const a = smp[i - 2], b = smp[i + 2];
        const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        const tx = (b.x - a.x) / len, ty = (b.y - a.y) / len;
        const side = noise(k, salt + 1) < 0.5 ? -1 : 1;
        const off = side * (12 + 12 * noise(k, salt + 2));
        const walking = noise(k, salt + 3) > 0.4;
        const phase = time / 900 + k * 1.7;
        const along = walking ? Math.sin(phase) * 14 : 0;
        const p = { x: smp[i].x - ty * off + tx * along, y: smp[i].y + tx * off + ty * along };
        person(S(p), k + salt, walking ? Math.sin(phase * 6) * 2 : 0);
      }
    }
    // Meydan: çeşmenin çevresinde toplanan kalabalık
    for (const node of nodes) {
      if (node.kind !== 'bigtown' || !node.sehir) continue;
      const c = this.#layout.pointOf(node.id);
      const n = node.id === 'MEYDAN' ? 18 : 7;
      const salt = [...node.id].reduce((a, ch) => a + ch.charCodeAt(0), 0);
      for (let k = 0; k < n; k++) {
        const ang = noise(k, salt) * Math.PI * 2 + Math.sin(time / 4000 + k) * 0.15;
        const r = (node.id === 'MEYDAN' ? 46 : 64) + 26 * noise(k, salt + 4);
        person(S({ x: c.x + Math.cos(ang) * r, y: c.y + Math.sin(ang) * r * 0.7 }), k + salt, 0);
      }
    }
  }

  // Şehrin adı (MIBO KASABASI): mahallelerin ortasında, Meydan'ın biraz üstünde (Meydan'ın kendi adı altta kalır)
  #drawCityTitles(ctx, nodes, S, z) {
    const cities = new Set(nodes.filter((n) => n.sehir).map((n) => n.sehir));
    for (const city of cities) {
      const all = this.#graph.allNodeIds().map((id) => this.#graph.getNode(id)).filter((n) => n.sehir === city);
      const c = all.reduce((acc, n) => { const p = this.#layout.pointOf(n.id); return { x: acc.x + p.x / all.length, y: acc.y + p.y / all.length }; }, { x: 0, y: 0 });
      const heart = all.find((n) => n.id === 'MEYDAN');
      const at = heart ? { x: this.#layout.pointOf(heart.id).x + 110, y: this.#layout.pointOf(heart.id).y - 150 } : c;
      this.#label(ctx, `${city.toUpperCase()} KASABASI`, S(at), Math.max(14, Math.round(30 * z)), '#f0d070');
    }
  }

  // O yere özgü merkez yapısı
  #drawLandmarkIcon(ctx, icon, box) {
    switch (icon) {
      case 'degirmen': // su çarkı + değirmen + tahıl ambarı + dere
        box(-22, 4, 44, 4, '#3a6a8a');
        box(-6, -10, 12, 12, '#c9a46a'); box(-7, -14, 14, 4, '#8a4a2a');
        box(7, -8, 2, 12, '#5a3a22'); box(5, -6, 6, 2, '#5a3a22'); box(5, -1, 6, 2, '#5a3a22'); box(4, -4, 8, 1, '#7a5a32');
        box(-16, -6, 6, 8, '#d9b77a'); box(-17, -9, 8, 3, '#a8743e');
        break;
      case 'odun': // odun yığınları + kereste atölyesi
        for (let i = 0; i < 3; i++) for (let j = 0; j < 3 - i; j++) box(-14 + j * 4 + i * 2, 2 - i * 3, 4, 3, i % 2 ? '#8a5a32' : '#a8743e');
        box(2, -8, 12, 9, '#a8743e'); box(1, -11, 14, 3, '#5a3a22'); box(14, -4, 3, 5, '#7a7a7a');
        break;
      case 'tasocagi': // taş blokları + vagon
        box(-14, -2, 6, 5, '#9a9488'); box(-8, -4, 6, 7, '#b0aaa0'); box(-11, -8, 5, 4, '#8a847a');
        box(4, -2, 10, 5, '#5a3a22'); box(5, -4, 8, 3, '#9a9488'); box(5, 3, 2, 2, '#222'); box(11, 3, 2, 2, '#222');
        break;
      case 'ahir': // ahır + çitli ağıl + nal
        box(-14, -10, 14, 10, '#8a4a2a'); box(-15, -13, 16, 3, '#5a3a22');
        for (let i = 0; i < 6; i++) box(2 + i * 3, -2, 1, 6, '#c9a46a');
        box(2, -1, 17, 1, '#c9a46a'); box(2, 3, 17, 1, '#c9a46a'); box(9, 0, 4, 2, '#6a4a2a');
        break;
      case 'han': // kervansaray avlusu + pazar tezgâhları
        box(-14, -14, 28, 22, '#a8a090'); box(-10, -10, 20, 14, '#c9b98a');
        for (let i = -12; i < 14; i += 5) box(i, -14, 2, 3, '#6b6258');
        box(-3, 5, 6, 3, '#3b2a1e');
        box(-20, 12, 6, 3, '#c8553d'); box(-12, 12, 6, 3, '#3d7ac8'); box(8, 12, 6, 3, '#d9b03a'); box(16, 12, 6, 3, '#5a9a4a');
        break;
      case 'kopru': // nehir + taş köprü kemeri + iki yakada tezgâh
        box(-26, -4, 52, 8, '#3a6a8a');
        box(-10, -6, 20, 3, '#9a9488'); box(-10, -3, 3, 6, '#8a847a'); box(7, -3, 3, 6, '#8a847a');
        box(-22, -12, 6, 3, '#c8553d'); box(-14, -12, 6, 3, '#d9b03a'); box(10, 8, 6, 3, '#3d7ac8'); box(18, 8, 6, 3, '#5a9a4a');
        break;
      case 'asit': // yamaçta gözetleme kulesi + sığınak kapısı
        box(-4, -22, 8, 18, '#8a847a'); for (let c = -4; c < 4; c += 3) box(c, -24, 2, 2, '#8a847a');
        box(-1, -18, 2, 3, '#222'); box(8, -6, 10, 7, '#6b6258'); box(11, -3, 4, 4, '#222');
        break;
      case 'buyuk': // kale: köşe kuleleri, burç, bayrak + meydan
        box(-15, -13, 30, 26, '#6b6258'); box(-13, -11, 26, 22, '#8a8478');
        for (const [tx, ty] of [[-17, -15], [11, -15], [-17, 9], [11, 9]]) { box(tx, ty, 6, 6, '#5a5248'); box(tx, ty - 2, 2, 2, '#5a5248'); box(tx + 4, ty - 2, 2, 2, '#5a5248'); }
        box(-6, -18, 12, 20, '#7a7468'); for (let c = -6; c < 6; c += 3) box(c, -20, 2, 2, '#7a7468');
        box(-1.5, -3, 3, 5, '#3b2a1e'); box(-0.5, -28, 1, 9, '#3b2a1e'); box(0.5, -28, 6, 4, '#c8553d');
        break;
      case 'meydan': // büyük çeşme + saat kulesi + tezgâhlar
        box(-10, -2, 20, 10, '#8a8478'); box(-8, 0, 16, 6, '#4a8ab0'); box(-1, -5, 2, 6, '#9a9488'); box(-3, -6, 6, 2, '#b0aaa0');
        box(14, -26, 8, 28, '#a8a090'); box(13, -29, 10, 3, '#7a3a2e'); box(16, -22, 4, 4, '#efe3cc'); box(17.5, -21, 1, 2, '#222');
        box(-24, 6, 6, 3, '#c8553d'); box(-16, 10, 6, 3, '#d9b03a'); box(-26, -10, 6, 3, '#3d7ac8');
        break;
      case 'kule': // Çanlıkule: çan kulesi + küçük meydan
        box(-12, 2, 24, 8, '#9a907c');
        box(-4, -24, 8, 26, '#a8a090'); box(-5, -27, 10, 3, '#7a3a2e'); box(-3, -31, 6, 4, '#7a3a2e'); box(-0.5, -35, 1, 4, '#3b2a1e');
        box(-2, -20, 4, 4, '#222'); box(-1, -19, 2, 3, '#d9b03a');
        box(-1.5, -2, 3, 4, '#3b2a1e');
        break;
      case 'balikci': // iskele + ağ direkleri + su
        box(-24, 2, 48, 8, '#3a6a8a'); box(-4, -2, 4, 10, '#7a5a32'); box(-4, -2, 16, 2, '#7a5a32');
        box(-16, -10, 1, 10, '#5a3a22'); box(-10, -10, 1, 10, '#5a3a22'); box(-16, -9, 7, 4, 'rgba(220,220,200,0.5)');
        break;
      case 'orman': // kütük evler + çam ağaçları + ahşap kapı
        for (const [tx, ty] of [[-16, -6], [-10, -12], [12, -10], [16, -2]]) { box(tx - 1, ty + 4, 2, 3, '#4a2a1a'); box(tx - 3, ty, 6, 4, '#2a5a2a'); box(tx - 2, ty - 3, 4, 3, '#2a5a2a'); }
        box(-5, -6, 2, 10, '#7a5a32'); box(3, -6, 2, 10, '#7a5a32'); box(-5, -7, 10, 2, '#7a5a32');
        break;
      case 'kale_harabe': // yıkık sur, çökmüş burç, kuru kuyu, tek ışık
        box(-18, -10, 4, 16, '#6a665e'); box(-18, -10, 14, 3, '#6a665e'); box(6, -6, 14, 3, '#6a665e'); box(16, -6, 4, 12, '#6a665e');
        box(-6, -20, 10, 18, '#7a766c'); box(-6, -22, 3, 2, '#7a766c'); box(1, -24, 3, 4, '#7a766c'); box(-2, -12, 2, 3, '#f0c860');
        box(8, 6, 6, 5, '#5a564e'); box(9, 7, 4, 3, '#222');
        break;
      case 'bozkurt': // Bozkurt Ormanı: yosunlu taş zindan kapısı, iki koca çam, kurt başı oyması
        box(-30, -26, 12, 26, '#0d2212'); box(-28, -34, 8, 10, '#12301a'); box(-26, -40, 4, 8, '#12301a'); box(-25, 0, 2, 4, '#22140c');
        box(18, -24, 12, 24, '#0d2212'); box(20, -32, 8, 10, '#12301a'); box(22, -38, 4, 8, '#12301a'); box(23, 0, 2, 4, '#22140c');
        box(-14, -18, 28, 22, '#4a4a44'); box(-14, -18, 28, 3, '#6a6a62'); box(-14, -15, 4, 6, '#3a5a2a'); box(8, -8, 5, 4, '#3a5a2a'); // yosun
        box(-6, -10, 12, 14, '#0a0806'); for (let i = -5; i < 6; i += 3) box(i, -10, 1, 14, '#5a5248');
        box(-3, -17, 6, 5, '#8a8478'); box(-3, -19, 1.5, 2, '#8a8478'); box(1.5, -19, 1.5, 2, '#8a8478'); box(-1, -14, 2, 1, '#2a2622'); // kurt başı
        break;
      case 'terk_koy': // dağılmış damsız evler + değirmen taşı
        box(-3, -3, 6, 6, '#8a847a'); box(-1, -1, 2, 2, '#5a564e');
        break;
      default:
        break;
    }
  }

  // ---- Sis: keşfedilen alanın kenarında piksel bulut kümeleri (yalnız görüntü; sis kaydına dokunmaz) ----
  // paths: [{ key, samples }] (tam ve yarım açık yollar)
  #drawClouds(ctx, paths, nodes, S, z, viewW, viewH, skip = null) {
    const unit = Math.max(2, Math.round(5 * z));          // bir bulut "pikseli"
    const tones = CLOUD_TONES;
    // (FAZ 10, donma düzeltmesi) Bulutlar her karede yüzlerce fillRect ile çiziliyordu (karenin yarısı). Artık 24 biçim × 5 ton
    // bir kez küçük tuvallere çizilir, sonra tek drawImage ile basılır.
    const puff = (x, y, seed) => {
      if (x < -60 || y < -60 || x > viewW + 60 || y > viewH + 60) return;
      if (skip?.(x, y)) return; // (kullanıcı) kıyıda ve açık şeritte bulut topağı olmasın
      const tone = Math.floor(noise(seed, 5) * tones.length);
      const shape = Math.floor(noise(seed, 7) * 24);
      const img = this.#puffSprite(unit, shape, tones[tone]);
      ctx.drawImage(img, Math.round(x - 4 * unit), Math.round(y - 4 * unit));
    };
    const half = Math.max(6, (REVEAL_OUTER / 2 - 8) * z); // bulut kenarı geniş bandın dışında
    for (const { key, samples, near } of paths) {
      const step = near ? 2 : 7;
      for (let i = step; i < samples.length - step; i += step) {
        const a = S(samples[i - 1]), b = S(samples[i + 1]);
        const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len, ny = dx / len;
        const c = S(samples[i]);
        const seed = i * 31 + key.length * 977 + key.charCodeAt(0) * 13;
        const off = near ? unit * (1 + noise(seed, 3) * 3) : half + unit * (2.5 + noise(seed, 3) * 2); // alan kenarı: puslu sınır
        puff(c.x + nx * off, c.y + ny * off, seed);
        puff(c.x - nx * off, c.y - ny * off, seed + 50);
      }
    }
    for (const node of nodes) {
      const c = S(this.#layout.pointOf(node.id));
      const r = Math.max(8, ((SETTLEMENT[node.kind]?.ground ?? 70) + 14) * z);
      for (let k = 0; k < 10; k++) {
        const ang = (k / 10) * Math.PI * 2 + noise(k, node.id.length) * 0.4;
        puff(c.x + Math.cos(ang) * r, c.y + Math.sin(ang) * r, k * 17 + node.id.charCodeAt(0));
      }
    }
  }

  // ---- FAZ 11: at, eşlik eden hayvan, durum işaretleri (hepsi kodla piksel) ----
  // At: alaca (beyaz-kahve alaca), isabel (açık altın), Ahal Teke (parlak bronz). Yürürken bacaklar sırayla.
  #drawHorse(ctx, f, cx, groundY, size) {
    const u = size / 10.5;
    const coat = { alaca: '#efe8da', isabel: '#e0c27a', ahalTeke: '#c89a4a' }[f.horse] ?? '#8a5a32';
    const dark = { alaca: '#6b4a2a', isabel: '#b08a3a', ahalTeke: '#8a5a22' }[f.horse] ?? '#5a3a1e';
    const dir = f.flip ? -1 : 1;
    const X = (dx) => Math.round(cx + dir * dx * u - (dir < 0 ? u : 0));
    const box = (dx, dy, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(dir > 0 ? X(dx) : X(dx + w - 1), Math.round(groundY + dy * u), Math.ceil(w * u), Math.ceil(h * u)); };
    const leg = f.frame ? 1 : 0;
    box(-7, -9, 14, 5, '#000'); box(-6, -8.5, 12, 4, coat);          // gövde
    if (f.horse === 'alaca') { box(-4, -8.5, 3, 3, dark); box(2, -7.5, 3, 2, dark); }
    box(5, -13, 4, 6, '#000'); box(5.5, -12.5, 3, 5, coat);           // boyun
    box(7, -14, 5, 3, '#000'); box(7.5, -13.5, 4, 2, coat);           // baş
    box(10.5, -13, 1, 1, '#1f1a16');                                   // göz
    box(5, -14.5, 3, 2, dark);                                         // yele
    box(-8, -8.5, 2, 5, dark);                                         // kuyruk
    for (const [lx, ph] of [[-5, 0], [-3, 1], [2, 0], [4, 1]]) box(lx, -4.5, 1.5, 4.5 - (ph === leg ? 1 : 0), dark);
    if (f.horse === 'ahalTeke') { ctx.fillStyle = 'rgba(255,240,180,0.5)'; ctx.fillRect(X(-3), Math.round(groundY - 8 * u), Math.ceil(5 * u), Math.ceil(u)); }
  }

  // Alageyik (açık kahve, boynuzlu) ya da Kurt (gri): uzaktayken arkada ve soluk, tamken yanında
  #drawSpirit(ctx, f, cx, groundY, size, time) {
    const u = size / 18;
    const dir = f.flip ? -1 : 1;
    const back = f.spirit.yakin ? 0.85 : 1.7;
    const bx = cx - dir * size * back;
    const by = groundY - (f.spirit.yakin ? 0 : size * 0.15) + Math.sin(time / 380) * u * (f.spirit.yakin ? 0.6 : 1.2);
    ctx.save();
    ctx.globalAlpha = f.spirit.yakin ? 1 : 0.55;
    const deer = f.spirit.tur === 'geyik';
    const body = deer ? '#c89a62' : '#8a8a8a';
    const dark = deer ? '#8a5a32' : '#4a4a4a';
    const X = (dx, w) => Math.round(dir > 0 ? bx + dx * u : bx - (dx + w) * u);
    const box = (dx, dy, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(X(dx, w), Math.round(by + dy * u), Math.ceil(w * u), Math.ceil(h * u)); };
    const leg = Math.floor(time / 220) % 2;
    box(-6, -9, 12, 5, '#000'); box(-5, -8.5, 10, 4, body);
    box(4, -13, 4, 6, '#000'); box(4.5, -12.5, 3, 5, body);
    box(6, -14, deer ? 4 : 5, 3, '#000'); box(6.5, -13.5, deer ? 3 : 4, 2, body);
    if (deer) { box(5, -18, 1, 4, '#5a3a22'); box(8, -18, 1, 4, '#5a3a22'); box(4, -18, 2, 1, '#5a3a22'); box(8, -18, 2, 1, '#5a3a22'); box(-2, -8, 1, 1, '#efe3cc'); box(1, -7, 1, 1, '#efe3cc'); }
    else { box(5, -15, 1, 2, dark); box(7, -15, 1, 2, dark); box(-8, -9, 3, 2, dark); box(10, -12.5, 1, 1, '#f0d070'); }
    if (deer) box(9, -13, 1, 1, '#1f1a16');
    for (const [lx, ph] of [[-4, 0], [-2, 1], [2, 0], [4, 1]]) box(lx, -4.5, 1.2, 4.5 - (ph === leg && f.spirit.yakin ? 1 : 0), dark);
    ctx.restore();
  }

  // Can dostu (Şile barınağı): yürürken arkadan koşar (zıplayarak), dururken oturur, ara sıra durup yeri koklar
  // Yol arkadaşı: karakter çizicisinden (dört yön) + kendine özgü eşyası (yönle birlikte aynalanır)
  #drawCompanion(ctx, who, bx, by, bs, dir, flip, frame, time) {
    const c = COMPANIONS[who];
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.beginPath(); ctx.ellipse(bx + bs / 2, by + bs * 0.97, bs * 0.3, bs * 0.08, 0, 0, Math.PI * 2); ctx.fill();
    const img = characterCanvas(c.look, c.gender, dir, frame, 4);
    ctx.save();
    if (flip && dir === 'yan') { ctx.translate(bx + bs, by); ctx.scale(-1, 1); } else ctx.translate(bx, by);
    ctx.drawImage(img, 0, 0, bs, bs);
    const u = bs / 16;
    const box = (x, y, w, h, col) => { ctx.fillStyle = col; ctx.fillRect(x * u, y * u, w * u, h * u); };
    const back = dir === 'arka', side = dir === 'yan';
    const hand = side ? 11 : 12; // önden sağ el, yandan öndeki el
    if (who === 'bora' && !back) { box(hand - 1, 8, 4, 1.4, '#e8e2d0'); box(hand - 1, 8, 0.7, 1.4, '#6fa0d0'); } // rulo çizim
    if (who === 'miray' && !back) { // sepet ve içinde Çakıl (bej tavşan)
      box(hand - 1, 9, 4, 3, '#8a5a32'); box(hand - 0.5, 7.5, 3, 2, '#d9c8a6');
      box(hand, 5.5, 0.8, 2, '#d9c8a6'); box(hand + 1.5, 5.5, 0.8, 2, '#d9c8a6'); box(hand + 0.6, 8, 0.5, 0.5, '#222');
    }
    if (who === 'rifat' && !back) box(side ? 8 : 6, 5.2, side ? 2 : 3, 0.6, '#e8e2d0'); // bıyık
    if (who === 'tuana') { if (!back) { box(hand - 0.5, 9, 3.5, 2.5, '#efe6cf'); box(hand, 10, 2.5, 0.5, '#8a6a3a'); } box(side ? 3 : 9, 1, 3, 1.6, '#f0c840'); } // harita, kurdele
    if (who === 'asker') { const sx = back ? 3 : side ? 3 : 12; box(sx, -4, 0.8, 16, '#5a3a22'); box(sx - 0.4, -5.5, 1.6, 2, '#c8c8cc'); } // mızrak
    if (who === 'yigit') { // omzunda kartal (kanatlar yürürken açılıp kapanır)
      const flap = Math.sin(time / 260) > 0.6 ? 1 : 0;
      const ex = side ? 3 : back ? 9 : 2, ey = 2.6;
      box(ex - 0.5, ey - 0.5, 4, 5, '#000'); box(ex, ey + 1.5, 3, 3, '#6a4220');
      box(ex - flap * 2, ey + 2, 1 + flap * 2, 1.2, '#8a5a2e');
      if (!back) { box(ex + 0.5, ey, 2.2, 1.8, '#f0ede4'); box(ex + 2.7, ey + 0.6, 0.9, 0.8, '#e8b830'); box(ex + 1.8, ey + 0.4, 0.5, 0.5, '#111'); }
      else box(ex + 0.5, ey, 2.2, 1.8, '#6a4220');
    }
    ctx.restore();
  }

  #drawPet(ctx, f, cx, groundY, size, time) {
    const u = size / 20;
    const dir = f.flip ? -1 : 1;
    const phase = Math.floor(time / 2600) % 3;               // 0 oturur, 1 koklar, 2 kuyruk sallar / bakar
    const run = f.walking;
    const bx = cx - dir * size * ((run ? 0.75 : 0.62) + (f.horse ? 0.75 : 0)) + (run ? 0 : Math.sin(time / 1300) * u * 2); // (FAZ 11.9.2) atlıyken atın arkasında kalmasın
    const by = groundY - (run ? Math.abs(Math.sin(time / 90)) * u * 2.5 : 0);
    const X = (dx, w) => Math.round(dir > 0 ? bx + dx * u : bx - (dx + w) * u);
    const box = (dx, dy, w, h, c) => { ctx.fillStyle = c; ctx.fillRect(X(dx, w), Math.round(by + dy * u), Math.ceil(w * u), Math.ceil(h * u)); };
    const sniff = !run && phase === 1 ? 1.5 : 0;
    ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(bx - 4 * u, groundY - u, 8 * u, 1.5 * u);
    if (f.pet === 'kopek') {
      const c = '#8a5a32', d = '#3a2a1e';
      box(-4, -6, 8, 4, '#000'); box(-3.5, -5.5, 7, 3, c);
      box(3, -9 + sniff, 4, 4, '#000'); box(3.5, -8.5 + sniff, 3, 3, c); box(6, -7 + sniff, 1.5, 1, d); box(3.5, -9.5 + sniff, 1, 2, d);
      const wag = Math.floor(time / 120) % 2;
      box(-5.5, -7 - wag, 1.5, 2.5, c);
      if (run || phase !== 0) for (const lx of [-3, -1, 1, 2.5]) box(lx, -2.5, 1, 2.5, d);
      else { box(-3, -2.5, 2, 2.5, d); box(1.5, -2.5, 1, 2.5, d); }
      box(5.5, -8 + sniff, 0.8, 0.8, '#000');
    } else if (f.pet === 'kedi') {
      const c = '#9a9aa4', d = '#5a5a64';
      box(-4, -5.5, 7, 3.5, '#000'); box(-3.5, -5, 6, 2.5, c); box(-2, -5, 1, 2.5, d); box(0, -5, 1, 2.5, d);
      box(2.5, -8.5 + sniff, 4, 3.5, '#000'); box(3, -8 + sniff, 3, 2.5, c); box(3, -9.5 + sniff, 1, 1.5, c); box(5, -9.5 + sniff, 1, 1.5, c);
      box(5, -7 + sniff, 0.8, 0.8, '#3a8a3a');
      const tail = Math.sin(time / 400) * 1.5;
      box(-5, -9 + tail, 1, 4, c);
      if (run || phase === 1) for (const lx of [-3, -1, 0.5, 2]) box(lx, -2.5, 0.9, 2.5, d);
    } else {
      const c = '#f4f2ec', d = '#c9c4ba';
      const hop = run ? 0 : (phase === 2 ? Math.abs(Math.sin(time / 160)) * 1.5 : 0);
      box(-3, -5 - hop, 6, 4, '#000'); box(-2.5, -4.5 - hop, 5, 3, c);
      box(2, -7.5 - hop + sniff, 3.5, 3.5, '#000'); box(2.5, -7 - hop + sniff, 2.5, 2.5, c);
      box(2.5, -11 - hop + sniff, 1, 3.5, c); box(4, -11 - hop + sniff, 1, 3.5, c); box(2.7, -10.5 - hop + sniff, 0.5, 2, '#e8a0a0');
      box(4.2, -6 - hop + sniff, 0.7, 0.7, '#c8402e'); box(-3.5, -4.5 - hop, 1.5, 1.5, '#ffffff'); box(-2, -1.5 - hop, 4, 1, d);
    }
  }

  // Başının üstünde: yorgunken ter damlası, Huzursuzlukta küçük karabulut (yağmurlu), iyi bir şeyden sonra parıltı
  #drawStatus(ctx, f, cx, topY, size, time) {
    const u = size / 16;
    if (this.#snowy) { ctx.fillStyle = '#ffffff'; ctx.fillRect(cx - 2 * u, topY + 0.6 * u, u, u * 0.8); ctx.fillRect(cx + 1.5 * u, topY + 0.2 * u, u, u * 0.8); ctx.fillRect(cx - 3 * u, topY + 7 * u, u, u * 0.8); }
    if (f.tired) {
      const k = (time % 1400) / 1400;
      ctx.fillStyle = `rgba(150, 200, 240, ${1 - k})`;
      const sx = cx + size * 0.28, sy = topY + size * 0.15 + k * 6 * u;
      ctx.fillRect(sx, sy, 2 * u, 3 * u); ctx.fillRect(sx + 0.5 * u, sy - u, u, u);
    }
    if (f.uneasy) {
      const bob = Math.sin(time / 500) * u;
      const cy = topY - 4 * u + bob;
      ctx.fillStyle = '#3a3a44';
      ctx.fillRect(cx - 4 * u, cy, 8 * u, 3 * u); ctx.fillRect(cx - 2.5 * u, cy - 1.5 * u, 5 * u, 2 * u);
      ctx.fillStyle = '#6fa0d0';
      for (let i = 0; i < 3; i++) { const d = ((time / 160 + i * 3) % 4) * u; ctx.fillRect(cx - 3 * u + i * 2.5 * u, cy + 3 * u + d, 0.8 * u, 1.2 * u); }
    }
    if (f.sparkle > 0) {
      ctx.fillStyle = `rgba(255, 236, 150, ${f.sparkle})`;
      for (let i = 0; i < 4; i++) {
        const a = time / 300 + i * Math.PI / 2;
        const r = size * (0.55 + 0.1 * Math.sin(time / 120 + i));
        const sx = cx + Math.cos(a) * r, sy = topY + size * 0.45 + Math.sin(a) * r * 0.7;
        ctx.fillRect(sx - u, sy, 3 * u, u); ctx.fillRect(sx, sy - u, u, 3 * u);
      }
    }
  }

  #puffs = new Map();
  #puffSprite(unit, shape, tone) {
    const key = `${unit}|${shape}|${tone}`;
    let c = this.#puffs.get(key);
    if (c) return c;
    if (this.#puffs.size > 600) this.#puffs.clear(); // yakınlaştırma değiştikçe birikmesin
    c = (typeof OffscreenCanvas !== 'undefined') ? new OffscreenCanvas(unit * 8, unit * 8) : Object.assign(document.createElement('canvas'), { width: unit * 8, height: unit * 8 });
    const g = c.getContext('2d');
    const seed = shape * 101 + 7;
    const n = 5 + Math.floor(noise(seed, 9) * 5);
    const ox = 4 * unit, oy = 4 * unit;
    g.fillStyle = '#8e939a';
    for (let i = 0; i < n; i++) {
      const dx = Math.round((noise(seed + i, 1) - 0.5) * 4) * unit, dy = Math.round((noise(seed + i, 2) - 0.5) * 3) * unit;
      g.fillRect(ox + dx - unit, oy + dy - unit, unit * 3, unit * 2.5);
    }
    g.fillStyle = tone;
    g.globalAlpha = 0.9;
    for (let i = 0; i < n; i++) {
      const dx = Math.round((noise(seed + i, 1) - 0.5) * 4) * unit, dy = Math.round((noise(seed + i, 2) - 0.5) * 3) * unit;
      g.fillRect(ox + dx - unit + 1, oy + dy - unit + 1, unit * 3 - 2, unit * 2.5 - 2);
      g.fillRect(ox + dx, oy + dy - unit * 1.5, unit * 1.5, unit);
    }
    this.#puffs.set(key, c);
    return c;
  }

  #label(ctx, text, p, size, color) {
    if (this.#labels) { this.#labels.push({ text, p: { x: p.x, y: p.y }, size, color, alpha: ctx.globalAlpha }); return; }
    ctx.font = `bold ${size}px "Courier New", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = COLORS.labelShadow;
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [2, 2]]) ctx.fillText(text, p.x + dx, p.y + dy);
    ctx.fillStyle = color;
    ctx.fillText(text, p.x, p.y);
  }

  // Sırası gelen yolcunun üstündeki ok
  #marker(ctx, x, y, color) {
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.moveTo(x - 9, y - 12); ctx.lineTo(x + 9, y - 12); ctx.lineTo(x, y); ctx.closePath();
    ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(x - 6, y - 10); ctx.lineTo(x + 6, y - 10); ctx.lineTo(x, y - 3); ctx.closePath();
    ctx.fill();
  }

  #sprite(gender, color, frame = 0) {
    const key = `${gender}|${color}|${frame}`;
    if (!this.#sprites.has(key)) {
      this.#sprites.set(key, characterCanvas(CharacterLook.defaults(gender, color), gender, 'on', frame ? 1 : 0, 4));
    }
    return this.#sprites.get(key);
  }
}
