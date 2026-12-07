// BUDALA — Çevrimiçi oda (FAZ 10, kullanıcı kararları 2026-12-06):
// - Odayı kuran (sahip) modu seçer: Çift (2) ya da Çok kişi (2–4). Davet bağlantısıyla gelenler istek gönderir; sahip onaylar.
// - Koltuk = oyundaki yolcu sırası. Her istemci (sekme) kendi koltuğunda, yalnız kendi sırasında oynar.
// - Oyun bütünüyle "oyun" yolunda durur; sırası gelen her hamleden sonra yeni sürümü yazar (sürüm tutmazsa çakışma).
// - Kopan yolcu: oyun onun sırasında bekler. Aynı tarayıcıdan bağlantıyı açınca koltuk anahtarıyla kendiliğinden döner;
//   başka cihazdan gelirse boş kalan (bağlantısı kopmuş) koltuğunu ister, sahip onaylar.
// Ekran kodu yok; depo (RoomStore) üzerinden çalışır, testlenebilir.

import { GameConfig } from '../core/GameConfig.js';

export const RoomStatus = Object.freeze({ LOBBY: 'lobi', PLAYING: 'oyun' });
export const STALE_MS = 15000;   // bu kadar süre nabız gelmezse koltuk "bağlantı koptu" sayılır
const CODE_CHARS = 'ABCDEFGHJKLMNPRSTUVYZ23456789'; // karışan harfler yok (O/0, I/1)

const now = () => Date.now();

export class Room {
  static path(code, part) {
    return `odalar/${code}/${part}`;
  }

  static newCode(rng = Math.random) {
    return Array.from({ length: 6 }, () => CODE_CHARS[Math.floor(rng() * CODE_CHARS.length)]).join('');
  }

  static newToken(rng = Math.random) {
    return Array.from({ length: 24 }, () => CODE_CHARS[Math.floor(rng() * CODE_CHARS.length)]).join('');
  }

