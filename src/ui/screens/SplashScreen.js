// BUDALA — Açılış ekranı
// Oyun açılınca ilk görünen ekran: BUDALA yazısı ve yola çıkan iki Budala.
// Bir tuşa basınca ya da tıklayınca: özel fotoğraf (varsa ve ayarlarda açıksa) → ana menü.

import { Screen } from '../Screen.js';
import { el } from '../dom.js';
import { spriteCanvas, Gender } from '../../render/CharacterSprites.js';
import { GameConfig } from '../../core/GameConfig.js';

export class SplashScreen extends Screen {
  #done = false;

  mount(root) {
    const wrap = el('div', 'splash');
    wrap.append(
      el('h1', 'logo', this.t('oyun_adi')),
      el('p', 'subtitle', this.t('alt_baslik'))
    );

    const walkers = el('div', 'walkers');
    walkers.append(
      spriteCanvas(Gender.MALE, GameConfig.players.colors[0], 6),
      spriteCanvas(Gender.FEMALE, GameConfig.players.colors[1], 6)
    );
    wrap.append(walkers, el('p', 'blink', this.t(globalThis.matchMedia?.('(hover: none) and (pointer: coarse)').matches ? 'acilis.devam_dokun' : 'acilis.devam')));
    wrap.addEventListener('click', () => this.#continue());
    root.append(wrap);
  }

  onKey(event) {
    if (event.repeat) return;
    this.#continue();
  }

  #continue() {
    if (this.#done) return; // iki kez tetiklenmesin
    this.#done = true;
    // (FAZ 12, kullanıcı) tam ekran fotoğraf ekranı kalktı: kapak yalnız ana menünün arka planı
    this.context.router.show('menu');
  }
}
