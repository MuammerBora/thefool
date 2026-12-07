// BUDALA — Konuşma portreleri (FAZ 11, 3. adım). 20×20 piksel, kodla çizilir (resim dosyası yok).
// Her karakter kimliğinden tutarlı bir yüz: ten, saç, giysi rengi; bilinen karakterlere başlık ve süs
// (Bora'nın sarı bareti, Miray'ın tacı, Rıfat Bey'in kasketi ve bıyığı, kadının kavuğu…). Kareler: göz kırpma, konuşma (ağız açık).

const P = 3; // bir piksel = 3 ekran pikseli (60×60 portre)
const SKINS = ['#f0c8a0', '#e3b48a', '#d29c72', '#c08a62', '#f3d2b4'];
const HAIRS = ['#3b2a1e', '#5a3a22', '#7a4a26', '#1f1a16', '#a8743e', '#c9a46a'];
const CLOTHES = ['#3d6a9a', '#7a3a2e', '#4a7a3a', '#6b4f2a', '#5a4a7a', '#8a6a2a', '#2f5a5a', '#9a4a6a'];

const FEMALE = new Set(['tuana', 'sapkaci', 'fenerci', 'alici_ebe', 'alici_hanci', 'alici_anne', 'mektuplu_kiz', 'dul_kadin', 'camasirci', 'cocugun_annesi', 'hekim_wf', 'ressam', 'vet_miray']);
const OLD = new Set(['gazi', 'kaptan', 'fenerci', 'demirci_dayi', 'yasli_adam', 'alici_ebe', 'hikayeci', 'bilge_dilenci', 'koy_muhtari', 'kadi', 'kadi_wf', 'kahya', 'sahaf', 'lonca_ustasi', 'alici_demirci', 'kervanbasi']);
const CHILD = new Set(['kayip_cocuk', 'sokak_cocugu']);
const LOOK = {
  muh_bora: { hat: 'baret' },
  vet_miray: { hat: 'tac', hair: '#7a4a26', long: true },
  rifat: { hat: 'kasket', moustache: true },
  mimar_selim: { glasses: true, tie: true, clothes: '#3a3a44' },
  galerici: { hat: 'bere', moustache: true },
  ressam: { hat: 'bere', long: true },
  kumarbaz: { hat: 'fotr', moustache: true },
  riza: { scar: true, moustache: true, clothes: '#2a2a2a' },
  cete_basi: { hat: 'bandana', scar: true },
  kapkac_basi: { hat: 'bandana', patch: true },
  yarali_asker: { hat: 'migfer', scar: true },
  zabita: { hat: 'kasket', clothes: '#2f4a6a' },
  gece_bekcisi: { hat: 'kasket', moustache: true, clothes: '#2f3a4a' },
  kadi: { hat: 'kavuk', beard: true }, kadi_wf: { hat: 'kavuk', beard: true },
  hekim: { hat: 'kavuk' },
  tellal: { hat: 'fes', moustache: true }, calgici: { hat: 'fes' },
  gezgin_ozan: { hat: 'kulah', beard: true },
  yasli_adam: { beard: true }, bilge_dilenci: { beard: true }, hikayeci: { beard: true }, kervanbasi: { beard: true, hat: 'kavuk' },
  alici_demirci: { moustache: true, clothes: '#4a3a2a' }, firinci: { hat: 'asci', moustache: true },
  alici_ebe: { hat: 'yazma' }, dul_kadin: { hat: 'yazma', clothes: '#2a2a2a' }, camasirci: { hat: 'yazma' },
  cocugun_annesi: { hat: 'yazma' }, alici_anne: { hat: 'yazma' }, alici_hanci: { long: true },
  hekim_wf: { long: true, clothes: '#e8e2d0' }, mektuplu_kiz: { long: true },
  kale_hayaleti: { ghost: true },
  yigit: { eagle: true, clothes: '#7a3a2e', hair: '#1f1a16' },
  gecit_zabiti: { hat: 'migfer', moustache: true, clothes: '#4a5a3a' },
  asker: { hat: 'migfer', clothes: '#4a5a3a' },
  fenerci: { hat: 'yazma', clothes: '#2f4a6a' },
  tuana: { long: true, hair: '#3b2a1e', clothes: '#d07a9a' },
  gazi: { hat: 'kasket', moustache: true, clothes: '#4a5a3a' },
  yabanci_cilgin: { hat: 'bere', clothes: '#c8402e', glasses: true },
  kaptan: { hat: 'kasket', beard: true, clothes: '#2e4a6a' },
  erzakci: { moustache: true, clothes: '#6b4f2a' },
  mirasci_kardes: { moustache: true, clothes: '#5a4a7a' },
  demirci_dayi: { beard: true, clothes: '#4a3a2a' }
};