  // Oda kur. Dönen: { code, meta, token } — token sahibin koltuk anahtarı (tarayıcıda saklanır)
  static async create(store, { clientId, name, gender, look = null, modeId, count }, rng = Math.random) {
    const mode = GameConfig.modes[modeId];
    if (!mode || mode.players < 2) throw new Error('Çevrimiçi oda yalnız Çift ya da Çok kişi olur.');
    const max = mode.maxPlayers ?? mode.players;
    const seats = Math.min(max, Math.max(mode.players, count ?? mode.players));
    const token = Room.newToken(rng);
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = Room.newCode(rng);
      const meta = {
        kod: code, mod: modeId, durum: RoomStatus.LOBBY, sahip: clientId, kurulus: now(),
        koltuklar: Array.from({ length: seats }, (_, i) => (i === 0 ? { ad: name, cinsiyet: gender, gorunum: look, istemci: clientId, anahtar: token } : null)),
        istekler: {}
      };
      const r = await store.transact(Room.path(code, 'meta'), (old) => (old ? undefined : meta));
      if (r.committed) return { code, meta: r.value, token };
    }
    throw new Error('Oda kodu bulunamadı, yeniden dene.');
  }

  // Katılma isteği. seat: (oyun başladıysa) geri istenen koltuk. Aynı tarayıcıdan anahtarla gelen kendiliğinden oturur.
  // Dönen: { durum: 'oturdu' | 'bekliyor' | 'dolu' | 'yok', seat? }
  static async request(store, code, { clientId, name, gender, look = null, token = null, seat = null }) {
    let outcome = { durum: 'yok' };
    // Anahtarla dönüş yalnız koltuğun bağlantısı kopmuşsa: aynı tarayıcının başka bir sekmesi bağlı koltuğu alamaz
    const presence = token ? (await store.read(Room.path(code, 'nabiz'))) ?? {} : {};
    await store.transact(Room.path(code, 'meta'), (meta) => {
      if (!meta) { outcome = { durum: 'yok' }; return undefined; }
      const mine = meta.koltuklar.findIndex((s) => s?.istemci === clientId);
      if (mine >= 0) { outcome = { durum: 'oturdu', seat: mine }; return undefined; }
      const byToken = token ? meta.koltuklar.findIndex((s) => s?.anahtar === token && !Room.connected(s, presence)) : -1;
      if (byToken >= 0) {
        meta.koltuklar[byToken].istemci = clientId; // koltuğuna döndü (aynı tarayıcı)
        if (byToken === 0) meta.sahip = clientId;   // sahip de koltuğuyla döner
        outcome = { durum: 'oturdu', seat: byToken };
        return meta;
      }
      const empty = meta.koltuklar.findIndex((s) => !s);
      if (meta.durum === RoomStatus.LOBBY && empty < 0) { outcome = { durum: 'dolu' }; return undefined; }
      if (!name) { outcome = { durum: 'yeni' }; return undefined; } // anahtar tutmadı, adı yok: önce adını yazsın
      meta.istekler[clientId] = { ad: name, cinsiyet: gender, gorunum: look, koltuk: seat, zaman: now() };
      outcome = { durum: 'bekliyor' };
      return meta;
    });
    return outcome;
  }

  // Sahip onaylar: lobide ilk boş koltuk; oyunda istenen (bağlantısı kopmuş) koltuk. Dönen: koltuk sırası
  static async approve(store, code, ownerId, clientId, presence = {}) {
    let seat = -1;
    let error = null;
    await store.transact(Room.path(code, 'meta'), (meta) => {
      if (!meta || meta.sahip !== ownerId) { error = 'Yalnız oda sahibi onaylar.'; return undefined; }
      const req = meta.istekler[clientId];
      if (!req) { error = 'İstek yok.'; return undefined; }
      if (meta.durum === RoomStatus.LOBBY) {
        seat = meta.koltuklar.findIndex((s) => !s);
        if (seat < 0) { error = 'Oda dolu.'; return undefined; }
        meta.koltuklar[seat] = { ad: req.ad, cinsiyet: req.cinsiyet, gorunum: req.gorunum ?? null, istemci: clientId, anahtar: Room.newToken() };
      } else {
        seat = req.koltuk;
        const s = meta.koltuklar[seat];
        if (!s) { error = 'Böyle bir koltuk yok.'; return undefined; }
        if (Room.connected(s, presence)) { error = 'O koltuk şu an bağlı.'; return undefined; }
        s.istemci = clientId;
        s.anahtar = Room.newToken();
      }
      delete meta.istekler[clientId];
      return meta;
    });
    if (error) throw new Error(error);
    return seat;
  }

  static async reject(store, code, ownerId, clientId) {
    await store.transact(Room.path(code, 'meta'), (meta) => {
      if (!meta || meta.sahip !== ownerId || !meta.istekler[clientId]) return undefined;
      delete meta.istekler[clientId];
      (meta.reddedilen ??= {})[clientId] = true;
      return meta;
    });
  }

  // Koltuk bırak (lobide): sahip değilse
  static async leave(store, code, clientId) {
    await store.transact(Room.path(code, 'meta'), (meta) => {
      if (!meta || meta.durum !== RoomStatus.LOBBY) return undefined;
      const i = meta.koltuklar.findIndex((s) => s?.istemci === clientId);
      delete meta.istekler[clientId];
      if (i > 0) meta.koltuklar[i] = null;
      return meta;
    });
  }

  static full(meta) {
    return meta.koltuklar.every(Boolean);
  }

  // Sahip oyunu başlatır: koltuklardan GameState kurulur (çağıran kurar), json ilk sürüm olarak yazılır
  static async start(store, code, ownerId, stateJson) {
    let ok = false;
    const meta0 = await store.read(Room.path(code, 'meta'));
    if (!meta0 || meta0.sahip !== ownerId || meta0.durum !== RoomStatus.LOBBY || !Room.full(meta0)) {
      throw new Error('Oyun başlatılamadı (oda dolu değil ya da sahip değilsin).');
    }
    // Önce oyun yazılır, sonra "başladı": konuklar başladığını görünce oyunu hazır bulur
    await store.transact(Room.path(code, 'oyun'), () => ({ surum: 1, json: stateJson, yazan: ownerId, zaman: now() }));
    await store.transact(Room.path(code, 'meta'), (meta) => {
      if (!meta || meta.sahip !== ownerId || meta.durum !== RoomStatus.LOBBY || !Room.full(meta)) return undefined;
      meta.durum = RoomStatus.PLAYING;
      meta.istekler = {};
      ok = true;
      return meta;
    });
    if (!ok) throw new Error('Oyun başlatılamadı (oda dolu değil ya da sahip değilsin).');
  }

  // Hamleden sonra oyunu yaz. expected: bildiğin son sürüm. Dönen: { ok, surum } — çakışmada ok false ve uzaktaki sürüm
  static async push(store, code, clientId, expected, stateJson) {
    let result = { ok: false, surum: null };
    await store.transact(Room.path(code, 'oyun'), (game) => {
      if (!game || game.surum !== expected) { result = { ok: false, surum: game?.surum ?? null }; return undefined; }
      result = { ok: true, surum: expected + 1 };
      return { surum: expected + 1, json: stateJson, yazan: clientId, zaman: now() };
    });
    return result;
  }

  static async heartbeat(store, code, clientId) {
    await store.transact(Room.path(code, 'nabiz'), (beats) => ({ ...(beats ?? {}), [clientId]: now() }));
  }

  static connected(seat, presence, at = now()) {
    return Boolean(seat?.istemci && presence?.[seat.istemci] && at - presence[seat.istemci] < STALE_MS);
  }

  // Bu istemcinin koltukları (oyundaki yolcu sıraları)
  static seatsOf(meta, clientId) {
    return (meta?.koltuklar ?? []).map((s, i) => (s?.istemci === clientId ? i : -1)).filter((i) => i >= 0);
  }

  // Koltuklardan GameSetup'a gidecek yolcu listesi
  static players(meta) {
    return meta.koltuklar.map((s) => ({ name: s.ad, gender: s.cinsiyet, look: s.gorunum ?? null }));
  }
}
