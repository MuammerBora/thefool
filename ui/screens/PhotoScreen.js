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
    // Özel fotoğraf yoksa kapak resmi; o da yoksa atla
    const paths = [GameConfig.splash.photoPath, GameConfig.splash.coverPath].filter(Boolean);
    let i = 0;
    img.addEventListener('error', () => { i += 1; if (i < paths.length) img.src = paths[i]; else this.#continue(); });
    img.src = paths[0];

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