function hash(s) {
  let h = 2166136261;
  for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

const cache = new Map();

// id: karakter kimliği ya da 'yolcu:<cinsiyet>:<renk>'. frame: { blink, talk }
export function portraitCanvas(id, frame = {}) {
  const key = `${id}|${frame.blink ? 1 : 0}|${frame.talk ? 1 : 0}`;
  if (cache.has(key)) return cache.get(key);
  const c = document.createElement('canvas');
  c.width = 20 * P; c.height = 20 * P;
  c.className = 'portrait-canvas';
  draw(c.getContext('2d'), traits(id), frame);
  cache.set(key, c);
  return c;
}

function traits(id) {
  const h = hash(id);
  if (String(id).startsWith('yolcu:')) {
    const [, gender, color] = String(id).split(':');
    return { female: gender === 'kiz' || gender === 'female' || gender === 'F', skin: SKINS[h % 2], hair: HAIRS[h % 3], clothes: color || '#c8553d', long: gender !== 'erkek' && gender !== 'male', bg: '#cfe0f0' };
  }
  const look = LOOK[id] ?? {};
  const female = FEMALE.has(id);
  const old = OLD.has(id);
  return {
    female, old, child: CHILD.has(id),
    skin: look.ghost ? '#dfe6ee' : SKINS[h % SKINS.length],
    hair: old ? '#d8d4cc' : (look.hair ?? HAIRS[(h >> 3) % HAIRS.length]),
    clothes: look.clothes ?? CLOTHES[(h >> 6) % CLOTHES.length],
    long: look.long ?? (female && !look.hat),
    bg: ['#e8dcc0', '#d8e4d0', '#e4d4d0', '#d4dce8'][(h >> 9) % 4],
    ...look
  };
}

function draw(g, t, frame) {
  const px = (x, y, w, h, color) => { g.fillStyle = color; g.fillRect(x * P, y * P, w * P, h * P); };
  px(0, 0, 20, 20, t.bg);
  if (t.ghost) g.globalAlpha = 0.7;
  const top = t.child ? 6 : 4;          // başın üst sınırı (çocuk daha aşağıda)
  // Omuzlar ve giysi
  px(3, 16, 14, 4, t.clothes);
  px(2, 17, 16, 3, t.clothes);
  if (t.tie) { px(9, 16, 2, 4, '#a8473a'); px(8, 16, 4, 1, '#e8e2d0'); }
  // Uzun saç (arkada)
  if (t.long) px(4, top + 1, 12, 12, t.hair);
  // Boyun ve yüz
  px(8, top + 10, 4, 3, t.skin);
  px(5, top + 1, 10, 10, t.skin);
  px(6, top + 11, 8, 1, t.skin);
  // Saç (önde)
  if (!['kavuk', 'yazma', 'migfer'].includes(t.hat)) {
    px(5, top, 10, 2, t.hair);
    px(4, top + 1, 2, t.long ? 6 : 3, t.hair);
    px(14, top + 1, 2, t.long ? 6 : 3, t.hair);
    if (t.female && !t.long) px(4, top + 1, 1, 6, t.hair);
  }
  // Gözler (kırpınca çizgi)
  const ey = top + 5;
  if (frame.blink) { px(7, ey + 1, 2, 1, '#3b2a1e'); px(11, ey + 1, 2, 1, '#3b2a1e'); }
  else { px(7, ey, 2, 2, '#ffffff'); px(11, ey, 2, 2, '#ffffff'); px(8, ey, 1, 2, '#1f1a16'); px(12, ey, 1, 2, '#1f1a16'); }
  if (t.patch) { px(10, ey - 1, 4, 3, '#1f1a16'); px(5, ey - 2, 10, 1, '#1f1a16'); }
  if (t.glasses) { px(6, ey - 1, 4, 1, '#222'); px(10, ey - 1, 4, 1, '#222'); px(6, ey + 2, 4, 1, '#222'); px(10, ey + 2, 4, 1, '#222'); }
  // Kaşlar ve yaşlılık çizgisi
  px(7, ey - 1, 2, 1, t.old ? '#c9c4ba' : t.hair);
  px(11, ey - 1, 2, 1, t.old ? '#c9c4ba' : t.hair);
  if (t.old) { px(6, ey + 3, 1, 1, '#b08a6a'); px(13, ey + 3, 1, 1, '#b08a6a'); }
  if (t.scar) px(12, ey + 2, 1, 3, '#a8473a');
  // Burun, yanak
  px(9, ey + 2, 2, 2, shade(t.skin));
  if (t.female) { px(6, ey + 3, 1, 1, '#e8a0a0'); px(13, ey + 3, 1, 1, '#e8a0a0'); }
  // Sakal, bıyık
  if (t.beard) px(6, top + 9, 8, 4, t.old ? '#e8e4dc' : t.hair);
  if (t.moustache) px(7, top + 8, 6, 1, t.old ? '#e8e4dc' : t.hair);
  // Ağız: konuşurken açık
  const my = top + 9;
  if (frame.talk) { px(8, my, 4, 2, '#5a1f1f'); px(9, my, 2, 1, '#c86a6a'); }
  else px(8, my, 4, 1, '#8a4a3a');
  // Başlıklar
  const hat = t.hat;
  if (hat === 'baret') { px(4, top - 1, 12, 3, '#f2c230'); px(3, top + 1, 14, 1, '#d9a820'); }
  if (hat === 'tac') { px(6, top - 1, 8, 2, '#f0c840'); px(6, top - 3, 1, 2, '#f0c840'); px(9, top - 3, 2, 2, '#f0c840'); px(13, top - 3, 1, 2, '#f0c840'); px(9, top - 1, 2, 1, '#c8402e'); }
  if (hat === 'kasket') { px(5, top - 1, 10, 3, '#4a4a4a'); px(11, top + 1, 5, 1, '#3a3a3a'); }
  if (hat === 'bere') { px(4, top - 1, 11, 3, '#7a3a2e'); px(14, top - 2, 2, 2, '#7a3a2e'); }
  if (hat === 'fotr') { px(3, top + 1, 14, 1, '#2a2a2a'); px(5, top - 2, 10, 3, '#2a2a2a'); px(5, top, 10, 1, '#7a3a2e'); }
  if (hat === 'bandana') { px(5, top, 10, 2, '#a8473a'); px(15, top + 1, 2, 3, '#a8473a'); }
  if (hat === 'migfer') { px(4, top - 1, 12, 4, '#7c776c'); px(4, top + 3, 2, 4, '#7c776c'); px(14, top + 3, 2, 4, '#7c776c'); }
  if (hat === 'kavuk') { px(4, top - 2, 12, 4, '#efe8da'); px(5, top - 3, 10, 1, '#e0d8c8'); px(9, top - 2, 2, 4, '#c9a46a'); }
  if (hat === 'fes') { px(6, top - 2, 8, 3, '#b02a2a'); px(13, top - 2, 1, 4, '#1f1a16'); }
  if (hat === 'kulah') { px(6, top - 1, 8, 2, '#8a6a4a'); px(8, top - 3, 4, 2, '#8a6a4a'); }
  if (hat === 'asci') { px(5, top - 3, 10, 4, '#f4f4f0'); }
  if (hat === 'yazma') { px(4, top - 1, 12, 4, '#c8553d'); px(3, top + 2, 2, 9, '#c8553d'); px(15, top + 2, 2, 9, '#c8553d'); px(6, top, 2, 1, '#f0d070'); px(11, top + 1, 2, 1, '#f0d070'); }
  if (t.eagle) { // sağ omzunda kartal (bakana göre solda)
    px(0, 11, 5, 6, '#000'); px(1, 13, 3, 4, '#6a4220'); px(0, 14, 1, 2, '#8a5a2e');
    px(1, 11, 3, 2, '#f0ede4'); px(4, 12, 1, 1, '#e8b830'); px(3, 11, 1, 1, '#111');
  }
  if (id_apron(t)) px(6, 17, 8, 3, '#6a4a2a');
  g.globalAlpha = 1;
  // Çerçeve
  g.strokeStyle = '#000'; g.lineWidth = 3; g.strokeRect(1.5, 1.5, 20 * P - 3, 20 * P - 3);
}

function id_apron(t) { return t.clothes === '#4a3a2a' && t.beard && t.old; } // ihtiyar demircinin önlüğü

function shade(hex) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => Math.max(0, Math.round(v * 0.85));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}
