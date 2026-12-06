// BUDALA — Metin sözlüğü
// Oyuncunun gördüğü bütün yazılar data/tr.json'dan gelir; kodun içine Türkçe cümle gömülmez.
// İleride başka dil eklemek = yeni bir json dosyası.

export class Texts {
  #dict;

  constructor(dict) {
    this.#dict = dict;
  }

  // t('faz0.baslik') veya t('faz0.deste_ac', { n: 3, ad: 'Talihsizlikler' })
  t(path, params = {}) {
    const value = path.split('.').reduce((node, key) => node?.[key], this.#dict);
    if (typeof value !== 'string') return `[${path}]`; // eksik metin ekranda belli olsun
    return value.replace(/\{(\w+)\}/g, (_, key) => String(params[key] ?? `{${key}}`));
  }
}
