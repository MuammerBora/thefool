// BUDALA — Firebase Realtime Database oda deposu (FAZ 10, 3. adım). RoomStore arayüzüyle aynı: read, transact, watch.
// Her yolun değeri metin olarak saklanır ({ v: "<JSON>" }): Firebase boş dizileri ve null'ları siler, anahtarda "#" gibi
// işaretlere izin vermez (ör. "LLLL25#"); metin olunca oyun durumu olduğu gibi gider gelir.
// Yapılandırma: data/firebase.json (kullanıcı Firebase projesini açınca doldurur). SDK, tarayıcıda gstatic'ten yüklenir.
// Testlerde `api` olarak sahte bir Firebase verilir (tests/net.test.mjs).

const SDK = '10.12.2';

export class FirebaseRoomStore {
  #api;   // { ref(path), get(ref), onValue(ref, cb) → kapat, runTransaction(ref, fn) }

  constructor(api) {
    this.#api = api;
  }

  // Tarayıcıda: Firebase SDK'yı yükle ve depoyu kur
  static async connect(config) {
    const app = await import(`https://www.gstatic.com/firebasejs/${SDK}/firebase-app.js`);
    const rtdb = await import(`https://www.gstatic.com/firebasejs/${SDK}/firebase-database.js`);
    const db = rtdb.getDatabase(app.initializeApp(config), config.databaseURL);
    return new FirebaseRoomStore({
      ref: (path) => rtdb.ref(db, path),
      get: (r) => rtdb.get(r).then((snap) => snap.val()),
      onValue: (r, cb) => rtdb.onValue(r, (snap) => cb(snap.val())),
      runTransaction: (r, fn) => rtdb.runTransaction(r, fn).then((res) => ({ committed: res.committed, value: res.snapshot.val() }))
    });
  }

  static #decode(raw) {
    if (!raw || typeof raw.v !== 'string') return null;
    try { return JSON.parse(raw.v); } catch { return null; }
  }

  async read(path) {
    return FirebaseRoomStore.#decode(await this.#api.get(this.#api.ref(path)));
  }

  async transact(path, fn) {
    const r = this.#api.ref(path);
    // Firebase işlemi önce yereldeki kopyayla (ilk çağrıda çoğu zaman boş) dener; boşta vazgeçersek sunucudakini hiç denemez.
    // Bu yüzden önce sunucudaki değeri dinleyip yerel kopyayı doldururuz.
    await new Promise((resolve) => {
      let off = null;
      off = this.#api.onValue(r, () => { resolve(); queueMicrotask(() => off?.()); });
    });
    let last = null;
    const res = await this.#api.runTransaction(r, (raw) => {
      const before = FirebaseRoomStore.#decode(raw);
      const after = fn(before);
      if (after === undefined) { last = { committed: false, value: before }; return undefined; }
      last = null;
      return { v: JSON.stringify(after) };
    });
    if (!res.committed) return last ?? { committed: false, value: FirebaseRoomStore.#decode(res.value) };
    return { committed: true, value: FirebaseRoomStore.#decode(res.value) };
  }

  watch(path, cb) {
    return this.#api.onValue(this.#api.ref(path), (raw) => cb(FirebaseRoomStore.#decode(raw)));
  }
}
