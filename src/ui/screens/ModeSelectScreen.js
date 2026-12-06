// BUDALA — Oyun modu seçimi
// Tek kişi / Çift kişi / Çok kişi. Hangisinin açık olduğu GameConfig.modes'tan okunur;
// bir modu açmak için sadece orada enabled: true yapılır.

import { Screen } from '../Screen.js';
import { el, menuButton } from '../dom.js';
import { GameConfig } from '../../core/GameConfig.js';

export class ModeSelectScreen extends Screen {
  mount(root) {
    const router = this.context.router;
    const wrap = el('div', 'menu');
    wrap.append(el('h2', 'screen-title', this.t('mod.baslik')));

    const list = el('div', 'menu-list');
    for (const mode of Object.values(GameConfig.modes)) {
      const button = menuButton(
        this.t(`mod.${mode.id}`),
        () => router.show('setup', { modeId: mode.id }),
        { locked: !mode.enabled, lockedLabel: this.t('genel.yakinda') }
      );
      button.append(el('span', 'hint', this.t(`mod.${mode.id}_aciklama`)));
      list.append(button);
    }
    wrap.append(list, this.#backButton());
    root.append(wrap);
    list.querySelector('button:not([disabled])')?.focus();
  }

  #backButton() {
    const back = el('button', 'link-btn', this.t('genel.geri'));
    back.addEventListener('click', () => this.context.router.show('menu'));
    return back;
  }

  onKey(event) {
    if (event.key === 'Escape') this.context.router.show('menu');
  }
}
