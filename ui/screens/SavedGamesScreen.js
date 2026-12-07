// BUDALA — Kayıtlı oyunlar
// Yuvaları listeler: Devam Et, Dosyaya Kaydet (yedek), Sil (iki adımlı onay). Üstte "Dosyadan Yükle".
// Tarayıcı açılır pencere (alert/confirm) kullanılmaz; onay düğmenin kendisinde istenir.

import { Screen } from '../Screen.js';
import { el } from '../dom.js';
import { MAX_SLOTS } from '../../save/SaveRepository.js';

export class SavedGamesScreen extends Screen {
  #list;
  #message;

  mount(root) {
    const wrap = el('div', 'menu wide');
    wrap.append(el('h2', 'screen-title', this.t('kayit.baslik')));

    this.#message = el('p', 'muted', '');
    this.#list = el('div', 'save-list');

    // Dosyadan yükle: gizli dosya seçici
    const fileInput = el('input');
    fileInput.type = 'file';
    fileInput.accept = '.json,application/json';
    fileInput.hidden = true;
    fileInput.addEventListener('change', () => this.#importFile(fileInput));
    const importBtn = el('button', 'choice', this.t('kayit.dosyadan_yukle'));
    importBtn.addEventListener('click', () => fileInput.click());

    const back = el('button', 'link-btn', this.t('genel.geri'));
    back.addEventListener('click', () => this.context.router.show('menu'));

    wrap.append(el('p', 'muted small', this.t('kayit.aciklama', { n: MAX_SLOTS })), importBtn, fileInput, this.#message, this.#list, back);
    root.append(wrap);
    this.#renderList();
  }

  onKey(event) {
    if (event.key === 'Escape') this.context.router.show('menu');
  }

  #say(text, kind = 'muted') {
    this.#message.textContent = text;
    this.#message.className = kind;
  }

  #renderList() {
    const saves = this.context.saves;
    if (!saves.available) {
      this.#list.replaceChildren(el('p', 'error', this.t('kayit.tarayici_yok')));
      return;
    }
    const items = saves.list();
    if (items.length === 0) {
      this.#list.replaceChildren(el('p', 'muted', this.t('kayit.bos')));
      return;
    }
    this.#list.replaceChildren(...items.map((summary) => this.#row(summary)));
  }

  #row(summary) {
    const row = el('section', 'save-row');
    const info = el('div', 'save-info');
    info.append(
      el('strong', null, summary.names.join(' & ')),
      el('span', 'muted small', `${this.t(`mod.${summary.modeId}`)} · ${this.t('kayit.tur_sira', { tur: summary.round, ad: summary.currentName })}`),
      el('span', 'muted small', this.#formatDate(summary.updatedAt))
    );

    const buttons = el('div', 'choice-group');
    const play = el('button', 'choice selected', this.t('kayit.devam'));
    play.addEventListener('click', () => this.#continue(summary.id));
    const exportBtn = el('button', 'choice', this.t('kayit.dosyaya_kaydet'));
    exportBtn.addEventListener('click', () => this.#exportFile(summary));
    const del = el('button', 'choice danger', this.t('kayit.sil'));
    del.addEventListener('click', () => {
      if (del.dataset.confirm) {
        this.context.saves.remove(summary.id);
        this.#say(this.t('kayit.silindi'));
        this.#renderList();
      } else {
        del.dataset.confirm = '1';
        del.textContent = this.t('kayit.emin_misin');
      }
    });
    buttons.append(play, exportBtn, del);
    row.append(info, buttons);
    return row;
  }

  #continue(id) {
    try {
      const state = this.context.saves.load(id);
      this.context.router.show('game', { state });
    } catch (error) {
      this.#say(error.message, 'error');
    }
  }

  // Yedek dosyası indirir (ör. BUDALA_Bora_Miray_tur12.json)
  #exportFile(summary) {
    try {
      const text = this.context.saves.exportText(summary.id);
      const safe = summary.names.join('_').replace(/[^\p{L}\p{N}_-]+/gu, '_');
      const link = el('a');
      link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      link.download = `BUDALA_${safe}_tur${summary.round}.json`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      this.#say(this.t('kayit.indirildi'), 'ok');
    } catch (error) {
      this.#say(error.message, 'error');
    }
  }

  #importFile(input) {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    file.text()
      .then((text) => {
        this.context.saves.importText(text);
        this.#say(this.t('kayit.yuklendi'), 'ok');
        this.#renderList();
      })
      .catch((error) => this.#say(error.message, 'error'));
  }

  #formatDate(iso) {
    try {
      return new Date(iso).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' });
    } catch {
      return '';
    }
  }
}
