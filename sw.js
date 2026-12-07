// BUDALA — internetsiz çalışma (FAZ 12)
// Oyun dosyaları ilk açılışta saklanır; sonraki açılışlarda önce saklanan sürüm gelir,
// arkadan yenisi indirilip saklanır (bir sonraki açılışta görünür).
// Büyük müzik dosyaları (.mp3) saklanmaz: internet yoksa radyo oyunun kendi müziğine geçer.
// Çevrimiçi oda (başka sunucular) bu dosyaya hiç uğramaz.

const CACHE = 'budala-v1';
const SHELL = ['./', './index.html', './styles/main.css', './src/main.js', './manifest.webmanifest'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('budala-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const LOCAL = /^(localhost|127\.0\.0\.1)$/.test(self.location.hostname);
const skip = (url) => url.origin !== self.location.origin || /\.(mp3|ogg|wav|m4a)$/i.test(url.pathname);

// Sayfa, kendi yüklediği dosyaların listesini yollar: hepsi saklanır (ilk açılış da internetsiz kullanılabilsin)
self.addEventListener('message', (e) => {
  if (e.data?.tur !== 'sakla' || !Array.isArray(e.data.adresler)) return;
  const list = e.data.adresler.filter((a) => { try { return !skip(new URL(a)); } catch { return false; } });
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(list.map((a) =>
    c.match(a).then((hit) => hit || fetch(a).then((r) => (r.ok ? c.put(a, r) : null)).catch(() => null)))),
  ));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (skip(url)) return;
  e.respondWith(caches.open(CACHE).then(async (c) => {
    // Bilgisayarda geliştirirken (localhost) önce yeni dosya: değişiklikler hemen görünsün
    if (LOCAL) {
      try { const r = await fetch(req); if (r.ok && r.type === 'basic') c.put(req, r.clone()); return r; }
      catch { return (await c.match(req, { ignoreSearch: true })) || Response.error(); }
    }
    const hit = await c.match(req, { ignoreSearch: true });
    const fresh = fetch(req).then((r) => { if (r.ok && r.type === 'basic') c.put(req, r.clone()); return r; });
    if (hit) { fresh.catch(() => null); return hit; }
    try { return await fresh; } catch {
      if (req.mode === 'navigate') return (await c.match('./index.html')) || Response.error();
      return Response.error();
    }
  }));
});
