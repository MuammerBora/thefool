// BUDALA — Veri yükleyici
// JSON dosyalarını okur. Tarayıcıda fetch, testlerde (Node) dosya okuyucu kullanılır (DIP):
// üst katman nereden okunduğunu bilmez, sadece "readJson" ister.

export class DataLoader {
  #readJson;

  // readJson: (yol) => Promise<nesne>
  constructor(readJson) {
    this.#readJson = readJson;
  }

  // Tarayıcı için hazır yükleyici
  static forBrowser(baseUrl = './data/') {
    return new DataLoader(async (name) => {
      const res = await fetch(baseUrl + name, { cache: 'no-store' });
      if (!res.ok) throw new Error(`${name} okunamadı (HTTP ${res.status})`);
      return res.json();
    });
  }

  // Oyunun ihtiyaç duyduğu bütün verileri tek seferde yükler
  async loadAll() {
    const [map, cards, texts, requirements, items, alignmentOptions, locations] = await Promise.all([
      this.#readJson('map.json'),
      this.#readJson('cards.json'),
      this.#readJson('tr.json'),
      this.#readJson('kart_sartlari.json'),
      this.#readJson('items.json'),
      this.#readJson('yonelim_secenekleri.json'),
      this.#readJson('locations.json')
    ]);
    return { map, cards, texts, requirements, items, alignmentOptions, locations };
  }
}
