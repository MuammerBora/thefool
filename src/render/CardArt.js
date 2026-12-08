// BUDALA — Kart resimleri (FAZ 11, 7. adım). Her karta 64×24 piksel küçük bir sahne, kodla (resim dosyası yok, indirme yok).
// Destenin teması + kart başlığındaki sözcüklere göre özel ayrıntı (yaşlı adam, kale, göl, ulu ağaç, at, köprü, ayna…).
// Kullanıcı: "hep koyu renkleri tercih etmek istemiyorum" → gökler ve zeminler açık, sıcak tonlarda. Kart başına bir kez çizilir.

const W = 64, H = 24;
const cache = new Map();

function hash(s) {
  let h = 2166136261;
  for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

// Deste: [gök üst, gök alt, zemin, zemin koyu]
const PALETTES = {
  1: ['#f6dfb0', '#f3c98a', '#9cbf6a', '#6f9a48'],   // Karşılaşmalar: sıcak öğleden sonra
  2: ['#dff1d0', '#bfe3a8', '#8fc46a', '#5f9e4a'],   // Fırsatlar: taze yeşil
  3: ['#e8d2c8', '#c9a89a', '#a89070', '#7a6650'],   // Talihsizlikler: tozlu, bulutlu
  4: ['#eadcf2', '#d4bfe6', '#b0c48a', '#86a06a'],   // İkilemler: lila gök
  5: ['#d8e6f6', '#b8cfea', '#a0b8a8', '#748c80'],   // Bilinmeyenler: soğuk mavi
  6: ['#fbf1d6', '#f1dca4', '#b8d08a', '#8ab06a'],   // Alageyik: altın sabah
  7: ['#dfe2ea', '#bfc4d2', '#9aa094', '#6e7468'],   // Kurt: gri alacakaranlık (koyu değil)
  8: ['#fff3c4', '#f6d97a', '#a6cc6a', '#78a848'],   // Şans: parlak sarı
  9: ['#f4e2c4', '#e2c49a', '#c0a070', '#8a6a44']    // Tüccar: pazar toprağı
};

// Kart sahnesi (tuval). deckId, card: { id, title }
export function cardArt(deckId, card, scale = 5) {
  const key = `${deckId}|${card.id}|${scale}`;
  if (cache.has(key)) return cache.get(key);
  const c = document.createElement('canvas');
  c.width = W * scale; c.height = H * scale;
  c.className = 'card-art';
  const g = c.getContext('2d');
  const px = (x, y, w, h, color) => { g.fillStyle = color; g.fillRect(Math.round(x) * scale, Math.round(y) * scale, Math.max(1, Math.round(w)) * scale, Math.max(1, Math.round(h)) * scale); };
  draw(px, deckId, card, hash(`${deckId}:${card.id}`));
  cache.set(key, c);
  return c;
}

function draw(px, deck, card, h) {
  const [sky1, sky2, ground, groundDark] = PALETTES[deck] ?? PALETTES[1];
  const title = (card.title ?? '').toLocaleLowerCase('tr');
  const has = (...words) => words.some((w) => title.includes(w));
  const r = (n) => ((h >>> (n * 3)) & 7) / 7; // 0–1 arası tutarlı rastgele
  // (FAZ 11.9.2, kullanıcı: "görsel çeşitliliği artırılmalı") Kart başına değişen: günün saati, manzara, hava
  const tod = h % 4; // 0 sabah, 1 öğle, 2 ikindi, 3 akşam
  const tint = [['#f8e8c8', '#f6d6a8'], null, ['#f6d2a0', '#eab27a'], ['#e8b8a0', '#c89aa8']][tod];
  const s1 = tint && deck !== 3 && deck !== 7 ? tint[0] : sky1, s2 = tint && deck !== 3 && deck !== 7 ? tint[1] : sky2;
  px(0, 0, W, 8, s1); px(0, 8, W, 6, s2);
  // Güneş/ay: saate göre yükseklik
  if (deck === 7 || tod === 3) { px(50, 2, 5, 5, '#f4f2ea'); px(51, 1, 3, 1, '#f4f2ea'); px(49, 3, 1, 3, '#f4f2ea'); }
  else if (deck !== 3) { const sy = [6, 1, 4, 9][tod]; px(52 - r(1) * 10, sy + 1, 5, 5, '#fff2b8'); px(53 - r(1) * 10, sy, 3, 7, '#fff2b8'); }
  for (let i = 0; i < 2 + (h % 3); i++) { const x = (r(i + 2) * 50 + i * 17) % 58; px(x, 2 + i * 2, 8, 2, '#ffffff'); px(x + 2, 1 + i * 2, 4, 1, '#ffffff'); }
  // Uzak manzara: başlığa göre dağ, deniz, orman ya da tepeler; yoksa karttan karta değişen biri
  const scene = has('deniz', 'sahil', 'kıyı', 'gelgit', 'gemi', 'sandal', 'çan') ? 'deniz'
    : has('dağ', 'geçit', 'sırt', 'kanyon', 'kartal', 'gözetleme', 'kaya', 'heyelan', 'kar ') || title.startsWith('kar') ? 'dag'
    : has('orman', 'ağaç', 'çınar', 'odun', 'avcı', 'kurt') ? 'orman'
    : ['tepe', 'dag', 'orman', 'tepe', 'ova'][(h >>> 7) % 5];
  if (scene === 'dag') {
    for (let k = 0; k < 4; k++) { const cx = 6 + k * 16 + r(k + 8) * 6, hh = 6 + r(k + 9) * 5; for (let y = 0; y < hh; y++) px(cx - y * 0.9, 14 - hh + y, y * 1.8 + 1, 1, y < 2 ? '#eef0f4' : groundDark); }
  } else if (scene === 'orman') {
    for (let x = 0; x < W; x += 5) { const hh = 3 + ((x * 7 + h) % 4); px(x + 1, 14 - hh, 3, hh, '#3e6a3a'); px(x, 14 - hh + 1, 5, hh - 1, '#4a7a42'); }
  } else if (scene === 'ova') {
    px(0, 12, W, 2, groundDark);
  } else {
    for (let x = 0; x < W; x += 4) { const hh = 2 + Math.round((Math.sin(x / 7 + r(4) * 6) + 1) * 2); px(x, 14 - hh, 4, hh, groundDark); }
  }
  px(0, 14, W, 10, ground);
  if (scene === 'deniz') { px(0, 12, W, 4, '#5a8ab8'); for (let i = 0; i < 6; i++) px((i * 11 + h) % W, 13 + (i % 2), 3, 1, '#d8ecfa'); px(0, 16, W, 1, '#e6d4a0'); }
  for (let i = 0; i < 10; i++) px((i * 7 + r(5) * 9) % W, 16 + (i % 3) * 2, 1, 1, groundDark); // çimen
  // Yol: kartın kendi kıvrımıyla (bazılarında yok)
  const road = deck !== 6 && deck !== 5 && (h >>> 11) % 4 !== 0;
  const bend = ((h >>> 13) % 5) - 2;
  if (road) { for (let y = 14; y < 24; y++) { const w = 4 + (y - 14); px(30 - w / 2 + (y - 14) * 0.6 * bend * 0.5 + bend * 2, y, w, 1, '#d8bc84'); } }
  // Hava: akşam ateşböcekleri, bazen kuş sürüsü
  if (tod === 3) for (let i = 0; i < 5; i++) px((i * 13 + h) % W, 15 + (i * 3) % 7, 1, 1, '#fff6a0');
  if ((h >>> 15) % 3 === 0) for (let i = 0; i < 3; i++) { const bx = 10 + i * 5 + r(12) * 20, by = 3 + (i % 2); px(bx, by, 1, 1, '#3a3a3a'); px(bx + 1, by - 1, 1, 1, '#3a3a3a'); px(bx + 2, by, 1, 1, '#3a3a3a'); }

  // --- Deste teması ---
  const figure = (x, y, cloth, hat = null, old = false) => {
    px(x, y - 6, 3, 2, '#f1c79b'); px(x, y - 7, 3, 1, old ? '#d8d4cc' : '#5a3a22');
    if (hat) px(x - 1, y - 8, 5, 1, hat);
    px(x - 1, y - 4, 5, 3, cloth); px(x, y - 1, 1, 1, '#3b2a1e'); px(x + 2, y - 1, 1, 1, '#3b2a1e');
    if (old) { px(x + 4, y - 6, 1, 6, '#7a4b25'); }
  };
  // (FAZ 11.9.2) Başlıkta kendi ayrıntısı olan kartta destenin ortak simgesi (kapı, tabela, kese, geyik, kurt) çoğunlukla çizilmez
  const MOTIF = ['usta', 'kamp', 'sığınak', 'ateş', 'kuyu', 'çeşme', 'mektup', 'kitap', 'bilgi', 'çocuk', 'kadın', 'dul', 'şifacı', 'sarhoş', 'düğün', 'şenlik', 'hasat',
    'gemi', 'sandal', 'mezar', 'çan', 'fener', 'bal', 'kese', 'cüzdan', 'tüccar', 'kervan', 'heybe', 'geyik', 'kuzu', 'hayvan', 'yanan', 'göz', 'gölge', 'rüya', 'sis',
    'saat', 'zaman', 'çete', 'hırsız', 'ganimet', 'kaçak', 'şair', 'büyücü', 'gizemli', 'değirmen', 'zar', 'ekmek', 'erzak', 'taşkın', 'nehir', 'göl', 'ağaç', 'çınar',
    'köprü', 'ayna', 'harita', 'kapı', 'kale', 'köy', 'asker', 'avcı', 'tekerlek', 'at ', 'kaya', 'fırtına', 'yağmur'];
  const own = MOTIF.some((w) => title.includes(w)) && (h >>> 17) % 4 !== 0;
  if (!own || ![4, 5, 6, 7, 8].includes(deck)) switch (deck) {
    case 1: figure(22 + r(6) * 6, 22, ['#7a3a2e', '#3d6a9a', '#5a7a3a'][h % 3], null, has('yaşlı', 'ihtiyar')); if (has('gezgin', 'yol arkadaşı', 'köylü')) figure(36, 21, '#8a6a2a'); break;
    case 2: // Fırsatlar: sandık yalnız sandıklı kartlarda; ötekilerde karttan karta değişen bir fırsat
      if (has('sandık', 'zula', 'heybe', 'eyer') || (!has('usta', 'kitap', 'bal', 'şifacı', 'kamp', 'şenlik', 'iz', 'yol', 'geçit', 'kaya', 'taş') && h % 3 === 0)) {
        px(40, 17, 9, 5, '#8a5a32'); px(40, 16, 9, 2, '#a8743e'); px(43, 18, 3, 2, '#f0c840'); px(41, 15, 2, 1, '#ffef9a'); px(46, 14, 1, 1, '#ffef9a');
      } else if (has('yol', 'geçit', 'taş', 'kaya') || h % 3 === 1) { // yol taşı / tabela
        px(44, 12, 2, 10, '#7a4b25'); px(39, 12, 9, 3, '#c9a46a'); px(47, 13, 1, 1, '#c9a46a'); px(46, 16, 7, 2, '#c9a46a'); px(52, 16, 1, 1, '#c9a46a');
      } else { // meyveli ağaç
        px(44, 12, 2, 10, '#5a3a22'); px(39, 7, 12, 6, '#4a8a42'); px(41, 5, 8, 2, '#5a9a4a');
        for (let i = 0; i < 5; i++) px(40 + i * 2, 8 + (i % 2) * 2, 1, 1, '#c8402e');
      }
      break;
    case 3: // Talihsizlikler: bulutlu gök; yağmur ve şimşek yalnız fırtınalı kartlarda ya da arada bir
      px(0, 0, W, 9, '#b8b2ac');
      if (has('fırtına', 'taşkın', 'gelgit', 'sağanak', 'yağmur', 'kar') || h % 3 === 0) { for (let i = 0; i < 14; i++) px((i * 5 + r(7) * 5) % W, 6 + (i % 4) * 3, 1, 2, '#6f8aa8'); px(22, 1, 2, 4, '#f6e27a'); px(21, 4, 2, 3, '#f6e27a'); }
      else for (let i = 0; i < 4; i++) px((i * 15 + r(8) * 9) % W, 2 + (i % 2) * 2, 10, 3, '#8e8a86');
      break;
    case 4: px(31, 9, 2, 13, '#7a4b25'); px(20, 10, 11, 3, '#c9a46a'); px(19, 11, 1, 1, '#c9a46a'); px(33, 13, 11, 3, '#c9a46a'); px(44, 14, 1, 1, '#c9a46a'); break;
    case 5: px(26, 6, 12, 16, '#8a8478'); px(28, 8, 8, 14, '#2a3a6a'); for (let i = 0; i < 6; i++) px(29 + (i * 3) % 7, 9 + i * 2, 1, 1, '#f6f0c0'); break;
    case 6: px(8, 16, 22, 5, '#5a9ac8'); px(10, 17, 4, 1, '#d8ecfa'); px(20, 19, 5, 1, '#d8ecfa');
      px(38, 15, 8, 4, '#c89a62'); px(45, 12, 3, 4, '#c89a62'); px(46, 10, 1, 2, '#6b4a2a'); px(48, 10, 1, 2, '#6b4a2a'); px(39, 19, 1, 3, '#8a5a32'); px(44, 19, 1, 3, '#8a5a32'); break;
    case 7: px(34, 13, 18, 6, '#7a756b'); px(34, 12, 18, 1, '#a8a294');
      // Kayanın üstünde, aya bakan kurt (koyu gri, açık karın, sarı göz)
      px(39, 7, 9, 4, '#4a4a54'); px(40, 10, 7, 1, '#9a9aa4'); px(46, 4, 4, 4, '#4a4a54'); px(49, 6, 2, 1, '#4a4a54');
      px(46, 3, 1, 1, '#4a4a54'); px(48, 3, 1, 1, '#4a4a54'); px(48, 5, 1, 1, '#f0d070');
      px(40, 11, 1, 2, '#3a3a42'); px(46, 11, 1, 2, '#3a3a42'); px(36, 6, 3, 2, '#4a4a54'); px(35, 5, 1, 1, '#4a4a54'); break;
    case 8: // Şans: kese, nal ya da dört yapraklı yonca (karttan karta)
      if (h % 3 === 0) { px(38, 18, 6, 4, '#a8743e'); px(39, 17, 4, 1, '#7a4b25'); px(40, 16, 2, 1, '#c8402e'); px(45, 21, 2, 1, '#f0c840'); }
      else if (h % 3 === 1) { px(38, 14, 2, 7, '#9a9aa4'); px(46, 14, 2, 7, '#9a9aa4'); px(39, 20, 8, 2, '#9a9aa4'); px(39, 15, 1, 1, '#5a5a64'); px(46, 15, 1, 1, '#5a5a64'); }
      else { for (const [dx, dy] of [[0, -3], [0, 3], [-3, 0], [3, 0]]) px(42 + dx, 16 + dy, 3, 3, '#4aa040'); px(43, 17, 1, 1, '#2a6a2a'); px(43, 19, 1, 4, '#3a7a30'); }
      for (let i = 0; i < 4; i++) px(34 + i * 4, 13 - (i % 2) * 2, 1, 1, '#fff6b0');
      break;
    case 9: px(36, 11, 16, 2, '#c8553d'); px(36, 13, 16, 1, '#efe8da'); px(37, 14, 1, 7, '#7a4b25'); px(50, 14, 1, 7, '#7a4b25'); px(36, 18, 16, 3, '#a8743e');
      px(39, 16, 2, 2, '#d9b03a'); px(42, 16, 2, 2, '#5a9a4a'); px(45, 16, 2, 2, '#c8553d'); figure(30, 22, '#6b4f2a', '#4a4a4a'); break;
    default: break;
  }
  // --- Başlığa göre özel ayrıntı ---
  if (has('köy')) {
    const ruin = has('terk', 'yıkık', 'boş');
    for (const [x, w] of [[4, 8], [14, 7]]) {
      px(x, 12, w, 5, ruin ? '#9a948a' : '#d6b47e');
      if (ruin) { px(x, 11, 3, 1, '#6a5a4a'); px(x + w - 2, 10, 2, 2, '#6a5a4a'); }
      else { px(x - 1, 9, w + 2, 3, '#a8473a'); px(x + w - 3, 7, 1, 2, '#5a4a3e'); }
      px(x + Math.floor(w / 2), 14, 1, 3, '#3b2a1e');
    }
  }
  if (has('kale')) { px(6, 7, 14, 9, '#8a8478'); for (let i = 0; i < 4; i++) px(6 + i * 4, 6, 2, 1, '#8a8478'); px(11, 11, 4, 5, '#3b2a1e'); }
  if (has('göl')) { px(4, 17, 18, 4, '#5a9ac8'); px(7, 18, 4, 1, '#d8ecfa'); }
  if (has('ağaç', 'çınar')) { px(10, 6, 3, 10, '#5a3a22'); px(4, 2, 15, 6, '#3a7a3e'); px(6, 0, 11, 3, '#4a8a42'); }
  if (has('köprü')) { px(2, 18, 26, 3, '#5a9ac8'); px(6, 15, 16, 2, '#8a5a32'); px(6, 14, 1, 1, '#5a3a1e'); px(21, 14, 1, 1, '#5a3a1e'); }
  if (has('ayna')) { px(8, 8, 7, 11, '#c9a46a'); px(9, 9, 5, 9, '#d8ecfa'); px(10, 10, 2, 3, '#ffffff'); }
  if (has('at ', 'at taciri', 'atlı') || title.startsWith('at')) { px(8, 16, 8, 3, '#8a5a32'); px(15, 13, 3, 4, '#8a5a32'); px(9, 19, 1, 3, '#5a3a1e'); px(14, 19, 1, 3, '#5a3a1e'); }
  if (has('harita')) { px(8, 15, 10, 6, '#efe3cc'); px(9, 16, 3, 1, '#a8473a'); px(13, 18, 4, 1, '#5a7a3a'); px(7, 15, 1, 6, '#c9a46a'); }
  if (has('fırtına', 'yağmur')) for (let i = 0; i < 18; i++) px((i * 7) % W, 3 + (i * 5) % 18, 1, 2, '#8aa8c8');
  if (has('kapı') && deck !== 5) { px(6, 8, 8, 14, '#7a4b25'); px(12, 15, 1, 1, '#f0c840'); }
  if (has('heyelan', 'kaya')) { px(6, 10, 5, 4, '#7a756b'); px(12, 13, 4, 3, '#8a8478'); px(4, 15, 3, 2, '#6a655b'); }
  if (has('tekerlek')) { px(10, 15, 6, 6, '#7a4b25'); px(12, 17, 2, 2, '#efe3cc'); }
  if (has('avcı')) figure(14, 22, '#5a6a3a', '#5a3a22');
  if (has('asker')) { figure(12, 22, '#4a5a3a', '#7c776c'); px(17, 13, 1, 9, '#7a7468'); }
  // (FAZ 11.9.2) Daha çok başlık ayrıntısı
  const campfire = (x, y) => { px(x, y, 6, 1, '#5a3a22'); px(x + 1, y - 1, 4, 1, '#7a4b25'); px(x + 2, y - 4, 2, 3, '#f0a030'); px(x + 2, y - 5, 1, 1, '#f8e070'); px(x + 3, y - 3, 1, 1, '#c8402e'); };
  if (has('usta', 'zanaat', 'tamirci')) { campfire(44, 21); figure(38, 22, '#6b4f2a', null, true); px(48, 19, 4, 2, '#c9a46a'); px(49, 18, 2, 1, '#a8743e'); }
  if (has('kamp', 'sığınak', 'ateş')) { campfire(16, 21); px(4, 15, 9, 6, '#a8743e'); px(6, 13, 5, 2, '#c9a46a'); px(8, 12, 1, 1, '#c9a46a'); }
  if (has('kuyu', 'çeşme')) { px(8, 15, 8, 6, '#8a847a'); px(8, 15, 8, 1, '#b0aaa0'); px(8, 9, 1, 6, '#5a3a22'); px(15, 9, 1, 6, '#5a3a22'); px(7, 8, 10, 2, '#a8573a'); px(11, 11, 1, 3, '#c9b98a'); }
  if (has('mektup')) { px(6, 15, 9, 6, '#f4ecd8'); px(6, 15, 9, 1, '#c9b98a'); px(7, 16, 3, 3, '#c9b98a'); px(10, 17, 2, 2, '#a8473a'); }
  if (has('kitap', 'bilgi', 'harita') && !has('haritacı')) { px(8, 16, 8, 5, '#7a3a2e'); px(9, 16, 6, 4, '#f4ecd8'); px(12, 16, 1, 4, '#c9b98a'); }
  if (has('çocuk')) { figure(10, 22, '#d07a9a'); figure(16, 22, '#5a9ac8'); if (has('uçurtma')) { px(20, 3, 4, 4, '#c8402e'); px(21, 4, 2, 2, '#f0c840'); for (let i = 0; i < 8; i++) px(19 - i, 7 + i, 1, 1, '#5a3a22'); } }
  if (has('kadın', 'dul', 'şifacı')) figure(12, 22, '#9a4a6a', '#e8e2d0');
  if (has('sarhoş', 'uyuyan')) { px(8, 19, 10, 3, '#6b4f2a'); px(17, 18, 3, 3, '#f1c79b'); px(4, 20, 3, 2, '#7a3a2e'); px(20, 15, 2, 1, '#ffffff'); px(22, 13, 2, 1, '#ffffff'); }
  if (has('düğün', 'şenlik', 'hasat')) { for (let i = 0; i < 9; i++) px(2 + i * 7, 2 + (i % 2), 3, 2, ['#c8402e', '#f0c840', '#5a9ac8'][i % 3]); px(0, 1, W, 1, '#7a4b25'); }
  if (has('gemi', 'sandal')) { px(8, 9, 14, 3, '#7a4b25'); px(14, 2, 1, 7, '#5a3a22'); px(10, 3, 4, 5, '#f4ecd8'); px(15, 3, 4, 5, '#efe3cc'); }
  if (has('mezar')) { px(10, 13, 5, 8, '#8a8478'); px(11, 12, 3, 1, '#8a8478'); px(12, 15, 1, 3, '#5a554c'); }
  if (has('çan')) { px(9, 6, 6, 6, '#c8a040'); px(8, 12, 8, 1, '#a88020'); px(11, 13, 2, 1, '#7a5a20'); px(12, 4, 1, 2, '#5a3a22'); }
  if (has('fener')) for (let i = 0; i < 4; i++) { px(8 + i * 6, 12 - i, 2, 2, '#f8e070'); px(8 + i * 6, 14 - i, 2, 1, '#5a3a22'); }
  if (has('bal')) { px(8, 15, 6, 5, '#c88a20'); px(8, 14, 6, 1, '#7a4b25'); px(15, 11, 1, 1, '#f0c840'); px(18, 9, 1, 1, '#f0c840'); }
  if (has('kese', 'cüzdan')) { px(10, 17, 6, 5, '#8a5a32'); px(11, 16, 4, 1, '#5a3a22'); px(17, 20, 2, 1, '#f0c840'); px(8, 21, 2, 1, '#f0c840'); }
  if (has('tüccar', 'kervan', 'heybe')) { px(6, 16, 10, 4, '#8a5a32'); px(5, 14, 12, 2, '#c8553d'); px(7, 20, 1, 2, '#5a3a1e'); px(14, 20, 1, 2, '#5a3a1e'); }
  if (has('kurt') && deck !== 7) { px(8, 16, 8, 3, '#5a5a64'); px(15, 14, 3, 3, '#5a5a64'); px(15, 13, 1, 1, '#5a5a64'); px(17, 15, 1, 1, '#f0d070'); px(9, 19, 1, 2, '#3a3a42'); px(14, 19, 1, 2, '#3a3a42'); }
  if (has('geyik')) { px(8, 15, 8, 4, '#c89a62'); px(15, 12, 3, 4, '#c89a62'); px(15, 9, 1, 3, '#6b4a2a'); px(17, 9, 1, 3, '#6b4a2a'); px(14, 9, 1, 1, '#6b4a2a'); px(18, 9, 1, 1, '#6b4a2a'); px(9, 19, 1, 3, '#8a5a32'); px(14, 19, 1, 3, '#8a5a32'); }
  if (has('kuzu', 'hayvan')) { px(10, 17, 6, 3, '#efe8da'); px(15, 15, 3, 3, '#efe8da'); px(16, 16, 1, 1, '#222'); px(11, 20, 1, 2, '#5a3a1e'); px(14, 20, 1, 2, '#5a3a1e'); }
  if (has('yanan')) { px(8, 10, 12, 8, '#d6b47e'); px(7, 7, 14, 3, '#a8473a'); for (let i = 0; i < 5; i++) px(8 + i * 3, 4 + (i % 2) * 2, 2, 4, i % 2 ? '#f0a030' : '#c8402e'); }
  if (has('göz', 'gölge', 'rüya', 'sis')) { px(6, 9, 14, 7, 'rgba(255,255,255,0.55)'); if (has('göz')) { px(11, 11, 4, 3, '#efe8da'); px(12, 11, 2, 3, '#3a5a8a'); } }
  if (has('saat', 'zaman')) { px(9, 8, 8, 8, '#c9a46a'); px(10, 9, 6, 6, '#f4ecd8'); px(13, 10, 1, 3, '#3b2a1e'); px(13, 12, 2, 1, '#3b2a1e'); }
  if (has('çete', 'hırsız', 'ganimet', 'kaçak')) { figure(10, 22, '#2a2a2a', '#7a2e2e'); figure(16, 22, '#3a3a3a'); }
  if (has('şair', 'büyücü', 'gizemli', 'herif')) { figure(12, 22, has('büyücü') ? '#5a4a7a' : '#2f5a5a', has('büyücü') ? '#5a4a7a' : null); if (has('büyücü')) for (let i = 0; i < 4; i++) px(8 + i * 4, 10 - (i % 2) * 2, 1, 1, '#f8e070'); }
  if (has('değirmen')) { px(8, 9, 7, 10, '#d6b47e'); px(7, 7, 9, 2, '#8a4a2a'); px(11, 4, 1, 9, '#7a4b25'); px(7, 8, 9, 1, '#7a4b25'); }
  if (has('zar')) { px(10, 16, 4, 4, '#f4ecd8'); px(11, 17, 1, 1, '#222'); px(12, 18, 1, 1, '#222'); px(16, 17, 4, 4, '#f4ecd8'); px(18, 19, 1, 1, '#c8402e'); }
  if (has('ekmek', 'erzak')) { px(9, 17, 7, 3, '#c88a40'); px(10, 16, 5, 1, '#e0a850'); px(11, 17, 1, 1, '#a86a30'); px(13, 17, 1, 1, '#a86a30'); }
  if (has('taşkın', 'nehir', 'sazlık', 'dere')) { px(0, 19, W, 3, '#5a9ac8'); for (let i = 0; i < 5; i++) px((i * 13 + h) % W, 20, 3, 1, '#d8ecfa'); if (has('sazlık')) for (let i = 0; i < 8; i++) px(4 + i * 3, 15, 1, 4, '#8a9a4a'); }
  // Kenar çizgisi
  px(0, 0, W, 1, 'rgba(0,0,0,0.25)'); px(0, H - 1, W, 1, 'rgba(0,0,0,0.25)');
}
