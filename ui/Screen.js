// BUDALA — Ekran temel sınıfı
// Her ekran (açılış, menü, ayarlar, oyun...) bundan türer ve aynı sözleşmeye uyar (LSP):
//   mount(root, params) : ekranı çizer
//   unmount()           : ekrandan çıkarken temizlik (klavye dinleyicileri vb.)
//   onKey(event)        : klavye tuşu (isteğe bağlı)
// Ekranlar birbirini doğrudan tanımaz; geçişler "router" üzerinden ad ile yapılır.

export class Screen {
  // context: { texts, settings, router, config, ... } — ortak bağımlılıklar dışarıdan verilir (DIP)
  constructor(context) {
    if (new.target === Screen) throw new TypeError('Screen soyut bir sınıftır.');
    this.context = context;
  }

  // Kısa yol: metin sözlüğü
  t(path, params) {
    return this.context.texts.t(path, params);
  }

  // Alt sınıf mutlaka yazar
  mount(_root, _params) {
    throw new Error(`${this.constructor.name}.mount() yazılmamış.`);
  }

  unmount() {}

  onKey(_event) {}
}
