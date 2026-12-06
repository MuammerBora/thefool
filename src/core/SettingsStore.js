// BUDALA — Ayar deposu
// Oyuncunun ayarlarını tarayıcıda saklar. Depo dışarıdan verilir (testte sahte depo kullanılır).
// Tarayıcı depolamayı engellerse oyun çalışmaya devam eder, ayarlar sadece hatırlanmaz.

const STORAGE_KEY = 'budala.ayarlar.v1';

export class SettingsStore {
  #storage;
  #defaults;
  #values;

  // storage: getItem/setItem olan nesne (window.localStorage gibi) ya da null
  constructor(storage, defaults) {
    this.#storage = storage;
    this.#defaults = { ...defaults };
    this.#values = { ...defaults, ...this.#read() };
  }

  #read() {
    try {
      const raw = this.#storage?.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      // Sadece bilinen ayarları al; eski/bozuk anahtarlar yok sayılır
      return Object.fromEntries(Object.entries(parsed).filter(([k]) => k in this.#defaults));
    } catch {
      return {};
    }
  }

  #write() {
    try {
      this.#storage?.setItem(STORAGE_KEY, JSON.stringify(this.#values));
    } catch {
      // depolama kapalı: sessizce geç
    }
  }

  get(key) {
    return this.#values[key];
  }

  set(key, value) {
    if (!(key in this.#defaults)) throw new Error(`Bilinmeyen ayar: ${key}`);
    this.#values[key] = value;
    this.#write();
  }

  resetToDefaults() {
    this.#values = { ...this.#defaults };
    this.#write();
  }

  // Tarayıcı için: localStorage erişimi bazı durumlarda hata fırlatır, onu da yakalar
  static forBrowser(defaults) {
    let storage = null;
    try {
      storage = window.localStorage;
    } catch {
      storage = null;
    }
    return new SettingsStore(storage, defaults);
  }
}
