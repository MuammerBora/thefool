// BUDALA — Metin sözlüğü
// Oyuncunun gördüğü bütün yazılar data/tr.json'dan gelir; kodun içine Türkçe cümle gömülmez.
// İleride başka dil eklemek = yeni bir json dosyası.

export class Texts {
  #dict;

  #stripKeys;

  // stripKeys (FAZ 12): klavyesi olmayan dokunmatik cihazda tuş ipuçları ("(Enter)", "(Boşluk)", "· R") yazılmaz
  constructor(dict, { stripKeys = false } = {}) {
    this.#dict = dict;
    this.#stripKeys = stripKeys;
  }

  // t('faz0.baslik') veya t('faz0.deste_ac', { n: 3, ad: 'Talihsizlikler' })
  t(path, params = {}) {
    const value = path.split('.').reduce((node, key) => node?.[key], this.#dict);
    if (typeof value !== 'string') return `[${path}]`; // eksik metin ekranda belli olsun
    const text = value.replace(/\{(\w+)\}/g, (_, key) => String(params[key] ?? `{${key}}`));
    return this.#stripKeys ? text.replace(/\s*\((?:Boşluk|Enter|Esc|[A-ZÇĞİÖŞÜ])\)/g, '').replace(/\s*·\s*[A-Z]$/, '') : text;
  }
}
