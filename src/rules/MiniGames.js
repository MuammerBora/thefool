// BUDALA — Mini oyunlar (FAZ 11.9.2, kullanıcı): Taş Kağıt Makas, Zar 21, Aşık.
// Kazanmak ya da kaybetmek önemli değil (kullanıcı); kazanana küçük bir keyif (+1 İrade, VARSAYILAN).
// İki taraf: "biz" (yolcu) ve "onlar" (rakip). Rakip bir tanıdıksa hamlesini zar seçer; eşinle oynarken iki taraf da insandır.
//
// - tkm: üç el. Taş makası kırar, makas kâğıdı keser, kâğıt taşı sarar. Çok el alan kazanır.
// - zar21: sırayla zar atılır (1-6), atılan toplanır; "Dur" diyen bekler. 21'i geçen yanar (VARSAYILAN: geçen kaybeder).
//          İkisi de durunca 21'e yakın olan kazanır. Rakip (tanıdık) 17'ye varınca durur.
// - asik: aşık kemiği üçer kez atılır. Yüzler: tava 1, çukur 2, çık 3, tök 4 puan (tava ve çukur sık, çık ve tök seyrek düşer).
//         Çok puan toplayan kazanır.

export const GameKind = Object.freeze({ TKM: 'tkm', ZAR21: 'zar21', ASIK: 'asik' });
const TKM_BEATS = Object.freeze({ tas: 'makas', makas: 'kagit', kagit: 'tas' });
const TKM_MOVES = Object.keys(TKM_BEATS);
const ASIK_FACES = Object.freeze([['tava', 1, 0.35], ['cukur', 2, 0.35], ['cik', 3, 0.15], ['tok', 4, 0.15]]);
export const ASIK_NAMES = Object.freeze({ tava: 'tava', cukur: 'çukur', cik: 'çık', tok: 'tök' });
export const TKM_NAMES = Object.freeze({ tas: 'Taş', kagit: 'Kâğıt', makas: 'Makas' });

export class MiniGames {
  // def: { tur, rakip, bayrak? } · ikiKisi: eşle oynanıyorsa (rakibin hamlesini de insan seçer)
  static start(def, { ikiKisi = false } = {}) {
    const g = { tur: def.tur, rakip: def.rakip, bayrak: def.bayrak ?? null, ikiKisi, el: 0, biz: 0, onlar: 0, bitti: false, sonuc: null, gecmis: [] };
    if (def.tur === GameKind.ZAR21) Object.assign(g, { bizDur: false, onlarDur: false, sira: 'biz' });
    if (def.tur === GameKind.ASIK) Object.assign(g, { atis: 3, sira: 'biz' });
    if (def.tur === GameKind.TKM) Object.assign(g, { eller: 3, bekleyen: null });
    return g;
  }

  // Ekrandaki seçenekler: [{ id, etiket }]
  static options(g) {
    if (g.bitti) return [];
    if (g.tur === GameKind.TKM) return TKM_MOVES.map((m) => ({ id: `mo_${m}`, etiket: TKM_NAMES[m] }));
    if (g.tur === GameKind.ZAR21) return [{ id: 'mo_at', etiket: 'Zar at' }, { id: 'mo_dur', etiket: 'Dur' }];
    return [{ id: 'mo_at', etiket: 'Aşığı at' }];
  }

  static #die(rng) { return 1 + (Math.floor(rng() * 6) % 6); }

