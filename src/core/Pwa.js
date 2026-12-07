// BUDALA — Telefona kurulabilir uygulama (FAZ 12)
// Yalnız http(s) üzerinde çalışır (dosyayı çift tıklayıp açınca hiçbir şey yapmaz).
// Kayıttan sonra sayfanın yüklediği dosyaları saklaması için hizmet çalışanına yollar.

export function registerPwa() {
  const nav = globalThis.navigator;
  if (!nav?.serviceWorker || !/^https?:$/.test(globalThis.location?.protocol ?? '')) return;
  const sendList = (worker) => {
    if (!worker) return;
    const adresler = performance.getEntriesByType('resource').map((r) => r.name)
      .concat([location.href]);
    worker.postMessage({ tur: 'sakla', adresler });
  };
  const go = () => nav.serviceWorker.register('sw.js', { scope: './' })
    .then(() => nav.serviceWorker.ready).then((reg) => sendList(reg.active))
    .catch(() => { /* kurulamadıysa oyun yine normal çalışır */ });
  if (document.readyState === 'complete') go(); else addEventListener('load', go);
}
