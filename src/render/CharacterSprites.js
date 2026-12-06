// BUDALA — Karakter görünümleri
// Şimdilik sembolik 16x16 figürler. FAZ 11'de kıyafet, saç, taç gibi süsler buraya katman olarak eklenecek.
// Yeni görünüm = yeni matris; çizim kodu (PixelSprite) değişmez.

import { PixelSprite } from './PixelSprite.js';
import { Gender } from '../core/Gender.js';

export { Gender };

// Erkek Budala: kısa saç, pantolon, omzunda sopaya bağlı bohça
const MALE_ROWS = [
  '....hhhh....bbb.',
  '...hhhhhh..bbbbb',
  '...hsssss..bbbbb',
  '...sesses...bbb.',
  '...sssss...k....',
  '....sss...k.....',
  '...ccccc.k......',
  '..ccccccsk......',
  '..ccccccc.......',
  '..s.ccccc.......',
  '....ccccc.......',
  '....pp.pp.......',
  '....pp.pp.......',
  '....pp.pp.......',
  '...ff..ff.......',
  '................'
];

// Kız Budala: omuza inen saç, etek, aynı bohça
const FEMALE_ROWS = [
  '....hhhh....bbb.',
  '...hhhhhh..bbbbb',
  '..hhsssssh.bbbbb',
  '..hsessesh..bbb.',
  '..hsssssh..k....',
  '..h.sss.h.k.....',
  '..hccccc.k......',
  '..ccccccsk......',
  '..ccccccc.......',
  '..s.ccccc.......',
  '...cccccc.......',
  '...cccccc.......',
  '....ss.ss.......',
  '....ss.ss.......',
  '...ff..ff.......',
  '................'
];

// Yürüme karesi: bacaklar açık (iki kare sırayla çizilince yürüyormuş gibi görünür)
const MALE_STEP_ROWS = [
  ...MALE_ROWS.slice(0, 11),
  '...pp..pp.......',
  '...pp...pp......',
  '..pp....pp......',
  '..ff.....ff.....',
  '................'
];
const FEMALE_STEP_ROWS = [
  ...FEMALE_ROWS.slice(0, 12),
  '...ss...ss......',
  '..ss.....ss.....',
  '..ff.....ff.....',
  '................'
];

const BASE_PALETTE = Object.freeze({
  h: '#5a3a22', // saç
  s: '#f1c79b', // ten
  e: '#2a1a12', // göz
  c: '#c8553d', // giysi (oyuncu rengiyle değişir)
  p: '#4b4a6b', // pantolon
  f: '#3b2a1e', // ayakkabı
  b: '#d9b77a', // bohça
  k: '#7a4b25'  // sopa
});

const ROWS_BY_GENDER = Object.freeze({
  [Gender.MALE]: [MALE_ROWS, MALE_STEP_ROWS],
  [Gender.FEMALE]: [FEMALE_ROWS, FEMALE_STEP_ROWS]
});

// Oyuncunun cinsiyetine ve rengine göre figür üretir. frame 1 = yürüme karesi
export function spriteFor(gender, clothesColor, frame = 0) {
  const frames = ROWS_BY_GENDER[gender] ?? ROWS_BY_GENDER[Gender.MALE];
  const rows = frames[frame] ?? frames[0];
  return new PixelSprite(rows, { ...BASE_PALETTE, c: clothesColor ?? BASE_PALETTE.c });
}

// Figürü kendi canvas'ında çizer (menülerde önizleme için)
export function spriteCanvas(gender, clothesColor, scale = 5) {
  const sprite = spriteFor(gender, clothesColor);
  const canvas = document.createElement('canvas');
  canvas.className = 'pixel';
  canvas.width = sprite.width * scale;
  canvas.height = sprite.height * scale;
  sprite.drawTo(canvas.getContext('2d'), 0, 0, scale);
  return canvas;
}
