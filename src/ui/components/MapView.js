// BUDALA — Harita görünümü
// Tam ekran canvas: kamera sırası gelen yolcuyu izler, figürler kutu kutu yürür.
// Fareyle sürükleyince kamera serbest kalır (Ortala ile geri döner); tekerlek yakınlaştırır.
// Figüre tıklayınca bilgi kartı, çıkış numarasına tıklayınca yön seçimi (geri çağırmalarla ekrana bildirilir).
// Kural uygulamaz; yalnız gösterir. Durum her zaman önce motorda değişir, animasyon arkadan gelir.

import { GameConfig } from '../../core/GameConfig.js';
import { MovementEngine } from '../../rules/MovementEngine.js';
import { Quests } from '../../rules/Quests.js';
import { AlignmentPerks } from '../../rules/AlignmentPerks.js';
import { Energy } from '../../rules/Energy.js';

const CLICK_TOLERANCE = 5; // bu kadar pikselden az kaydıysa sürükleme değil tıklama

export class MapView {
  #canvas;
  #ctx;
  #graph;
  #layout;
  #renderer;
  #stepMs;
  #onFigure;
  #onExit;
  #onIdle;

  #state = null;
  #exits = [];
  #preview = 0;
  #aheadPreview = 0;
  #window = 0;
  #figures = new Map(); // yolcu sırası -> { x, y, queue: [{x,y}], from, t }
  #cam = { x: 0, y: 0, zoom: GameConfig.map.zoom.follow };
  #follow = true;
  #overview = false;
  #savedZoom = GameConfig.map.zoom.follow;
  #hits = [];
  #floats = []; // { index, text, color, born }
  #revealAll = false;
  #atmos = null; // geliştirici: haritayı tamamen göster
  #drag = null;
  #pointers = new Map(); // dokunmatik: parmaklar (iki parmakla yakınlaştırma)
  #pinch = null;
  #lastDraw = 0;
  #minFrameMs = (typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches) ? 33 : 0; // telefon ~30 FPS (pil)
  #prevPending = new Set();
  #dissolves = [];       // yeni açılan kutularda dağılan bulutlar { x, y, born, seed }
  #frame = 0;
  #last = 0;
  #wasBusy = false;
  #resizeObserver;

  #onStep;

