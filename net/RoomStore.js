// BUDALA — Oda deposu (FAZ 10). Çevrimiçi odanın verisi yol (path) → değer biçiminde tutulur:
//   odalar/<KOD>/meta   : oda bilgisi (mod, koltuklar, istekler) — Room.js
//   odalar/<KOD>/oyun   : { surum, json, yazan } — oyunun tamamı (sırası gelen yazar)
//   odalar/<KOD>/nabiz  : { <istemci>: zaman } — kim bağlı
// Arayüz (hepsi Promise): read(path), transact(path, fn) → fn(eski) yeni değeri döner (undefined: vazgeç), watch(path, cb) → kapat.
// Uygulamalar: MemoryRoomStore (testler), LocalRoomStore (aynı tarayıcıda sekmeler arası; hesapsız deneme),
// FirebaseRoomStore (3. adım; kullanıcı Firebase projesi açınca).

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

export class MemoryRoomStore {
  #data = new Map();
  #watchers = new Map(); // path -> Set(cb)

  async read(path) {
    return clone(this.#data.get(path) ?? null);
  }

  async transact(path, fn) {
    const before = clone(this.#data.get(path) ?? null);
    const after = fn(before);
    if (after === undefined) return { committed: false, value: before };
    this.#data.set(path, clone(after));
    this.#emit(path);
    return { committed: true, value: clone(after) };
  }

  watch(path, cb) {
    if (!this.#watchers.has(path)) this.#watchers.set(path, new Set());
    this.#watchers.get(path).add(cb);
    queueMicrotask(() => cb(clone(this.#data.get(path) ?? null)));
    return () => this.#watchers.get(path)?.delete(cb);
  }

  #emit(path) {
    const value = this.#data.get(path) ?? null;
    for (const cb of this.#watchers.get(path) ?? []) cb(clone(value));
  }
}

// Aynı tarayıcının sekmeleri arasında: veri localStorage'da, değişiklik haberi BroadcastChannel ile.
// Gerçek çevrimiçi değil; iki sekmede (ya da iki pencerede) odayı denemek için.
export class LocalRoomStore {
  #prefix = 'budala.yerel_oda.';
  #channel;
  #watchers = new Map();
  #lock = Promise.resolve();

  constructor() {
    this.#channel = new BroadcastChannel('budala-oda');
    // Değer haberle birlikte gelir: sekmeler arası localStorage gecikmeli görünebilir, haber ondan önce varabilir
    this.#channel.onmessage = (e) => this.#emit(e.data?.path, e.data?.value);
  }

  async read(path) {
    return this.#get(path);
  }

  async transact(path, fn) {
    // Sekme içinde sıraya koy; sekmeler arası çakışma localStorage'ın tek iş parçacıklı yazımıyla pratikte olmaz
    const run = async () => {
      const before = this.#get(path);
      const after = fn(clone(before));
      if (after === undefined) return { committed: false, value: before };
      localStorage.setItem(this.#prefix + path, JSON.stringify(after));
      this.#emit(path, after);
      this.#channel.postMessage({ path, value: after });
      return { committed: true, value: clone(after) };
    };
    const result = this.#lock.then(run);
    this.#lock = result.catch(() => {});
    return result;
  }

  watch(path, cb) {
    if (!this.#watchers.has(path)) this.#watchers.set(path, new Set());
    this.#watchers.get(path).add(cb);
    queueMicrotask(() => cb(this.#get(path)));
    return () => this.#watchers.get(path)?.delete(cb);
  }

  #get(path) {
    try { return JSON.parse(localStorage.getItem(this.#prefix + path) ?? 'null'); } catch { return null; }
  }

  #emit(path, given) {
    if (!path) return;
    const value = given === undefined ? this.#get(path) : given;
    for (const cb of this.#watchers.get(path) ?? []) cb(clone(value));
  }
}
