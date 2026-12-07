// BUDALA — Ana menü
// Kayıtlı oyun varsa en üstte "Devam Et" (son oynanan) çıkar. Sonra Oyuna Gir, Kayıtlı Oyunlar, Ayarlar.

import { Screen } from '../Screen.js';
import { el, menuButton } from '../dom.js';
import { radioWidget } from '../components/RadioWidget.js';
import { GameConfig } from '../../core/GameConfig.js';

export class MainMenuScreen extends Screen {
  mount(root) {
    const { router, saves } = this.context;
    const wrap = el('div', 'menu');
    wrap.append(el('h1', 'logo small-logo', this.t('oyun_adi')));
    const message = el('p', 'error', '');

    const list = el('div', 'menu-list');
    const latest = saves.available ? saves.latest() : null;
    if (latest) {
      const resume = menuButton(this.t('menu.devam'), () => {
        try {
          router.show('game', { state: saves.load(latest.id) });
        } catch (error) {
          message.textContent = error.message;
        }
      });
      resume.append(el('span', 'hint', `${latest.names.join(' & ')} · ${this.t('kayit.tur_sira', { tur: latest.round, ad: latest.currentName })}`));
      list.append(resume);
    }
    list.append(
      menuButton(this.t('menu.oyuna_gir'), () => router.show('mode')),
      menuButton(this.t('menu.cevrimici'), () => router.show('online')),
      menuButton(this.t('menu.kayitli'), () => router.show('saves')),
      menuButton(this.t('menu.ayarlar'), () => router.show('settings'))
    );
    wrap.append(list, message);

    // (FAZ 12, kullanıcı) Geliştirici kontrolü yalnız bilgisayarda (localhost / dosya) ya da adreste ?gelistirici varsa görünür
    if (GameConfig.isDevHost()) {
      const dev = el('button', 'link-btn', this.t('menu.gelistirici'));
      dev.addEventListener('click', () => router.show('diagnostic'));
      wrap.append(dev);
    }
    wrap.append(el('p', 'menu-credit', this.t('menu.tasarlayan', { ad: GameConfig.credits.designer })));

    // (FAZ 11.9.1) Kapak resmi arka planda, solda Oyun Radyosu; menüde kullanıcının parçaları çalar
    wrap.classList.add('menu-cover');
    wrap.style.setProperty('--cover', `url("${new URL(GameConfig.splash.coverPath, document.baseURI).href}")`);
    const radio = radioWidget((k, v) => this.t(k, v), this.context.audio);
    radio.classList.add('menu-radio');
    this.context.audio?.menuMusic();
    root.append(wrap, radio);
    list.querySelector('button:not([disabled])')?.focus();
  }
}
