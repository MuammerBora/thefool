// BUDALA — Ekran yöneticisi (router)
// Hangi ekranın açık olduğunu tutar, ekranlar arası geçişi yapar, klavyeyi açık ekrana iletir.
// Yeni ekran eklemek = register() çağrısı; bu sınıf değişmez (OCP).

export class ScreenManager {
  #root;
  #factories = new Map(); // ad -> () => Screen
  #current = null;
  #currentName = null;

  constructor(rootElement) {
    this.#root = rootElement;
    document.addEventListener('keydown', (event) => {
      if (this.#moveFocus(event)) return;
      this.#current?.onKey(event);
    });
  }

  // Menü ekranlarında ↑/↓ (ve ←/→) düğmeler arasında gezdirir, Enter seçer (tarayıcının kendisi).
  // Kendi ok tuşu kullanımı olan ekranlar (oyun) usesArrowKeys = true der ve karışmaz.
  #moveFocus(event) {
    if (this.#current?.usesArrowKeys) return false;
    const delta = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (!delta) return false;
    if (event.target instanceof HTMLInputElement && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) return false;
    const buttons = [...this.#root.querySelectorAll('button:not([disabled]), input')].filter((b) => b.offsetParent !== null);
    if (!buttons.length) return false;
    const index = buttons.indexOf(document.activeElement);
    const next = index === -1 ? (delta > 0 ? 0 : buttons.length - 1) : (index + delta + buttons.length) % buttons.length;
    buttons[next].focus();
    event.preventDefault();
    return true;
  }

  register(name, factory) {
    this.#factories.set(name, factory);
    return this;
  }

  get currentName() {
    return this.#currentName;
  }

  // Ekranı açar; params ekrana taşınacak veri (ör. seçilen mod)
  show(name, params = {}) {
    const factory = this.#factories.get(name);
    if (!factory) throw new Error(`Kayıtlı olmayan ekran: ${name}`);
    this.#current?.unmount();
    this.#root.replaceChildren();
    this.#root.dataset.screen = name;
    this.#current = factory();
    this.#currentName = name;
    this.#current.mount(this.#root, params);
    window.scrollTo(0, 0);
  }
}
