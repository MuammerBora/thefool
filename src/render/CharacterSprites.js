// BUDALA — Karakter görünümleri (FAZ 11, kullanıcı): katmanlı piksel yolcu.
// Katmanlar: beden (kız/erkek) → kıyafet (ceket, pelerin, mont, gömlek, elbise; renk seçilir) → saç (kısa, uzun, kıvırcık,
// toplu, kazınmış; renk seçilir) → başlık (taç, kovboy şapkası, kasket, kapüşon, bere) → aksesuar (çanta, atkı, kemer, broş)
// + Budala'nın sopaya bağlı bohçası. Dört yön: on (öne), arka, yan (sağa; sola = aynalı çizilir). Her yönde 3 kare:
// 0 duruş, 1 ve 2 yürüyüş. 16×16 ızgara; kodla çizilir, önbelleğe alınır (kare başı yalnız drawImage).

import { PixelSprite } from './PixelSprite.js';
import { Gender } from '../core/Gender.js';
import { CharacterLook } from './CharacterLook.js';

export { Gender };

const SKIN = '#f1c79b';
const EYE = '#2a1a12';
const PANTS = '#4b4a6b';
const SHOE = '#3b2a1e';
const BUNDLE = '#d9b77a';
const BUNDLE_DARK = '#a8834a';
const STICK = '#7a4b25';

