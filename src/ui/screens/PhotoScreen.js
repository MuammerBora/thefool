// BUDALA — Özel fotoğraf ekranı
// assets/acilis.jpg varsa tam ekran gösterilir; tıklayınca veya tuşa basınca menüye geçilir.
// Dosya yoksa bu ekran hiç görünmeden menüye atlanır. Fotoğrafı değiştirmek için kod gerekmez.

import { Screen } from '../Screen.js';
import { el } from '../dom.js';
import { GameConfig } from '../../core/GameConfig.js';

export class PhotoScreen extends Screen {
  #done = false;

  mount(root) {
    const wrap = el('div', 'photo-screen');
    const img = new Image();
    img.alt = '';
    img.className = 'photo';
    img.addEventListener('load', () => {
      wrap.append(img, el('p', 'blink', this.t('acilis.devam')));
    });
    img.addEventListener('error', () => this.#continue()); // fotoğraf yok: atla
    img.src = GameConfig.splash.photoPath;

    wrap.addEventListener('click', () => this.#continue());
    root.append(wrap);
  }

  onKey(event) {
    if (event.repeat) return;
    this.#continue();
  }

  #continue() {
    if (this.#done) return;
    this.#done = true;
    this.context.router.show('menu');
  }
}