  #pixelRatio;
  constructor(container, { graph, layout, renderer, stepMs, onFigureClick, onExitClick, onIdle, onStep = null, pixelRatio = null }) {
    this.#pixelRatio = pixelRatio;
    this.#onStep = onStep; // her kutuya varışta (adım sesi)
    this.#graph = graph;
    this.#layout = layout;
    this.#renderer = renderer;
    this.#stepMs = stepMs;
    this.#onFigure = onFigureClick;
    this.#onExit = onExitClick;
    this.#onIdle = onIdle;

    this.#canvas = document.createElement('canvas');
    this.#canvas.className = 'map-canvas';
    container.append(this.#canvas);
    this.#ctx = this.#canvas.getContext('2d');

    this.#resizeObserver = new ResizeObserver(() => this.#resize());
    this.#resizeObserver.observe(container);
    this.#bindInput();
    this.#resize();
    this.#frame = requestAnimationFrame((t) => this.#tick(t));
  }

  destroy() {
    cancelAnimationFrame(this.#frame);
    this.#resizeObserver.disconnect();
  }

  // Animasyon sürüyor mu? (sürerken kart ve yön soruları bekletilir)
  get busy() {
    return [...this.#figures.values()].some((f) => f.queue.length > 0);
  }

  // Durumu bağla; yeni figürleri yerine koy
  setState(state, exits = [], preview = 0, aheadPreview = 0, window = 0) {
    this.#aheadPreview = aheadPreview;
    this.#window = window;
    this.#state = state;
    this.#exits = exits;
    this.#preview = preview;
    for (const p of state.players) {
      if (!this.#figures.has(p.index)) {
        const point = this.#pointOf(p);
        this.#figures.set(p.index, { x: point.x, y: point.y, queue: [], from: null, t: 0 });
      }
    }
    if (!this.#figures.size) return;
    if (this.#cam.x === 0 && this.#cam.y === 0) this.#centerOnActive(true);
  }

  // Figürü verilen noktalardan geçirerek yürüt
  animate(playerIndex, pointIds) {
    const fig = this.#figures.get(playerIndex);
    if (!fig) return;
    for (const id of pointIds) {
      const p = this.#layout.pointOf(id);
      if (p) fig.queue.push({ ...p, id });
    }
    this.#follow = true;
    this.#overview = false;
  }

  // Figürü bulunduğu yere ışınla (kayıttan açılış, ışınlanma kartı)
  snap(playerIndex) {
    const fig = this.#figures.get(playerIndex);
    const player = this.#state?.players[playerIndex];
    if (!fig || !player) return;
    const p = this.#pointOf(player);
    Object.assign(fig, { x: p.x, y: p.y, queue: [], from: null, t: 0 });
  }

  // Hava ve vakit (FAZ 11; GameScreen her çizimde verir)
  setAtmosphere(a) {
    this.#atmos = a;
  }

  setRevealAll(on) {
    this.#revealAll = on;
  }

  // Figürün üstünde yükselip kaybolan yazı ("+1 Güç")
  float(playerIndex, text, color) {
    // Aynı anda gelen yazılar üst üste binmesin: sırayla yükselir
    const now = performance.now();
    const last = this.#floats.reduce((m, f) => Math.max(m, f.born), -Infinity);
    const born = Math.max(now, last + 700);
    this.#floats.push({ index: playerIndex, text, color, born });
    // İyi bir şey olunca (+…) figürün çevresinde minik parıltı
    const fig = this.#figures.get(playerIndex);
    if (fig && /^\+/.test(String(text).trim())) fig.sparkleUntil = born + GameConfig.visual.sparkleMs;
  }

  toggleOverview() {
    this.#overview = !this.#overview;
    if (this.#overview) {
      this.#savedZoom = this.#cam.zoom;
      const view = this.#viewSize();
      this.#cam = {
        x: this.#layout.width / 2,
        y: this.#layout.height / 2,
        zoom: Math.min(view.width / this.#layout.width, view.height / this.#layout.height) * 0.98
      };
      this.#follow = false;
    } else {
      this.#cam.zoom = this.#savedZoom;
      this.recenter();
    }
  }

  get overview() {
    return this.#overview;
  }

  recenter() {
    this.#overview = false;
    this.#follow = true;
    if (this.#cam.zoom < 0.6) this.#cam.zoom = GameConfig.map.zoom.follow;
  }

  #pointOf(player) {
    return this.#layout.pointOf(MovementEngine.pointIdOf(this.#graph, player.position)) ?? { x: 0, y: 0 };
  }

  #viewSize() {
    return { width: this.#canvas.clientWidth || 800, height: this.#canvas.clientHeight || 600 };
  }

  #resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, this.#pixelRatio?.() ?? Infinity); // FAZ 12: çözünürlük ayarı
    const { width, height } = this.#viewSize();
    this.#canvas.width = Math.round(width * dpr);
    this.#canvas.height = Math.round(height * dpr);
    this.#ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.#ctx.imageSmoothingEnabled = false;
  }

  #centerOnActive(instant, dt = 16.67) {
    if (!this.#state) return;
    const fig = this.#figures.get(this.#state.currentPlayerIndex);
    if (!fig) return;
    if (instant) {
      this.#cam.x = fig.x;
      this.#cam.y = fig.y;
    } else {
      // (FAZ 12) Ekranın kare hızından bağımsız: 60 Hz telefonda da 144 Hz bilgisayarda da kamera aynı hızda yetişir
      const k = 1 - Math.pow(1 - 0.12, dt / 16.67);
      this.#cam.x += (fig.x - this.#cam.x) * k;
      this.#cam.y += (fig.y - this.#cam.y) * k;
    }
  }

  #tick(time) {
    // (FAZ 12) Yavaş telefonda kareler seyrekse yürüyüş ağır çekime düşmesin: kare arası 250 ms'ye kadar sayılır
    const dt = this.#last ? Math.min(250, time - this.#last) : 16;
    this.#last = time;
    this.#advanceFigures(dt);
    if (this.#follow) this.#centerOnActive(false, dt);
    if (time - this.#lastDraw >= this.#minFrameMs - 1) { this.#lastDraw = time; this.#draw(time); }

    const busy = this.busy;
    if (this.#wasBusy && !busy) this.#onIdle?.();
    this.#wasBusy = busy;
    this.#frame = requestAnimationFrame((t) => this.#tick(t));
  }

  #advanceFigures(dt) {
    const stepMs = Math.max(16, this.#stepMs());
    for (const [index, fig] of this.#figures) {
      if (!fig.queue.length) continue;
      if (!fig.from) {
        fig.from = { x: fig.x, y: fig.y };
        fig.t = 0;
      }
      fig.t += dt / stepMs;
      const target = fig.queue[0];
      const k = Math.min(1, fig.t);
      fig.x = fig.from.x + (target.x - fig.from.x) * k;
      fig.y = fig.from.y + (target.y - fig.from.y) * k;
      // Gittiği yöne baksın (FAZ 11: dört yön): dikey ağırlıklıysa öne/arkaya, değilse yana (sola = aynalı)
      const mx = target.x - fig.from.x, my = target.y - fig.from.y;
      if (Math.abs(my) > Math.abs(mx) * 1.2) fig.dir = my < 0 ? 'arka' : 'on';
      else if (Math.abs(mx) > 1) { fig.dir = 'yan'; fig.flip = mx < 0; }
      fig.walk = k;          // adımın neresinde (0-1)
      fig.steps = (fig.steps ?? 0) + (k >= 1 ? 1 : 0);
      if (k >= 1) {
        this.#onStep?.(index, target.id);
        // (kullanıcı, FAZ 11) kanyonun engebesi hissedilsin: uçurum yolunda her adımda kamera hafifçe sarsılır (yalnız görünüm)
        if (/^RRSU/.test(String(target.id ?? ''))) this.#shakeUntil = performance.now() + 240;
        fig.queue.shift();
        fig.from = null;
        if (!fig.queue.length) fig.walk = 0;
      }
    }
  }

  #shakeUntil = 0;
  #draw(time) {
    if (!this.#state) return;
    const left = this.#shakeUntil - performance.now();
    const cam = left > 0 ? { ...this.#cam, x: this.#cam.x + Math.sin(left / 18) * 3 * (left / 240), y: this.#cam.y + Math.cos(left / 23) * 2 * (left / 240) } : this.#cam;
    const view = { ...this.#viewSize(), cam };
    let viewer = this.#state.currentPlayer;
    if (this.#revealAll) {
      // Sis yokmuş gibi: bütün yollar ve düğümler açık (kayda dokunmaz)
      const all = Object.create(viewer);
      all.fog = { roads: this.#graph.allRoads().map((r) => r.code), nodes: this.#graph.allNodeIds() };
      viewer = all;
    }
    const figures = this.#state.players.map((p) => {
      const fig = this.#figures.get(p.index);
      return {
        index: p.index,
        gender: p.gender,
        color: p.color,
        x: fig.x,
        y: fig.y,
        active: p.index === this.#state.currentPlayerIndex,
        finished: p.finished,
        // görevde yanında yürüyen (ör. kayıp çocuk); çiftte görev ortak, yol arkadaşı yalnız önden gidenin yanında
        companion: GameConfig.modes[this.#state.modeId]?.together && p.index !== this.#state.currentPlayerIndex ? null : Quests.companion(p),
        pointId: MovementEngine.pointIdOf(this.#graph, p.position), // durduğu kutu (öbür yolcunun yeri sisli olsa da görünür)
        // Yürürken: her adımda bir zıplama, bacaklar sırayla, ayakta toz
        hop: fig.queue.length ? Math.sin(fig.walk * Math.PI) : 0,
        // Yürüyüş: adımlar sırayla sol-sağ (kare 1 ve 2), dururken kare 0
        frame: fig.queue.length && fig.walk > 0.2 && fig.walk < 0.8 ? ((fig.steps ?? 0) % 2 ? 2 : 1) : 0,
        dir: fig.dir ?? 'on',
        look: p.look ?? null,
        flip: Boolean(fig.flip),
        dust: fig.queue.length ? Math.max(0, 1 - fig.walk * 3) : 0,
        // FAZ 11: at üstünde, Alageyik/Kurt eşliği, durum işaretleri
        horse: p.horse ?? null,
        spirit: this.#spiritOf(p),
        tired: Energy.tired(p),
        uneasy: p.bundle?.burdens?.includes('Huzursuzluk') ?? false,
        // Şile barınağından can dostu (çiftte yalnız önden gidenin yanında)
        pet: GameConfig.modes[this.#state.modeId]?.together && p.index !== this.#state.currentPlayerIndex ? null
          : (['kopek', 'kedi', 'tavsan'].find((t) => p.story?.flags?.[`evcil_${t}`]) ?? null),
        walking: fig.queue.length > 0,
        atStart: p.position?.nodeId === 'START' && this.#state.round === 1 && !fig.queue.length,
        sparkle: (fig.sparkleUntil ?? 0) > time ? ((fig.sparkleUntil - time) / GameConfig.visual.sparkleMs) : 0
      };
    }).filter((f) => !(this.#state.players[f.index].story?.flags?.eve_girdi && !this.#state.players[f.index].position?.roadCode && !this.#figures.get(f.index)?.queue.length)); // (FAZ 11.9) evine girdi: haritada görünmez
    this.#floats = this.#floats.filter((f) => time - f.born < 1800);
    // Figür vardıkça açılan kutular: orada bulut dağılır
    const pending = new Set([...this.#figures.values()].flatMap((f) => f.queue.map((q) => q.id)));
    for (const id of this.#prevPending) {
      if (pending.has(id) || this.#dissolves.length > 24) continue;
      const p = this.#layout.pointOf(id);
      if (p) this.#dissolves.push({ x: p.x, y: p.y, born: time, seed: (id.length * 7 + id.charCodeAt(id.length - 1)) % 97 });
    }
    this.#prevPending = pending;
    this.#dissolves = this.#dissolves.filter((d) => time - d.born < 750);
    this.#hits = this.#renderer.draw(this.#ctx, view, {
      viewer,
      figures,
      exits: this.busy ? [] : this.#exits,
      preview: this.busy ? 0 : this.#preview,
      aheadPreview: this.busy ? 0 : this.#aheadPreview,
      // Henüz yürünmemiş kutular: sis figür vardıkça açılır
      pending,
      dissolves: this.#dissolves.map((d) => ({ ...d, age: (time - d.born) / 750 })),
      ghost: this.busy ? 0 : GameConfig.fog.ghostTiles,
      window: this.#window, // net açık kutu sayısı: yarı saydamlar bundan sonra başlar
      atmos: this.#atmos,
      floats: this.#floats.map((f) => ({ ...f, age: (time - f.born) / 1800 })),
      time
    });
  }

  #bindInput() {
    const canvas = this.#canvas;
    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId);
      this.#pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.#pointers.size === 2) {
        // İki parmak: yakınlaştırma başlar; sürükleme tıklama sayılmaz
        const [a, b] = [...this.#pointers.values()];
        this.#pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, zoom: this.#cam.zoom };
        if (this.#drag) this.#drag.moved = true;
        return;
      }
      this.#drag = { x: e.clientX, y: e.clientY, camX: this.#cam.x, camY: this.#cam.y, moved: false };
    });
    const release = (e) => {
      this.#pointers.delete(e.pointerId);
      if (this.#pointers.size < 2 && this.#pinch) {
        this.#pinch = null;
        // Kalan parmak sürüklemeyi bulunduğu yerden sürdürür (kamera sıçramasın)
        const rest = [...this.#pointers.values()][0];
        this.#drag = rest ? { x: rest.x, y: rest.y, camX: this.#cam.x, camY: this.#cam.y, moved: true } : null;
      }
    };
    canvas.addEventListener('pointercancel', (e) => { release(e); this.#drag = null; });
    canvas.addEventListener('pointermove', (e) => {
      if (this.#pointers.has(e.pointerId)) this.#pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.#pinch && this.#pointers.size >= 2) {
        const [a, b] = [...this.#pointers.values()];
        const rect = canvas.getBoundingClientRect();
        const mid = { x: (a.x + b.x) / 2 - rect.left, y: (a.y + b.y) / 2 - rect.top };
        const view = this.#viewSize();
        // Parmakların ortasındaki nokta yerinde kalsın
        const world = { x: this.#cam.x + (mid.x - view.width / 2) / this.#cam.zoom, y: this.#cam.y + (mid.y - view.height / 2) / this.#cam.zoom };
        const { min, max } = GameConfig.map.zoom;
        this.#cam.zoom = Math.max(min, Math.min(max, this.#pinch.zoom * (Math.hypot(a.x - b.x, a.y - b.y) / this.#pinch.dist)));
        this.#cam.x = world.x - (mid.x - view.width / 2) / this.#cam.zoom;
        this.#cam.y = world.y - (mid.y - view.height / 2) / this.#cam.zoom;
        this.#follow = false;
        this.#overview = false;
        return;
      }
      if (!this.#drag) {
        const hit = this.#hitAt(e);
        canvas.style.cursor = hit ? 'pointer' : 'grab';
        return;
      }
      const dx = e.clientX - this.#drag.x;
      const dy = e.clientY - this.#drag.y;
      if (Math.abs(dx) + Math.abs(dy) > CLICK_TOLERANCE) this.#drag.moved = true;
      if (this.#drag.moved) {
        this.#follow = false;
        this.#cam.x = this.#drag.camX - dx / this.#cam.zoom;
        this.#cam.y = this.#drag.camY - dy / this.#cam.zoom;
        canvas.style.cursor = 'grabbing';
      }
    });
    canvas.addEventListener('pointerup', (e) => {
      const pinching = this.#pointers.size >= 2;
      release(e);
      if (pinching) return; // ikinci parmak kalktı: sürükleme yeniden başlamasın
      const drag = this.#drag;
      this.#drag = null;
      if (drag && !drag.moved) {
        const hit = this.#hitAt(e);
        if (hit?.type === 'figure') this.#onFigure?.(hit.id);
        if (hit?.type === 'exit') this.#onExit?.(hit.id);
      }
    });
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const { min, max } = GameConfig.map.zoom;
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
      this.#cam.zoom = Math.max(min, Math.min(max, this.#cam.zoom * factor));
      this.#overview = false;
    }, { passive: false });
  }

  // Yönelim eşiğinde eşlik eden hayvan: { tur: 'geyik'|'kurt', yakin } | null
  #spiritOf(p) {
    const { spiritFar, spiritNear } = GameConfig.visual;
    for (const [yon, tur] of [['Alageyik', 'geyik'], ['Kurt', 'kurt']]) {
      const lv = AlignmentPerks.level(p, yon);
      if (lv >= spiritFar) return { tur, yakin: lv >= spiritNear };
    }
    return null;
  }

  #hitAt(event) {
    const rect = this.#canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    // Üstte çizilen önce: sondan başa
    for (let i = this.#hits.length - 1; i >= 0; i--) {
      const h = this.#hits[i];
      if (x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h) return h;
    }
    return null;
  }
}
