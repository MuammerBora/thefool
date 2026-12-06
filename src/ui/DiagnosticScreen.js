// BUDALA — Geliştirici kontrol ekranı (FAZ 0'dan kalma)
// Kurulumun doğru çalıştığını gösterir: veriler, harita doğrulaması, kartlar, zarlar ve karakterler.
// Ana menüdeki "Geliştirici kontrolü" bağlantısıyla açılır.

import { Screen } from './Screen.js';
import { el } from './dom.js';
import { GameConfig } from '../core/GameConfig.js';
import { DiceService } from '../core/DiceService.js';
import { spriteFor, Gender } from '../render/CharacterSprites.js';

export class DiagnosticScreen extends Screen {
  #root;

  #el(tag, className, text) {
    return el(tag, className, text);
  }

  #panel(title) {
    const panel = this.#el('section', 'panel');
    panel.append(this.#el('h2', null, title));
    this.#root.append(panel);
    return panel;
  }

  mount(root) {
    const { report, deckManager, dice } = this.context;
    const t = (k, p) => this.t(k, p);
    this.#root = el('div', 'diagnostic');
    root.append(this.#root);

    const header = this.#el('header', 'title');
    header.append(this.#el('h1', null, t('oyun_adi')), this.#el('p', 'muted', t('faz0.baslik')));
    this.#root.append(header);

    // Hile kodu: doğruysa geliştirici modu açılır, oyunu başlatma düğmesi çıkar
    const dev = this.context.dev;
    if (dev) {
      const panel = this.#panel(t('hile.kod_baslik'));
      const status = this.#el('p', dev.enabled ? 'ok' : 'muted', dev.enabled ? t('hile.acik') : '');
      const row = this.#el('div', 'choice-group');
      const input = this.#el('input', 'name-input');
      input.type = 'password'; input.placeholder = t('hile.kod_gir');
      const go = this.#el('button', 'choice primary-choice', t('hile.kod_gir'));
      const start = this.#el('button', 'choice primary-choice', t('hile.oyun_baslat'));
      start.hidden = !dev.enabled;
      start.addEventListener('click', () => this.context.router.show('mode'));
      const off = this.#el('button', 'choice', t('hile.kapat_mod'));
      off.hidden = !dev.enabled;
      off.addEventListener('click', () => { dev.disable(); status.textContent = ''; start.hidden = true; off.hidden = true; });
      const tryCode = () => {
        const ok = dev.unlock(input.value);
        status.className = ok ? 'ok' : 'error';
        status.textContent = ok ? t('hile.kod_dogru') : t('hile.kod_yanlis');
        start.hidden = !ok; off.hidden = !ok;
        input.value = '';
      };
      go.addEventListener('click', tryCode);
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.stopPropagation(); tryCode(); } });
      row.append(input, go, start, off);
      panel.append(row, status);
    }

    this.#renderCharacters(this.#panel(t('faz0.karakterler')));
    this.#renderMap(this.#panel(t('faz0.harita')), report);
    this.#renderCards(this.#panel(t('faz0.kartlar')), deckManager);
    this.#renderDice(this.#panel(t('faz0.zarlar')), deckManager, dice);

    this.#root.append(this.#el('p', 'muted small', t('faz0.turkce_testi')));
    const back = el('button', 'link-btn', t('genel.geri'));
    back.addEventListener('click', () => this.context.router.show('menu'));
    this.#root.append(back);
  }

  onKey(event) {
    if (event.key === 'Escape') this.context.router.show('menu');
  }

  #renderCharacters(panel) {
    const canvas = this.#el('canvas', 'pixel');
    const scale = 6;
    canvas.width = 16 * scale * 2 + 40;
    canvas.height = 16 * scale;
    const ctx = canvas.getContext('2d');
    const first = spriteFor(Gender.MALE, GameConfig.players.colors[0]);
    const second = spriteFor(Gender.FEMALE, GameConfig.players.colors[1]);
    first.drawTo(ctx, 0, 0, scale);
    second.drawTo(ctx, 16 * scale + 40, 0, scale);
    panel.append(canvas);
  }

  #renderMap(panel, report) {
    const t = (k) => this.t(k);
    const s = report.stats;
    const status = this.#el('p', report.ok ? 'ok' : 'error', report.ok ? t('faz0.hatasiz') : `${t('faz0.hata')}: ${report.errors.length}`);
    const line = this.#el('p', null,
      `${s.nodes} ${t('faz0.dugum')} · ${s.roads} ${t('faz0.yol')} · ${s.totalTiles} ${t('faz0.kutu')} · ` +
      `${s.chance} ${t('faz0.sans')} · ${s.merchant} ${t('faz0.tuccar')} · ${s.alignment} ${t('faz0.yonelim')} · ${s.endpoints} ${t('faz0.son_nokta')}`);
    panel.append(status, line);
    for (const msg of report.errors) panel.append(this.#el('p', 'error small', msg));
    for (const msg of report.warnings) panel.append(this.#el('p', 'warn small', `${t('faz0.uyari')}: ${msg}`));
  }

  #renderCards(panel, deckManager) {
    const list = this.#el('ul', 'decks');
    for (const id of [1, 2, 3, 4, 5, 6, 7, 8, 9]) {
      const deck = deckManager.getDeck(id);
      list.append(this.#el('li', null, `${id}. ${deck.ad}: ${deck.cards.length} ${this.t('faz0.kart')}`));
    }
    panel.append(this.#el('p', 'ok', `${deckManager.getAllCards().length} ${this.t('faz0.kart')}`), list);
  }

  #renderDice(panel, deckManager, dice) {
    const t = (k, p) => this.t(k, p);
    const row = this.#el('div', 'dice-row');
    const moveDie = this.#el('div', 'die', '–');
    const fateDie = this.#el('div', 'die', '–');
    moveDie.style.background = GameConfig.dice.movement.color;
    fateDie.style.background = GameConfig.dice.fate.color;
    const labels = this.#el('div', 'dice-labels');
    labels.append(this.#el('span', null, t('faz0.hareket')), this.#el('span', null, t('faz0.kart_zari')));
    const result = this.#el('p', 'muted', '');
    const button = this.#el('button', null, t('faz0.zar_at'));

    button.addEventListener('click', () => {
      const roll = dice.rollPair();
      moveDie.textContent = roll.movement;
      fateDie.textContent = roll.fate;
      const deckId = DiceService.deckForFate(roll.fate);
      result.textContent = deckId === null
        ? t('faz0.kart_yok')
        : t('faz0.deste_ac', { n: deckId, ad: deckManager.getDeck(deckId).ad });
    });

    row.append(moveDie, fateDie);
    panel.append(row, labels, button, result);
  }
}
