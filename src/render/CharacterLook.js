// BUDALA — Karakter görünümü seçenekleri (FAZ 11, kullanıcı): saç, saç rengi, başlık, kıyafet, kıyafet rengi, aksesuar.
// Kural değil; yalnız görünüm. Kayıtta PlayerState.look olarak durur. Eski kayıtlar ve boş seçimler varsayılana döner.

export const LOOK_OPTIONS = Object.freeze({
  sac: ['kisa', 'uzun', 'kivircik', 'toplu', 'kazinmis'],
  sacRenk: ['#5a3a22', '#2a1e16', '#8a5a2a', '#c9a046', '#a8473a', '#d8d4cc'],
  baslik: ['yok', 'tac', 'kovboy', 'kasket', 'kapusonlu', 'bere'],
  kiyafet: ['ceket', 'pelerin', 'mont', 'gomlek', 'elbise'],
  renk: ['#c8553d', '#3d7cc8', '#5f9e4a', '#b08a2e', '#7a4aa8', '#2f7a7a', '#d07a9a', '#4a4a52'],
  aksesuar: ['yok', 'canta', 'atki', 'kemer', 'bros']
});

// Seçicide görünmeyen, yalnız yol arkadaşlarının giydiği (FAZ 11.9.2)
const EXTRA_OPTIONS = Object.freeze({ baslik: ['baret', 'migfer'] });

export class CharacterLook {
  // Varsayılan: kız uzun saç + elbise, erkek kısa saç + ceket; renk yolcunun rengi
  static defaults(gender, color) {
    const girl = gender === 'kiz';
    return { sac: girl ? 'uzun' : 'kisa', sacRenk: LOOK_OPTIONS.sacRenk[0], baslik: 'yok', kiyafet: girl ? 'elbise' : 'ceket', renk: color ?? LOOK_OPTIONS.renk[0], aksesuar: 'yok' };
  }

  // Geçersiz ya da eksik alanları varsayılana çevirir
  static normalize(look, gender, color) {
    const base = CharacterLook.defaults(gender, color);
    const out = { ...base };
    for (const key of Object.keys(base)) {
      const v = look?.[key];
      if (key === 'renk' || key === 'sacRenk') out[key] = /^#[0-9a-f]{6}$/i.test(v ?? '') ? v : base[key];
      else if (LOOK_OPTIONS[key].includes(v) || EXTRA_OPTIONS[key]?.includes(v)) out[key] = v;
    }
    return out;
  }

  static key(look) {
    return ['sac', 'sacRenk', 'baslik', 'kiyafet', 'renk', 'aksesuar'].map((k) => look?.[k] ?? '').join('|');
  }
}
