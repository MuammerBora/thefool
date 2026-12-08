// BUDALA — Ses sistemi (FAZ 11, 2. adım). Kullanıcının istediği üç kanal:
//   Yolculuk Radyosu (müzik), Doğa Sesleri (bölgeye göre ortam), Oyun Efektleri (zar, adım, kart, eşya, konuşma, görev…).
// Ses dosyası kullanılmaz: hepsi Web Audio ile burada üretilir (telif derdi yok; Play Store için güvenli, indirme yok).
// İleride özgün ya da lisanslı müzik gelirse data/sesler.json'a yazılır, radyo kanalı o dosyayı çalar (yoksa üretilen müzik).
// Tarayıcılar sesi ilk dokunuş/tuştan önce başlatmaz: unlock() ilk etkileşimde çağrılır (main.js).
// Ayarlar: sound (hepsi açık/kapalı), musicVolume, natureVolume, sfxVolume (0–100), radio ('orman' | 'han' | 'sessiz').

const A4 = 440;
const midi = (n) => A4 * 2 ** ((n - 69) / 12);

function rngFrom(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// Radyo kanalları: üretilen müzik tarifi
const STATIONS = Object.freeze({
  orman: { // Orman Yolu: majör pentatonik, yumuşak çiptune, akor dolgusu
    tempo: 76, root: 60, scale: [0, 2, 4, 7, 9], chords: [[0, 4, 7], [7, 11, 14], [9, 12, 16], [5, 9, 12]],
    lead: 'square', leadCut: 1600, density: 0.55, pluck: false, drone: false, drum: false
  },
  nehir: { // (FAZ 11.9) Dere Kenarı: dorian, yavaş, tellerde yumuşak çekişler
    tempo: 64, root: 57, scale: [0, 2, 3, 5, 7, 9, 10], chords: [[0, 3, 7], [5, 9, 12], [3, 7, 10], [7, 10, 14]],
    lead: 'sine', leadCut: 1200, density: 0.42, pluck: true, drone: false, drum: false
  },
  yayla: { // (FAZ 11.9) Yayla Havası: hızlı, ince bir kemençe gibi, altta dem ve def
    tempo: 108, root: 64, scale: [0, 2, 3, 5, 7, 8, 10], chords: [[0, 3, 7], [0, 3, 7], [7, 10, 14], [5, 8, 12]],
    lead: 'sawtooth', leadCut: 2800, density: 0.78, pluck: false, drone: true, drum: true
  },
  han: { // Eski Han: hicaz havası, saz gibi çekilen teller, dem ve def
    tempo: 92, root: 62, scale: [0, 1, 4, 5, 7, 8, 10], chords: [[0, 7], [0, 7], [5, 12], [7, 14]],
    lead: 'sawtooth', leadCut: 2200, density: 0.7, pluck: true, drone: true, drum: true
  }
});

// Bölge → ortam sesi karışımı (0–1)
const BIOMES = Object.freeze({
  ova: { wind: 0.25, birds: 0.35 },
  orman: { wind: 0.35, birds: 0.6, leaves: 0.3 },
  nehir: { wind: 0.22, birds: 0.45 },  // (FAZ 12, kullanıcı) dere/çayır: hışırtılı su katmanı kaldırıldı, çayır sesi
  dag: { wind: 0.8, birds: 0.05 },
  koy: { wind: 0.15, birds: 0.3, village: 0.35 },
  sehir: { crowd: 0.55, village: 0.15 },
  deniz: { gulls: 0.3, wind: 0.2, birds: 0.1 },   // (FAZ 12, kullanıcı) "şş şş" dalga katmanı kaldırıldı; martı ve rüzgâr kaldı
  sessiz: {}
});

export class AudioManager {
  #settings;
  #ctx = null;
  #master; #music; #nature; #sfx;
  #noise = null;      // beyaz gürültü tamponu
  #brown = null;      // kahverengi gürültü tamponu
  #beds = {};         // sürekli ortam katmanları: { gain }
  #biome = 'sessiz';
  #mix = {};          // aralıklı ortam olaylarının sıklığı (kuş, köy, martı)
  #timer = null;
  #next = 0;          // müzikte sıradaki vuruşun zamanı
  #beat = 0;
  #rng = rngFrom(Date.now());
  #walk = 0;          // melodinin bulunduğu basamak
  #files = {};        // data/sesler.json: { radyo: { orman: 'assets/ses/x.mp3' } }
  #fileEl = null;
  #fileGain = null;   // dosyadan çalan parçalar için (üretilen müzikten daha yüksek kaydedilmiş olabilir)
  #genUntil = 0;      // üretilen parçanın bitiş zamanı (Oyun Radyosu sıradakine geçer)
  #history = [];      // çalınan parçalar (geri tuşu, karışıkta yakında tekrar olmasın)
  #listeners = new Set();
  #lastSfx = {};
  #weather = null;
  #weatherKey = '';

  constructor(settings, files = {}) {
    this.#settings = settings;
    this.#files = files ?? {};
  }

  get ready() { return Boolean(this.#ctx); }

  // İlk dokunuş/tuşta çağrılır: ses motorunu kurar, müziği başlatır
  unlock() {
    if (this.#ctx) { if (this.#ctx.state === 'suspended') this.#ctx.resume(); return; }
    const AC = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.#ctx = ctx;
    this.#master = ctx.createGain();
    this.#master.connect(ctx.destination);
    for (const name of ['music', 'nature', 'sfx']) {
      const g = ctx.createGain();
      g.connect(this.#master);
      if (name === 'music') this.#music = g; else if (name === 'nature') this.#nature = g; else this.#sfx = g;
    }
    this.#noise = this.#buffer(2, () => Math.random() * 2 - 1);
    let last = 0;
    this.#brown = this.#buffer(3, () => { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; return last * 3.5; });
    this.#makeBeds();
    this.applySettings();
    const biome = this.#biome; this.#biome = null; this.setBiome(biome); // açılmadan önce söylenen bölge
    this.#next = ctx.currentTime + 0.2;
    this.#timer = setInterval(() => this.#tick(), 60);
    // Sekme arkaya geçince sus, öne gelince sür (telefon pili)
    document.addEventListener?.('visibilitychange', () => {
      if (!this.#ctx) return;
      if (document.visibilityState === 'hidden') { this.#ctx.suspend(); this.#fileEl?.pause(); } else { this.#ctx.resume(); this.#syncFile(); }
    });
  }

  // Ayarlar değişince ses düzeyleri ve radyo
  applySettings() {
    if (!this.#ctx) return;
    const s = this.#settings;
    const on = s.get('sound') !== false;
    const v = (k, d) => Math.max(0, Math.min(100, Number(s.get(k) ?? d))) / 100;
    const t = this.#ctx.currentTime;
    this.#master.gain.setTargetAtTime(on ? 0.9 : 0, t, 0.05);
    this.#music.gain.setTargetAtTime(0.32 * v('musicVolume', 64) ** 1.5, t, 0.1);
    this.#nature.gain.setTargetAtTime(0.9 * v('natureVolume', 45) ** 1.5, t, 0.1);
    this.#sfx.gain.setTargetAtTime(0.8 * v('sfxVolume', 80) ** 1.5, t, 0.05);
    this.#syncFile();
  }

  // ---------------- Oyun Radyosu (FAZ 11.9.1, kullanıcı) ----------------
  // Tek liste: kullanıcının parçaları (data/sesler.json > parcalar, assets/ses/) + oyunun ürettiği kanallar.
  // Karışık (varsayılan) ya da sırayla çalar; dosya bitince, üretilen parça 3 dakika sonra sıradakine geçer.
  // Ayarlar: radioTrack (parça kimliği), radioShuffle, radioPaused.
  get tracks() {
    const files = (this.#files?.parcalar ?? []).filter((p) => p?.dosya).map((p, i) => ({ id: `d${i}`, ad: p.ad ?? p.dosya, dosya: p.dosya }));
    const gen = ['oto', 'orman', 'nehir', 'yayla', 'han'].map((id) => ({ id: `u_${id}`, uret: id }));
    return [...files, ...gen];
  }

  get currentTrack() {
    const list = this.tracks;
    return list.find((t) => t.id === this.#settings.get('radioTrack')) ?? list[0];
  }

  get radioPaused() { return this.#settings.get('radioPaused') === true; }
  get radioShuffle() { return this.#settings.get('radioShuffle') !== false; }

  onRadioChange(cb) { this.#listeners.add(cb); return () => this.#listeners.delete(cb); }
  #emit() { for (const cb of this.#listeners) { try { cb(this.currentTrack); } catch { /* arayüz kapanmış olabilir */ } } }

  playTrack(id) {
    const t = this.tracks.find((x) => x.id === id);
    if (!t) return;
    const cur = this.currentTrack;
    if (cur && cur.id !== id) this.#history = [...this.#history, cur.id].slice(-12);
    this.#settings.set('radioTrack', id);
    this.#settings.set('radioPaused', false);
    this.#genUntil = 0;
    this.#syncFile();
    this.#emit();
  }

  nextTrack() {
    const list = this.tracks, cur = this.currentTrack;
    let pick;
    if (this.radioShuffle && list.length > 1) {
      const recent = new Set([...this.#history.slice(-Math.min(6, list.length - 2)), cur?.id]);
      const pool = list.filter((t) => !recent.has(t.id));
      pick = (pool.length ? pool : list.filter((t) => t.id !== cur?.id))[Math.floor(this.#rng() * (pool.length || list.length - 1))];
    } else {
      pick = list[(list.findIndex((t) => t.id === cur?.id) + 1) % list.length];
    }
    if (pick) this.playTrack(pick.id);
  }

  prevTrack() {
    const prev = this.#history.pop();
    if (!prev) return this.playTrack(this.currentTrack?.id);
    this.#settings.set('radioTrack', prev);
    this.#genUntil = 0;
    this.#syncFile();
    this.#emit();
  }

  toggleRadio() {
    this.#settings.set('radioPaused', !this.radioPaused);
    this.#syncFile();
    this.#emit();
  }

  setShuffle(on) { this.#settings.set('radioShuffle', Boolean(on)); this.#emit(); }

  // Ana menüde kullanıcının parçalarından biri çalsın (üretilen kanal çalıyorsa değiştirir)
  menuMusic() {
    const cur = this.currentTrack;
    const files = this.tracks.filter((t) => t.dosya);
    if (cur?.uret && files.length) this.playTrack(files[Math.floor(this.#rng() * files.length)].id);
  }

  // Üretilen müziğin kanalı (dosya çalıyorsa ya da radyo durduysa yok)
  get station() {
    if (this.radioPaused) return 'sessiz';
    const cur = this.currentTrack;
    if (!cur?.uret) return 'sessiz';
    if (cur.uret !== 'oto') return cur.uret;
    return { nehir: 'nehir', deniz: 'nehir', dag: 'yayla', koy: 'han', sehir: 'han', orman: 'orman', ova: 'orman' }[this.#biome] ?? 'orman';
  }

  // ---------------- Müzik ----------------
  #tick() {
    const ctx = this.#ctx;
    if (!ctx || ctx.state !== 'running') return;
    this.#scheduleBirds();
    // Oyun Radyosu: üretilen parça süresini doldurunca sıradakine geç
    const cur = this.currentTrack;
    if (cur?.uret && !this.radioPaused) {
      if (!this.#genUntil) this.#genUntil = ctx.currentTime + 180;
      else if (ctx.currentTime > this.#genUntil) { this.nextTrack(); return; }
    }
    const st = STATIONS[this.station];
    if (!st) return; // sessizlik ya da dosyadan çalan parça
    const beatLen = 60 / st.tempo / 2; // sekizlik
    while (this.#next < ctx.currentTime + 0.25) {
      this.#playBeat(st, this.#beat, this.#next, beatLen);
      this.#next += beatLen;
      this.#beat++;
    }
    if (this.#next < ctx.currentTime) this.#next = ctx.currentTime + 0.05;
  }

  #playBeat(st, beat, t, len) {
    const bar = Math.floor(beat / 8);
    const inBar = beat % 8;
    const chord = st.chords[bar % st.chords.length];
    const rest = bar % 16 >= 12; // (FAZ 11.9) her 16 ölçüde dört ölçü nefes: müzik daha az yorar
    // Akor dolgusu / dem
    if (inBar === 0) {
      if (st.drone) {
        this.#tone({ f: midi(st.root - 24), type: 'sine', t, dur: len * 8, a: 0.3, r: 0.4, vol: 0.18, bus: this.#music });
        this.#tone({ f: midi(st.root - 17), type: 'sine', t, dur: len * 8, a: 0.3, r: 0.4, vol: 0.1, bus: this.#music });
      } else {
        for (const n of chord) this.#tone({ f: midi(st.root - 12 + n), type: 'triangle', t, dur: len * 8, a: 0.6, r: 0.9, vol: 0.06, bus: this.#music });
      }
      this.#tone({ f: midi(st.root - 24 + chord[0]), type: 'triangle', t, dur: len * 3, a: 0.02, r: 0.3, vol: 0.16, bus: this.#music });
    }
    if (inBar === 4 && !st.drone) this.#tone({ f: midi(st.root - 24 + chord[0]), type: 'triangle', t, dur: len * 3, a: 0.02, r: 0.3, vol: 0.12, bus: this.#music });
    // Def: düm (1) – tek (4, 6)
    if (st.drum && !rest) {
      if (inBar === 0 || inBar === 3) this.#hit({ t, f: 90, vol: 0.22, dur: 0.18, bus: this.#music });
      if (inBar === 4 || inBar === 6) this.#hit({ t, f: 900, vol: 0.06, dur: 0.05, noise: true, bus: this.#music });
    }
    // Melodi: basamaklar arasında yumuşak yürüyüş
    if (rest || this.#rng() > st.density || inBar % 2 === 1 && this.#rng() < 0.5) return;
    const steps = st.scale.length;
    this.#walk = Math.max(0, Math.min(steps * 2 - 1, this.#walk + Math.round((this.#rng() - 0.5) * 3)));
    if (inBar === 0 && this.#rng() < 0.6) this.#walk = st.scale.indexOf(chord[0] % 12) >= 0 ? st.scale.indexOf(chord[0] % 12) + steps : this.#walk;
    const note = st.root + Math.floor(this.#walk / steps) * 12 + st.scale[this.#walk % steps];
    const dur = len * (this.#rng() < 0.3 ? 3 : 1.6);
    if (st.pluck) this.#pluck({ f: midi(note), t, dur, vol: 0.16 });
    else this.#tone({ f: midi(note), type: st.lead, t, dur, a: 0.02, r: 0.25, vol: 0.07, cut: st.leadCut, vib: 5, bus: this.#music });
  }

  // Oyun Radyosu: çalan parça dosyaysa tek bir <audio> öğesiyle çalar (ses düzeyi müzik kanalına bağlı)
  #syncFile() {
    if (!this.#ctx) return;
    const cur = this.currentTrack;
    if (!cur?.dosya || this.radioPaused) { this.#fileEl?.pause(); return; }
    if (!this.#fileEl) {
      const el = new Audio();
      el.preload = 'auto';
      el.addEventListener('ended', () => this.nextTrack());
      el.addEventListener('error', () => setTimeout(() => this.nextTrack(), 800)); // bozuk ya da bulunamayan dosya: geç
      this.#fileGain = this.#ctx.createGain();
      this.#fileGain.gain.value = 2.4;
      this.#ctx.createMediaElementSource(el).connect(this.#fileGain).connect(this.#music);
      this.#fileEl = el;
    }
    const src = encodeURI(cur.dosya);
    if (this.#fileEl.dataset.src !== src) { this.#fileEl.dataset.src = src; this.#fileEl.src = src; }
    if (this.#fileEl.paused) this.#fileEl.play().catch(() => {});
  }


  // ---------------- Doğa sesleri ----------------
  #makeBeds() {
    const ctx = this.#ctx;
    const bed = (buf, filter, freq, q, lfoRate, lfoDepth) => {
      const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      const f = ctx.createBiquadFilter(); f.type = filter; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain(); g.gain.value = 0;
      const sway = ctx.createGain(); sway.gain.value = 1;
      const lfo = ctx.createOscillator(); lfo.frequency.value = lfoRate;
      const lg = ctx.createGain(); lg.gain.value = lfoDepth;
      lfo.connect(lg).connect(sway.gain);
      src.connect(f).connect(sway).connect(g).connect(this.#nature);
      src.start(); lfo.start();
      return { gain: g };
    };
    this.#beds.wind = bed(this.#brown, 'lowpass', 520, 0.4, 0.09, 0.45);
    this.#beds.leaves = bed(this.#noise, 'highpass', 3800, 0.5, 0.21, 0.6);
    // (FAZ 12, kullanıcı) su şırıltısı ve dalga katmanları kaldırıldı: sürekli "şş şş" diye rahatsız ediyordu
    this.#beds.crowd = bed(this.#noise, 'bandpass', 420, 1.4, 0.35, 0.4);
    this.#beds.rain = bed(this.#noise, 'highpass', 1400, 0.3, 0.13, 0.15);
  }

  // Yolcunun bulunduğu bölge (GameScreen her çizimde söyler; aynıysa bir şey yapmaz)
  setBiome(name) {
    if (!BIOMES[name] || name === this.#biome) return;
    this.#biome = name;
    if (!this.#ctx) return;
    this.#mix = BIOMES[name];
    this.#applyBeds();
  }

  // Hava (FAZ 11): yağmurda yağmur sesi, karda rüzgâr artar
  setWeather(hava, siddet = 0) {
    const key = `${hava}|${siddet}`;
    if (key === this.#weatherKey) return;
    this.#weatherKey = key;
    this.#weather = { hava, siddet };
    this.#applyBeds();
  }

  #applyBeds() {
    if (!this.#ctx) return;
    const mix = { ...this.#mix };
    const w = this.#weather ?? { hava: 'acik', siddet: 0 };
    mix.rain = w.hava === 'yagmur' ? 0.9 * w.siddet : 0;
    if (w.hava === 'kar') mix.wind = Math.min(1, (mix.wind ?? 0) + 0.5 * w.siddet);
    const t = this.#ctx.currentTime;
    for (const [k, b] of Object.entries(this.#beds)) b.gain.gain.setTargetAtTime((mix[k] ?? 0) * 0.5, t, 1.2);
  }

  // Aralıklı sesler: kuş, köy (tavuk, çekiç), martı
  #scheduleBirds() {
    const m = this.#mix;
    const t = this.#ctx.currentTime + 0.05;
    if (m.birds && Math.random() < m.birds * 0.035) {
      const base = 2200 + Math.random() * 1800;
      const n = 1 + Math.floor(Math.random() * 4);
      for (let i = 0; i < n; i++) this.#chirp(t + i * 0.11, base * (1 + (Math.random() - 0.5) * 0.15), 0.07 + Math.random() * 0.05);
    }
    if (m.village && Math.random() < m.village * 0.02) {
      if (Math.random() < 0.6) for (let i = 0; i < 3; i++) this.#tone({ f: 520 + Math.random() * 120, type: 'square', t: t + i * 0.13, dur: 0.06, a: 0.005, r: 0.04, vol: 0.025, cut: 1400, bus: this.#nature });
      else for (let i = 0; i < 2; i++) this.#hit({ t: t + i * 0.45, f: 180, vol: 0.06, dur: 0.08, bus: this.#nature });
    }
    if (m.gulls && Math.random() < m.gulls * 0.015) {
      for (let i = 0; i < 2; i++) this.#tone({ f: 1300, f2: 800, type: 'sawtooth', t: t + i * 0.32, dur: 0.25, a: 0.02, r: 0.1, vol: 0.03, cut: 1800, bus: this.#nature });
    }
  }

  // ---------------- Efektler ----------------
  // ad: zar, adim, kart, esya, para, konusma, gorev, basarim, kilit, sayfa, ayak (zemin: toprak|cimen|tas|tahta|kar)
  play(name, opt = {}) {
    if (!this.#ctx || this.#ctx.state !== 'running') return;
    const now = this.#ctx.currentTime;
    // Aynı efekt üst üste çalmasın
    if (name !== 'adim' && name !== 'konusma' && this.#lastSfx[name] && now - this.#lastSfx[name] < 0.12) return;
    this.#lastSfx[name] = now;
    const t = now + 0.01;
    const bus = this.#sfx;
    switch (name) {
      case 'zar':
        for (let i = 0; i < 6; i++) this.#hit({ t: t + i * 0.055 + Math.random() * 0.02, f: 1800 + Math.random() * 1500, vol: 0.12, dur: 0.035, noise: true, bus });
        this.#hit({ t: t + 0.38, f: 260, vol: 0.12, dur: 0.07, bus });
        break;
      case 'adim': this.#step(opt.zemin ?? 'toprak', t); break;
      case 'kart': this.#sweep(t, 600, 3200, 0.22, 0.12); this.#tone({ f: 784, type: 'triangle', t: t + 0.18, dur: 0.18, a: 0.01, r: 0.2, vol: 0.06, bus }); break;
      case 'sayfa': this.#sweep(t, 1500, 4500, 0.14, 0.07); break;
      case 'esya': [988, 1319].forEach((f, i) => this.#tone({ f, type: 'triangle', t: t + i * 0.07, dur: 0.16, a: 0.005, r: 0.25, vol: 0.08, bus })); break;
      case 'para': [1568, 2093].forEach((f, i) => this.#tone({ f, type: 'square', t: t + i * 0.06, dur: 0.06, a: 0.002, r: 0.12, vol: 0.04, cut: 5000, bus })); break;
      case 'konusma': this.#tone({ f: opt.f ?? 330, type: 'square', t, dur: 0.035, a: 0.003, r: 0.03, vol: 0.035, cut: 1800, bus }); break;
      // (FAZ 12, kullanıcı) görev başladı: uzaktan çağıran bir boru; görev bitti: zafer nağmesi
      case 'gorev_basladi':
        this.#hit({ t, f: 110, vol: 0.12, dur: 0.16, bus });
        [[392, 0, 0.34], [523, 0.3, 0.3], [587, 0.56, 0.62]].forEach(([f, d, dur]) => {
          this.#tone({ f, type: 'sawtooth', t: t + d, dur, a: 0.04, r: 0.3, vol: 0.05, cut: 1400, vib: 4, bus });
          this.#tone({ f: f / 2, type: 'triangle', t: t + d, dur, a: 0.04, r: 0.3, vol: 0.05, bus });
        });
        break;
      case 'gorev_bitti':
        [523, 659, 784].forEach((f, i) => this.#tone({ f, type: 'square', t: t + i * 0.11, dur: 0.1, a: 0.005, r: 0.08, vol: 0.04, cut: 3500, bus }));
        [523, 659, 784, 1047].forEach((f) => this.#tone({ f, type: 'triangle', t: t + 0.36, dur: 0.7, a: 0.02, r: 0.6, vol: 0.05, vib: 3, bus }));
        this.#hit({ t: t + 0.36, f: 140, vol: 0.1, dur: 0.12, bus });
        this.#sweep(t + 0.36, 3000, 7000, 0.5, 0.03);
        break;
      // (FAZ 11.9.2, kullanıcı) tüccar: tanıyıp geri çevirince alçalan homurtu; üstelenince kapı çarpması; hal hatır: iki neşeli nota
      case 'tanindi':
        [[220, 0], [185, 0.16], [147, 0.32]].forEach(([f, d]) => this.#tone({ f, type: 'square', t: t + d, dur: 0.14, a: 0.01, r: 0.08, vol: 0.05, cut: 900, bus }));
        break;
      case 'ret':
        this.#hit({ t, f: 90, vol: 0.16, dur: 0.12, bus }); this.#hit({ t, f: 1400, vol: 0.05, dur: 0.05, noise: true, bus });
        this.#tone({ f: 130, f2: 98, type: 'sawtooth', t: t + 0.05, dur: 0.25, a: 0.005, r: 0.1, vol: 0.04, cut: 600, bus });
        break;
      case 'selam':
        [[659, 0], [880, 0.1]].forEach(([f, d]) => this.#tone({ f, type: 'triangle', t: t + d, dur: 0.12, a: 0.01, r: 0.15, vol: 0.06, bus }));
        break;
      case 'gorev': [523, 659, 784, 1047].forEach((f, i) => this.#tone({ f, type: 'triangle', t: t + i * 0.09, dur: 0.2, a: 0.01, r: 0.25, vol: 0.08, bus })); break;
      case 'basarim': [784, 988, 1175, 1568, 1976].forEach((f, i) => this.#tone({ f, type: 'square', t: t + i * 0.07, dur: 0.12, a: 0.005, r: 0.3, vol: 0.035, cut: 4000, bus })); break;
      case 'kilit': this.#tone({ f: 180, f2: 120, type: 'square', t, dur: 0.12, a: 0.005, r: 0.05, vol: 0.05, cut: 800, bus }); break;
      case 'sonuc': [659, 880].forEach((f, i) => this.#tone({ f, type: 'triangle', t: t + i * 0.08, dur: 0.1, a: 0.004, r: 0.18, vol: 0.06, bus })); this.#sweep(t, 2500, 5000, 0.08, 0.03); break;
      case 'secim': this.#tone({ f: 660, type: 'triangle', t, dur: 0.06, a: 0.003, r: 0.08, vol: 0.06, bus }); break;
      default: break;
    }
  }

  // Zemine göre adım: toprak/çimen yumuşak, taş tık, tahta oyuk, kar gıcırtı
  #step(ground, t) {
    const bus = this.#sfx;
    const j = 1 + (Math.random() - 0.5) * 0.25;
    switch (ground) {
      case 'tas': this.#hit({ t, f: 2600 * j, vol: 0.05, dur: 0.03, noise: true, bus }); this.#hit({ t, f: 300 * j, vol: 0.04, dur: 0.04, bus }); break;
      case 'tahta': this.#tone({ f: 180 * j, type: 'triangle', t, dur: 0.09, a: 0.002, r: 0.08, vol: 0.12, bus }); this.#hit({ t, f: 1200, vol: 0.03, dur: 0.02, noise: true, bus }); break;
      case 'kar': this.#hit({ t, f: 5000 * j, vol: 0.05, dur: 0.09, noise: true, bus }); break;
      case 'cimen': this.#hit({ t, f: 3200 * j, vol: 0.035, dur: 0.06, noise: true, bus }); break;
      default: this.#hit({ t, f: 700 * j, vol: 0.06, dur: 0.06, noise: true, bus }); this.#hit({ t, f: 110 * j, vol: 0.05, dur: 0.05, bus });
    }
  }

  // ---------------- Yapı taşları ----------------
  #buffer(seconds, fn) {
    const ctx = this.#ctx;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = fn(i);
    return buf;
  }

  #tone({ f, f2 = null, type = 'sine', t, dur, a = 0.01, r = 0.1, vol = 0.1, cut = null, vib = 0, bus }) {
    const ctx = this.#ctx;
    const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
    if (vib) {
      const l = ctx.createOscillator(); l.frequency.value = 5.5; const lg = ctx.createGain(); lg.gain.value = vib;
      l.connect(lg).connect(o.frequency); l.start(t); l.stop(t + dur + r + 0.05);
    }
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + a);
    g.gain.setValueAtTime(vol, t + Math.max(a, dur - 0.01));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + r);
    let node = o;
    if (cut) { const fl = ctx.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = cut; node = node.connect(fl); }
    node.connect(g).connect(bus);
    o.start(t); o.stop(t + dur + r + 0.05);
  }

  // Saz gibi çekilen tel: testere + hızla kapanan süzgeç
  #pluck({ f, t, dur, vol }) {
    const ctx = this.#ctx;
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f;
    const fl = ctx.createBiquadFilter(); fl.type = 'lowpass'; fl.Q.value = 4;
    fl.frequency.setValueAtTime(3500, t); fl.frequency.exponentialRampToValueAtTime(400, t + 0.25);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.3);
    o.connect(fl).connect(g).connect(this.#music);
    o.start(t); o.stop(t + dur + 0.35);
  }

  // Kısa vuruş: gürültü (tık, hışırtı) ya da düşen ton (düm)
  #hit({ t, f, vol, dur, noise = false, bus }) {
    const ctx = this.#ctx;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    if (noise) {
      const s = ctx.createBufferSource(); s.buffer = this.#noise;
      const fl = ctx.createBiquadFilter(); fl.type = 'bandpass'; fl.frequency.value = f; fl.Q.value = 1.2;
      s.connect(fl).connect(g).connect(bus);
      s.start(t, Math.random() * 1.5, dur + 0.02);
    } else {
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(f * 1.8, t); o.frequency.exponentialRampToValueAtTime(f, t + dur * 0.6);
      o.connect(g).connect(bus); o.start(t); o.stop(t + dur + 0.02);
    }
  }

  #sweep(t, f1, f2, dur, vol) {
    const ctx = this.#ctx;
    const s = ctx.createBufferSource(); s.buffer = this.#noise;
    const fl = ctx.createBiquadFilter(); fl.type = 'bandpass'; fl.Q.value = 1.5;
    fl.frequency.setValueAtTime(f1, t); fl.frequency.exponentialRampToValueAtTime(f2, t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + dur * 0.3); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(fl).connect(g).connect(this.#sfx); s.start(t, Math.random(), dur + 0.05);
  }

  #chirp(t, f, dur) {
    this.#tone({ f, f2: f * (Math.random() < 0.5 ? 1.35 : 0.75), type: 'sine', t, dur, a: 0.005, r: 0.03, vol: 0.025, bus: this.#nature });
  }

  static get stations() { return ['oto', 'orman', 'nehir', 'yayla', 'han', 'sessiz']; } // üretilen kanallar (Oyun Radyosu'nda parça)
  static get biomes() { return Object.keys(BIOMES); }
}
