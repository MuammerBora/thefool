// BUDALA — Ayarlar
// Ses, animasyon hızı ve açılış fotoğrafı. Değişiklik anında kaydedilir.
// Ses ve animasyon hızı şimdilik sadece saklanıyor; etkileri ilgili fazlarda (hareket, ses) bağlanacak.

import { Screen } from '../Screen.js';
import { el } from '../dom.js';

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
      this.#choiceRow('sound', this.t('ayarlar.ses'), [
        [true, this.t('genel.acik')],
        [false, this.t('genel.kapali')]
      ]),
      this.#choiceRow('animationSpeed', this.t('ayarlar.animasyon'), [
        ['yavas', this.t('ayarlar.yavas')],
        ['normal', this.t('ayarlar.normal')],
        ['hizli', this.t('ayarlar.hizli')]
      ]),
      this.#choiceRow('showSplashPhoto', this.t('ayarlar.foto'), [
        [true, this.t('genel.acik')],
        [false, this.t('genel.kapali')]
      ])
    );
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