  static #asik(rng) {
    let x = rng();
    for (const [face, pts, w] of ASIK_FACES) { if (x < w) return { face, pts }; x -= w; }
    return { face: 'tava', pts: 1 };
  }

  // Bir hamle. side: 'biz' | 'onlar' (yalnız iki kişilikte 'onlar' insandır). Dönen: { metin, bitti, sonuc }
  static play(g, moveId, rng = Math.random, side = 'biz') {
    if (g.bitti) throw new Error('Oyun bitti.');
    const move = String(moveId).replace(/^mo_/, '');
    const name = (s) => (s === 'biz' ? 'Sen' : g.rakip);
    let text = '';
    if (g.tur === GameKind.TKM) {
      if (!TKM_MOVES.includes(move)) throw new Error(`Geçersiz hamle: ${move}`);
      // İki kişilikte önce biri seçer (gizli), sonra öteki; tanıdık rakip hemen seçer
      if (g.ikiKisi && side === 'biz' && !g.bekleyen) { g.bekleyen = move; return { metin: `${name('biz')} seçti. Sıra ${g.rakip}'da.`, bitti: false, bekliyor: true }; }
      const ours = g.ikiKisi ? g.bekleyen : move;
      const theirs = g.ikiKisi ? move : TKM_MOVES[Math.floor(rng() * 3) % 3];
      g.bekleyen = null;
      g.el += 1;
      const win = TKM_BEATS[ours] === theirs ? 'biz' : TKM_BEATS[theirs] === ours ? 'onlar' : null;
      if (win) g[win] += 1;
      text = `${g.el}. el: ${TKM_NAMES[ours]} – ${TKM_NAMES[theirs]}. ${win ? `${name(win) === 'Sen' ? 'Eli sen aldın' : `Eli ${g.rakip} aldı`}` : 'Berabere'} (${g.biz}–${g.onlar})`;
      const left = g.eller - g.el;
      if (left <= 0 || g.biz > g.onlar + left || g.onlar > g.biz + left) MiniGames.#finish(g, g.biz - g.onlar);
    } else if (g.tur === GameKind.ZAR21) {
      const turn = g.ikiKisi ? g.sira : 'biz';
      const stopKey = turn === 'biz' ? 'bizDur' : 'onlarDur';
      if (move === 'at') {
        const d = MiniGames.#die(rng);
        g[turn] += d;
        text = `${name(turn)} ${d} attı: ${g[turn]}.`;
        if (g[turn] > 21) { text += ` ${turn === 'biz' ? 'Sen yandın' : `${g.rakip} yandı`}!`; MiniGames.#finish(g, turn === 'biz' ? -1 : 1); return MiniGames.#out(g, text); }
        if (g[turn] === 21) { g[stopKey] = true; text += ' Tam 21!'; }
      } else if (move === 'dur') {
        g[stopKey] = true;
        text = `${name(turn)} ${g[turn]}'de durdu.`;
      } else throw new Error(`Geçersiz hamle: ${move}`);
      if (g.ikiKisi) {
        const other = turn === 'biz' ? 'onlar' : 'biz';
        if (!g[other === 'biz' ? 'bizDur' : 'onlarDur']) g.sira = other;
      } else if (g.bizDur) {
        // Tanıdık rakip: 17'ye varana dek atar
        const rolls = [];
        while (g.onlar < 17) { const d = MiniGames.#die(rng); g.onlar += d; rolls.push(d); }
        text += ` ${g.rakip} attı: ${rolls.join(', ')} → ${g.onlar}.`;
        g.onlarDur = true;
        if (g.onlar > 21) { text += ` ${g.rakip} yandı!`; MiniGames.#finish(g, 1); return MiniGames.#out(g, text); }
      }
      if (g.bizDur && g.onlarDur) MiniGames.#finish(g, (21 - g.onlar) - (21 - g.biz));
    } else {
      if (move !== 'at') throw new Error(`Geçersiz hamle: ${move}`);
      const sides = g.ikiKisi ? [g.sira] : ['biz', 'onlar'];
      const parts = [];
      for (const s of sides) {
        const r = MiniGames.#asik(rng);
        g[s] += r.pts;
        parts.push(`${name(s)}: ${ASIK_NAMES[r.face]} (+${r.pts})`);
      }
      if (!g.ikiKisi || g.sira === 'onlar') g.el += 1;
      if (g.ikiKisi) g.sira = g.sira === 'biz' ? 'onlar' : 'biz';
      text = `${parts.join(' · ')} → ${g.biz}–${g.onlar}`;
      if (g.el >= g.atis) MiniGames.#finish(g, g.biz - g.onlar);
    }
    return MiniGames.#out(g, text);
  }

  static #finish(g, diff) {
    g.bitti = true;
    g.sonuc = diff > 0 ? 'kazan' : diff < 0 ? 'kaybet' : 'berabere';
  }

  static #out(g, text) {
    g.gecmis.push(text);
    return { metin: text, bitti: g.bitti, sonuc: g.sonuc };
  }

  // Sonuç cümlesi
  static ending(g) {
    if (!g.bitti) return '';
    if (g.sonuc === 'berabere') return 'Berabere! İkiniz de güldünüz.';
    if (g.ikiKisi) return g.sonuc === 'kazan' ? 'Kazandın! Rakibin rövanş istiyor.' : `${g.rakip} kazandı! Bir dahakine.`;
    return g.sonuc === 'kazan' ? `Kazandın! ${g.rakip} elini sıktı: "Bir dahakine!"` : `${g.rakip} kazandı, ama oyunun keyfi ikinize de yetti.`;
  }

  // Görevini bitirdiğin, oyun oynayabileceğin tanıdıkların yerleri (haritadaki küçük zar)
  static npcNodes(player, list) {
    const flags = player?.story?.flags ?? {};
    if (!flags.oyun_ustasi) return [];
    const story = player.story;
    const met = (id) => Boolean(story.done?.[id] || story.used?.[id]?.length);
    return list.filter((n) => (n.bayrak ? flags[n.bayrak] : met(n.konustu))).map((n) => n.yer);
  }
}
