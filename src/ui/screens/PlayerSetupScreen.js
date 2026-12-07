// BUDALA — Oyuncu kurulumu
// Her oyuncu adını yazar, kız/erkek ve görünümünü (saç, başlık, kıyafet…) seçer.
// Doğrulama GameSetup'tadır; bu ekran sadece toplar ve hatayı gösterir.

import { Screen } from '../Screen.js';
import { el } from '../dom.js';
import { GameConfig } from '../../core/GameConfig.js';
import { GameSetup } from '../../core/GameSetup.js';
import { GameState } from '../../core/state/GameState.js';
import { Gender, spriteCanvas } from '../../render/CharacterSprites.js';
import { lookEditor } from '../components/LookEditor.js';

export class PlayerSetupScreen extends Screen {
  #drafts = [];  // [{ name, gender, look }]
  #editors = [];  // görünüm seçicileri (canlandırmaları ekrandan çıkınca durur)
  #error;
  #modeId;

  mount(root, { modeId }) {
    this.#modeId = modeId;
    const mode = Object.values(GameConfig.modes).find((m) => m.id === modeId);
    this.#drafts = Array.from({ length: mode.players }, () => ({ name: '', gender: null }));

    const wrap = el('div', 'menu wide');
    wrap.append(el('h2', 'screen-title', this.t('kurulum.baslik')));

    const cards = el('div', 'player-cards');
    const drawCards = () => cards.replaceChildren(...this.#drafts.map((draft, i) => this.#playerCard(draft, i)));
    drawCards();
    // Çok kişi: 2–4 yolcu (FAZ 10, kullanıcı)
    const max = mode.maxPlayers ?? mode.players;
    if (max > mode.players) {
      const row = el('div', 'choice-group');
      const label = el('span', 'detail');
      const less = el('button', 'choice', '−');
      const more = el('button', 'choice', '+');
      const sync = () => {
        label.textContent = this.t('kurulum.yolcu_sayisi', { n: this.#drafts.length });
        less.disabled = this.#drafts.length <= mode.players;
        more.disabled = this.#drafts.length >= max;
      };
      less.addEventListener('click', () => { if (this.#drafts.length > mode.players) { this.#drafts.pop(); drawCards(); sync(); } });
      more.addEventListener('click', () => { if (this.#drafts.length < max) { this.#drafts.push({ name: '', gender: null }); drawCards(); sync(); } });
      row.append(less, label, more);
      sync();
      wrap.append(row);
    }
    wrap.append(cards);

    this.#error = el('p', 'error', '');
    const start = el('button', 'menu-btn primary', this.t('kurulum.basla'));
    start.addEventListener('click', () => this.#start());
    const back = el('button', 'link-btn', this.t('genel.geri'));
    back.addEventListener('click', () => this.context.router.show('mode'));
    wrap.append(this.#error, start, back);

    root.append(wrap);
    root.querySelector('input')?.focus();
  }

  #playerCard(draft, index) {
    const color = GameConfig.players.colors[index];
    const card = el('section', 'player-card');
    card.style.borderColor = color;
    card.append(el('h3', null, this.t('kurulum.oyuncu', { n: index + 1 })));

    const nameLabel = el('label', 'field-label', this.t('kurulum.ad'));
    const input = el('input', 'name-input');
    input.type = 'text';
    input.maxLength = GameConfig.players.maxNameLength;
    input.placeholder = `Budala ${index + 1}`;
    input.addEventListener('input', () => { draft.name = input.value; });
    nameLabel.append(input);
    card.append(nameLabel);

    // Görünüm (FAZ 11): saç, saç rengi, başlık, kıyafet, renk, aksesuar + yürüyen önizleme (ortak bileşen)
    const editor = lookEditor(this.t.bind(this), draft, color);
    this.#editors.push(editor);
    // Kız / Erkek seçimi: her düğmede figür önizlemesi
    const choices = el('div', 'gender-choices');
    const options = [[Gender.FEMALE, this.t('kurulum.kiz')], [Gender.MALE, this.t('kurulum.erkek')]];
    for (const [gender, label] of options) {
      const button = el('button', 'gender-btn');
      button.append(spriteCanvas(gender, color, 5), el('span', null, label));
      button.addEventListener('click', () => {
        editor.setGender(gender);
        choices.querySelectorAll('.gender-btn').forEach((b) => b.classList.remove('selected'));
        button.classList.add('selected');
        this.#error.textContent = '';
      });
      choices.append(button);
    }
    card.append(choices, editor.element);
    return card;
  }

  unmount() {
    this.#editors.forEach((e) => e.stop());
    this.#editors = [];
  }

  #start() {
    let setup;
    try {
      setup = new GameSetup(this.#modeId, this.#drafts);
    } catch {
      // Tek beklenen kullanıcı hatası: kız/erkek seçilmemesi
      this.#error.textContent = this.t('kurulum.secim_eksik');
      return;
    }

    const { saves, newId, router } = this.context;
    if (saves.available && !saves.hasRoomForNew()) {
      this.#error.textContent = this.t('kurulum.yuva_dolu');
      return;
    }

    const state = GameState.create(setup, { id: newId(), now: new Date().toISOString() });
    try {
      saves.save(state); // oyun ilk andan itibaren Kayıtlı Oyunlar'da görünsün
    } catch {
      // Kayıt yapılamasa da oyun oynanabilir; oyun ekranı kayıt hatasını gösterir
    }
    router.show('game', { state });
  }

  onKey(event) {
    if (event.key === 'Escape') this.context.router.show('mode');
    if (event.key === 'Enter') this.#start();
  }
}
