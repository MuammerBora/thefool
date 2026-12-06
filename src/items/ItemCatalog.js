// BUDALA — Eşya kataloğu
// data/items.json'daki eşyaları tanır: adı, yükü, türü, kullanım etkisi, bohçadayken verdiği pasif etki.
// Oyun açılırken bir kez kurulur (install); kurallar ve ekran eşya bilgisini buradan sorar.
// Katalogda olmayan eski eşyalar (ör. "esya_Şifa İksiri") adıyla eşleştirilir; bulunamazsa 1 yüklük sıradan eşya sayılır.

export const ItemKind = Object.freeze({
  CONSUMABLE: 'tuketim', // kullanınca biter
  ONCE: 'birkez',        // etkisi bir kez, eşya kalır
  PASSIVE: 'kalici',     // bohçada durdukça işler
  QUEST: 'gorev',        // belli yerde kullanılır, sonra biter
  TRADE: 'takas'         // tüccar malı
});

let byId = new Map();
let byName = new Map();

export class ItemCatalog {
  // data: items.json içeriği
  static install(data) {
    byId = new Map();
    byName = new Map();
    for (const item of data?.esyalar ?? []) {
      byId.set(item.id, Object.freeze({ ...item }));
      byName.set(item.ad.toLocaleLowerCase('tr'), item.id);
    }
  }

  static all() {
    return [...byId.values()];
  }

  // Kimliğe ya da ada göre katalog kaydı (yoksa null)
  static get(idOrName) {
    if (!idOrName) return null;
    if (byId.has(idOrName)) return byId.get(idOrName);
    const name = String(idOrName).replace(/^esya_/, '').toLocaleLowerCase('tr');
    const id = byName.get(name);
    return id ? byId.get(id) : null;
  }

  // Bohçaya konacak eşya nesnesi
  static create(idOrName) {
    const entry = ItemCatalog.get(idOrName);
    if (entry) return { id: entry.id, name: entry.ad, weight: entry.yuk };
    const name = String(idOrName).replace(/^esya_/, '');
    return { id: `esya_${name}`, name, weight: 1 };
  }

  // Kartlardaki adsız "+1 Eşya": bulunma ağırlıklarına göre rastgele eşya
  static randomFind(rng = Math.random, { exclude = [] } = {}) {
    const pool = ItemCatalog.all().filter((i) => i.bulunma > 0 && !exclude.includes(i.id));
    if (!pool.length) return { id: 'erzak', name: 'Erzak', weight: 1 };
    const total = pool.reduce((s, i) => s + i.bulunma, 0);
    let roll = rng() * total;
    for (const item of pool) {
      roll -= item.bulunma;
      if (roll < 0) return ItemCatalog.create(item.id);
    }
    return ItemCatalog.create(pool[pool.length - 1].id);
  }

  // Bohçadaki eşyaların verdiği pasif etki: aynı türden birden çok eşya varsa en büyüğü geçerli (toplanmaz)
  static passive(items, key) {
    let best = 0;
    for (const item of items) {
      const value = ItemCatalog.get(item.id)?.pasif?.[key] ?? 0;
      if (value > best) best = value;
    }
    return best;
  }

  // Yolcunun bohçasına göre kısayol
  static passiveOf(player, key) {
    return ItemCatalog.passive(player.bundle.items, key);
  }
}
