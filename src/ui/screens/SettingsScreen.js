// BUDALA — Ayarlar
// Ses, animasyon hızı ve açılış fotoğrafı. Değişiklik anında kaydedilir.
// Ses (FAZ 11): Müzik / Doğa / Efekt düzeyleri ve radyo kanalı SoundPanel'de; AudioManager'a anında bağlı.

import { Screen } from '../Screen.js';
import { el } from '../dom.js';
import { soundPanel } from '../components/SoundPanel.js';
import { GameConfig } from '../../core/GameConfig.js';

export class SettingsScreen extends Screen {
  #list;

  mount(root) {
    const wrap = el('div', 'menu');
    wrap.append(el('h2', 'screen-title', this.t('ayarlar.baslik')));
    this.#list = el('div', 'settings-list');
    wrap.append(this.#list);

    const reset = el('button', 'link-btn', this.t('ayarlar.sifirla'));
    reset.addEventListener('click', () => {
      this.context.settings.resetToDefaults();
      this.context.audio?.applySettings();
      this.#renderRows();
    });
    const back = el('button', 'link-btn', this.t('genel.geri'));
    back.addEventListener('click', () => this.context.router.show('menu'));
    wrap.append(reset, back);

    root.append(wrap);
    this.#renderRows();
  }

  #renderRows() {
    this.#list.replaceChildren(
      el('h3', 'setting-title', this.t('ses.baslik')),
      soundPanel((k, v) => this.t(k, v), this.context.settings, this.context.audio),
      this.#choiceRow('animationSpeed', this.t('ayarlar.animasyon'), [
        ['yavas', this.t('ayarlar.yavas')],
        ['normal', this.t('ayarlar.normal')],
        ['hizli', this.t('ayarlar.hizli')]
      ]),
      this.#choiceRow('graphics', this.t('ayarlar.grafik'), [
        ['dusuk', this.t('ayarlar.grafik_dusuk')],
        ['oto', this.t('ayarlar.grafik_oto')],
        ['yuksek', this.t('ayarlar.grafik_yuksek')]
      ]),
      this.#about()
    );
  }

  // (FAZ 12, kullanıcı) Hakkında: tasarlayan ve GitHub hesabı
  #about() {
    const box = el('div', 'about-box');
    box.append(el('h3', 'setting-title', this.t('ayarlar.hakkinda')));
    box.append(el('p', null, this.t('menu.tasarlayan', { ad: GameConfig.credits.designer })));
    const a = el('a', 'about-link', GameConfig.credits.github.replace('https://', ''));
    a.href = GameConfig.credits.github; a.target = '_blank'; a.rel = 'noopener';
    const row = el('p', null, `${this.t('ayarlar.github')}: `);
    row.append(a);
    const privacy = el('a', 'about-link', this.t('ayarlar.gizlilik'));
    privacy.href = 'gizlilik.html'; privacy.target = '_blank'; privacy.rel = 'noopener';
    const prow = el('p');
    prow.append(privacy);
    box.append(row, prow);
    return box;
  }

  // Bir ayar satırı: etiket + seçenek düğmeleri (seçili olan vurgulu)
  #choiceRow(key, label, choices) {
    const row = el('div', 'setting-row');
    row.append(el('span', 'setting-label', label));
    const group = el('div', 'choice-group');
    for (const [value, text] of choices) {
      const button = el('button', 'choice', text);
      if (this.context.settings.get(key) === value) button.classList.add('selected');
      button.addEventListener('click', () => {
        this.context.settings.set(key, value);
        this.#renderRows();
      });
      group.append(button);
    }
    row.append(group);
    return row;
  }

  onKey(event) {
    if (event.key === 'Escape') this.context.router.show('menu');
  }
}