function tone(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v) => Math.max(0, Math.min(255, Math.round(v * f)));
  return `#${[c(n >> 16), c((n >> 8) & 255), c(n & 255)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

const cache = new Map();

// Yolcu figürü: 16×16 ızgara, scale kat büyütülmüş tuval
export function characterCanvas(look, gender, dir = 'on', frame = 0, scale = 4) {
  const L = CharacterLook.normalize(look, gender, look?.renk);
  const key = `${CharacterLook.key(L)}|${gender}|${dir}|${frame}|${scale}`;
  if (cache.has(key)) return cache.get(key);
  const c = document.createElement('canvas');
  c.width = 16 * scale; c.height = 16 * scale;
  const g = c.getContext('2d');
  const px = (x, y, w, h, color) => { g.fillStyle = color; g.fillRect(x * scale, y * scale, w * scale, h * scale); };
  drawFigure(px, L, gender === Gender.FEMALE, dir, frame);
  cache.set(key, c);
  return c;
}

function drawFigure(px, L, girl, dir, frame) {
  const cloth = L.renk;
  const dark = tone(cloth, 0.72);
  const light = tone(cloth, 1.18);
  const hair = L.sacRenk;
  const side = dir === 'yan';
  const back = dir === 'arka';

  // --- Bohça ve sopa (arkada kalanlar önce) ---
  if (side) { // omuzdan arkaya: sopa geriye-yukarı, bohça arkada
    px(1, 0, 4, 3, BUNDLE); px(1, 2, 4, 1, BUNDLE_DARK); px(4, 3, 1, 1, STICK); px(5, 4, 1, 1, STICK); px(6, 5, 1, 1, STICK); px(7, 6, 1, 1, STICK);
  } else if (!back) {
    px(11, 0, 4, 3, BUNDLE); px(11, 2, 4, 1, BUNDLE_DARK); px(12, 3, 1, 2, STICK); px(11, 5, 1, 2, STICK); px(11, 7, 1, 2, STICK);
  }
  // Pelerin arkası (yandan ve arkadan görünür)
  if (L.kiyafet === 'pelerin' && (side || back)) {
    if (back) { px(4, 7, 8, 6, dark); px(3, 9, 10, 4, dark); }
    else { px(4, 7, 3, 6, dark); px(3, 10, 2, 3, dark); }
  }

  // --- Bacaklar (yürüyüş) ---
  const legs = girl ? SKIN : PANTS;
  if (side) {
    if (frame === 0) { px(7, 12, 2, 3, legs); px(7, 15, 3, 1, SHOE); }
    else {
      const f1 = frame === 1;
      px(f1 ? 9 : 5, 12, 2, 3, legs); px(f1 ? 9 : 5, 15, 3, 1, SHOE);
      px(f1 ? 6 : 8, 12, 2, 2, tone(legs, 0.85)); px(f1 ? 5 : 8, 14, 3, 1, SHOE);
    }
  } else {
    const lift = (leg) => (frame === 0 ? 0 : (frame === 1) === (leg === 0) ? 1 : 0); // sırayla bir bacak kalkar
    for (const [leg, x] of [[0, 5], [1, 9]]) {
      const up = lift(leg);
      px(x, 12, 2, 3 - up, legs);
      px(x, 15 - up, 2, 1, SHOE);
    }
  }

  // --- Gövde ve kıyafet ---
  const bodyX = side ? 6 : 5, bodyW = side ? 4 : 6;
  if (L.kiyafet === 'elbise') {
    px(bodyX, 7, bodyW, 3, cloth);
    px(side ? 5 : 4, 10, side ? 6 : 8, 2, cloth);
    px(side ? 5 : 4, 12, side ? 6 : 8, 1, dark);
  } else if (L.kiyafet === 'mont') {
    px(side ? 5 : 4, 7, side ? 6 : 8, 5, cloth);
    px(side ? 5 : 4, 9, side ? 6 : 8, 1, dark);
    if (!back && !side) px(7, 7, 2, 5, light);
  } else if (L.kiyafet === 'gomlek') {
    px(bodyX, 7, bodyW, 5, cloth);
    if (!back) px(side ? 8 : 6, 7, side ? 2 : 4, 1, '#efe8da'); // yaka
    if (!back && !side) { px(7, 8, 2, 1, light); px(7, 10, 2, 1, light); }
  } else { // ceket ve pelerin altı
    px(bodyX, 7, bodyW, 5, L.kiyafet === 'pelerin' ? dark : cloth);
    if (L.kiyafet === 'ceket' && !back) {
      if (side) px(9, 8, 1, 3, dark);
      else { px(7, 7, 1, 5, dark); px(8, 7, 1, 1, '#efe8da'); px(6, 9, 1, 1, light); px(6, 10, 1, 1, light); }
    }
  }
  if (L.kiyafet === 'pelerin' && !back) {
    if (side) { px(5, 7, 2, 6, cloth); }
    else { px(4, 7, 2, 6, cloth); px(10, 7, 2, 6, cloth); px(5, 7, 6, 1, cloth); px(7, 7, 2, 1, '#f0c840'); }
  }

  // Kollar (yandan bakışta öne-arkaya sallanır)
  const sleeve = L.kiyafet === 'pelerin' ? dark : cloth;
  if (side) {
    const ax = frame === 1 ? 9 : frame === 2 ? 6 : 8;
    px(ax, 8, 1, 3, sleeve); px(ax, 11, 1, 1, SKIN);
  } else {
    px(4, 7, 1, 4, sleeve); px(11, 7, 1, 4, sleeve);
    px(4, 11, 1, 1, SKIN); px(11, 11, 1, 1, SKIN);
  }

  // Arkadan: bohça sırtta
  if (back) { px(6, 6, 4, 4, BUNDLE); px(6, 9, 4, 1, BUNDLE_DARK); px(7, 5, 2, 1, BUNDLE_DARK); }

  // Aksesuar
  if (L.aksesuar === 'kemer') { px(bodyX, 10, bodyW, 1, '#3b2a1e'); if (!back) px(side ? 8 : 7, 10, side ? 1 : 2, 1, '#f0c840'); }
  if (L.aksesuar === 'atki') { px(side ? 6 : 5, 7, side ? 4 : 6, 1, '#e0c040'); if (!back) px(side ? 9 : 6, 8, 1, 2, '#e0c040'); else px(9, 8, 1, 2, '#e0c040'); }
  if (L.aksesuar === 'canta') {
    if (side) { px(7, 7, 1, 1, '#5a3a22'); px(6, 8, 1, 1, '#5a3a22'); px(4, 9, 3, 3, '#8a5a32'); }
    else if (!back) { for (let i = 0; i < 4; i++) px(5 + i, 7 + i, 1, 1, '#5a3a22'); px(9, 10, 3, 2, '#8a5a32'); }
    else { px(10, 7, 1, 3, '#5a3a22'); px(10, 10, 2, 2, '#8a5a32'); }
  }
  if (L.aksesuar === 'bros' && !back) px(side ? 9 : 6, 8, 1, 1, '#f0d070');

  // --- Baş ---
  const hx = 5, hy = 1; // yüz: x 5–10, y 2–6
  px(hx, hy + 1, 6, 5, SKIN);
  px(7, 6, 2, 1, SKIN); // boyun
  // Saç
  const s = L.sac;
  if (back) {
    if (s === 'kazinmis') { px(5, 1, 6, 5, SKIN); px(5, 1, 6, 2, tone(hair, 1.35)); }
    else { px(5, 1, 6, 5, hair); if (s === 'uzun') px(5, 6, 6, 3, hair); if (s === 'kivircik') { px(4, 1, 8, 5, hair); px(5, 0, 6, 1, hair); } if (s === 'toplu') px(7, 0, 2, 2, tone(hair, 0.8)); }
  } else if (side) {
    if (s === 'kazinmis') px(5, 1, 5, 1, tone(hair, 1.35));
    else {
      px(5, 1, 5, 1, hair); px(5, 2, 2, 3, hair);
      if (s === 'uzun') px(4, 2, 2, 7, hair);
      if (s === 'kivircik') { px(4, 0, 6, 2, hair); px(4, 2, 3, 4, hair); }
      if (s === 'toplu') px(3, 1, 2, 2, hair);
    }
    px(9, 3, 1, 1, EYE); px(11, 4, 1, 1, SKIN); // göz, burun
  } else {
    if (s === 'kazinmis') px(5, 1, 6, 1, tone(hair, 1.35));
    else {
      px(5, 1, 6, 1, hair); px(5, 2, 1, 1, hair); px(10, 2, 1, 1, hair);
      if (s === 'uzun') { px(4, 2, 1, 6, hair); px(11, 2, 1, 6, hair); }
      if (s === 'kivircik') { px(4, 0, 8, 2, hair); px(4, 2, 1, 3, hair); px(11, 2, 1, 3, hair); }
      if (s === 'toplu') { px(7, 0, 2, 1, tone(hair, 0.8)); }
    }
    px(6, 3, 1, 2, EYE); px(9, 3, 1, 2, EYE);
    if (girl) { px(5, 5, 1, 1, '#e8a0a0'); px(10, 5, 1, 1, '#e8a0a0'); }
  }

  // --- Başlık ---
  const b = L.baslik;
  if (b === 'tac') { px(5, 0, 6, 1, '#f0c840'); px(5, -1 + 1, 1, 1, '#f0c840'); px(side ? 6 : 7, 0, 1, 1, '#c8402e'); }
  if (b === 'kovboy') { px(side ? 3 : 3, 1, side ? 10 : 10, 1, '#8a5a32'); px(5, -1 + 1, 6, 1, '#6b4422'); px(5, 1, 6, 1, '#5a3a1e'); }
  if (b === 'kasket') { px(5, 0, 6, 2, '#4a4a4a'); if (side) px(10, 1, 3, 1, '#3a3a3a'); else if (!back) px(5, 2, 6, 1, '#3a3a3a'); }
  if (b === 'bere') { px(5, 0, 6, 2, '#7a2e3a'); px(7, 0, 2, 1, '#efe8da'); }
  // (FAZ 11.9.2) Yalnız yol arkadaşlarında: Bora'nın sarı bareti, Er Kâzım'ın miğferi (yön değişince başla birlikte döner)
  if (b === 'baret') { px(5, 0, 6, 2, '#f2c230'); px(4, 2, side ? 8 : 8, 1, '#d8a820'); if (!back) px(7, 0, 2, 1, '#f8dc70'); }
  if (b === 'migfer') { px(5, 0, 6, 2, '#7c776c'); px(4, 2, 8, 1, '#5e5a52'); px(7, 0, 2, 1, '#a8a296'); if (!back && !side) px(7, 2, 2, 2, '#5e5a52'); }
  if (b === 'kapusonlu') {
    if (back) px(4, 0, 8, 7, dark);
    else if (side) { px(4, 0, 6, 2, dark); px(4, 2, 3, 5, dark); }
    else { px(5, 0, 6, 1, dark); px(4, 1, 1, 6, dark); px(11, 1, 1, 6, dark); px(5, 1, 6, 1, dark); }
  }
}

// ---- Eski arayüz (yol arkadaşı figürleri ve tanı ekranı için; aynı katmanlı çizimden) ----
export function spriteFor(gender, clothesColor, frame = 0) {
  const look = CharacterLook.defaults(gender, clothesColor);
  return {
    width: 16, height: 16,
    drawTo(ctx, x, y, scale) { ctx.drawImage(characterCanvas(look, gender, 'on', frame ? 1 : 0, scale), x, y); }
  };
}

// Menülerde önizleme. look verilmezse cinsiyete göre varsayılan
export function spriteCanvas(gender, clothesColor, scale = 5, look = null, dir = 'on') {
  const c = characterCanvas(look ?? CharacterLook.defaults(gender, clothesColor), gender, dir, 0, scale);
  const copy = document.createElement('canvas');
  copy.className = 'pixel';
  copy.width = c.width; copy.height = c.height;
  copy.getContext('2d').drawImage(c, 0, 0);
  return copy;
}

export { PixelSprite };
