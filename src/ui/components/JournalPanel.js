// BUDALA — Yolculuk Defteri penceresi (FAZ 8). Y tuşu ya da "Defter" düğmesi; yolculuk bitince kendiliğinden açılır.
// Sayfalar: Yolculuk (özet; bittiyse portre ve son), Tanıdıklar, İzler, Görevler ve dilek, Başarımlar.
// Kural uygulamaz; Endings / Achievements / Quests / Wishes'tan okur.

import { el } from '../dom.js';
import { spriteCanvas } from '../../render/CharacterSprites.js';
import { Endings } from '../../rules/Endings.js';
import { Achievements } from '../../rules/Achievements.js';
import { Quests } from '../../rules/Quests.js';
import { Wishes } from '../../rules/Wishes.js';
import { JourneyCompare } from '../../rules/JourneyCompare.js';

const TABS = ['yolculuk', 'tanidiklar', 'izler', 'gorevler', 'basarimlar'];
const FRAME = { Alageyik: '#e8d9a0', Kurt: '#5a3a3a', orta: '#8a8478' };

export class JournalPanel {
  #root;
  #t;
  #graph;
  #data;
  #playerIndex = 0;
  #tab = 'yolculuk';

  constructor(rootElement, t, { graph, data }) {
    this.#root = rootElement;
    this.#t = t;
    this.#graph = graph;
    this.#data = data ?? {};
  }

  get open() {
    return !this.#root.hidden;
  }

  show(state, playerIndex = state.currentPlayerIndex, tab = 'yolculuk') {
    this.#playerIndex = playerIndex;
    this.#tab = tab;
    this.#root.hidden = false;
    this.render(state);
  }

  hide() {
    this.#root.hidden = true;
    this.#root.replaceChildren();
  }

  render(state) {
    if (this.#root.hidden) return;
    const t = this.#t;
    const player = state.players[this.#playerIndex] ?? state.currentPlayer;
    const box = el('div', 'bundle-card journal-card');
    box.append(el('h3', 'bundle-title', t('defter.baslik')));
    if (state.players.length > 1) {
      const who = el('div', 'journal-tabs');
      for (const p of state.players) {
        const b = el('button', `tab-btn${p === player ? ' active' : ''}`, p.name);
        b.addEventListener('click', () => { this.#playerIndex = p.index; this.render(state); });
        who.append(b);
      }
      box.append(who);
    }
    const tabs = el('div', 'journal-tabs');
    for (const id of [...TABS, ...(state.players.length > 1 ? ['yanyana'] : [])]) {
      const b = el('button', `tab-btn${id === this.#tab ? ' active' : ''}`, t(`defter.sekme.${id}`));
      b.addEventListener('click', () => { this.#tab = id; this.render(state); });
      tabs.append(b);
    }
    box.append(tabs);
    const page = el('div', 'journal-page');
    page.append(...this.#page(state, player));
    box.append(page);
    const close = el('button', 'card-continue', t('defter.kapat'));
    close.addEventListener('click', () => this.hide());
    box.append(close);
    this.#root.replaceChildren(box);
  }

  #page(state, player) {
    switch (this.#tab) {
      case 'tanidiklar': return this.#people(player);
      case 'yanyana': return this.#sideBySide(state);
      case 'izler': return this.#traces(player);
      case 'gorevler': return this.#quests(player);
      case 'basarimlar': return this.#achievements(player);
      default: return this.#journey(state, player);
    }
  }

  // Özet; yolculuk bittiyse portre ve son
  // İki yolculuk yan yana (FAZ 9, kullanıcı: kazanan yok, karşılaştırma var)
  #sideBySide(state) {
    const t = this.#t;
    const nodeName = (id) => this.#graph.getNode(id)?.name ?? id;
    const cols = JourneyCompare.columns(state.players, { ...this.#data, nodeName });
    const table = el('table', 'compare-table');
    const head = el('tr');
    head.append(el('th'), ...cols.map((c) => el('th', null, c.name)));
    table.append(head);
    const row = (label, cells) => {
      const tr = el('tr');
      tr.append(el('td', 'muted', label), ...cells.map((v) => (v instanceof Node ? (() => { const td = el('td'); td.append(v); return td; })() : el('td', null, String(v)))));
      table.append(tr);
    };
    row(t('defter.kars.unvan'), cols.map((c) => el('span', 'journal-mini-title', c.unvan)));
    row(t('defter.kars.varis'), cols.map((c) => (c.bitti ? c.varis : t('defter.kars.yolda'))));
    row(t('defter.kars.yildiz'), cols.map((c) => `★ ${c.yildiz}/${c.toplamYildiz}`));
    row(t('defter.kars.yuruyus'), cols.map((c) => t('defter.kars.yuruyus_deger', { kutu: c.kutu, yer: c.yer, yol: c.yol })));
    row(t('defter.kars.gorev'), cols.map((c) => c.gorev));
    row(t('defter.kars.dilek'), cols.map((c) => (!c.dilek ? '—' : el('span', c.dilek.sonuc === true ? 'pos' : c.dilek.sonuc === false ? 'neg' : 'muted',
      `${c.dilek.ad}${c.dilek.sonuc === true ? ' ✓' : c.dilek.sonuc === false ? ' ✗' : ''}`))));
    row(t('defter.kars.yonelim'), cols.map((c) => t('defter.kars.yonelim_deger', { a: c.alageyik, k: c.kurt })));
    row(t('defter.kars.kaynak'), cols.map((c) => Object.entries(c.kaynaklar).map(([k, v]) => `${k} ${v}`).join(' · ')));
    row(t('defter.kars.dost'), cols.map((c) => c.dost));
    row(t('defter.kars.iz'), cols.map((c) => c.iz));
    row(t('defter.kars.yuk'), cols.map((c) => c.yuk));
    const out = [el('p', 'muted small', t('defter.kars.not')), table];
    const shared = JourneyCompare.sharedStars(state.players, this.#data.basarimlar);
    if (shared.ortak.length) out.push(el('p', 'detail', t('defter.kars.ortak', { liste: shared.ortak.join(', ') })));
    for (const y of shared.yalniz) if (y.yildizlar.length) out.push(el('p', 'detail small', t('defter.kars.yalniz', { ad: y.name, liste: y.yildizlar.join(', ') })));
    return out;
  }

  #journey(state, player) {
    const t = this.#t;
    const yol = player.story?.yol ?? { kutu: 0, ziyaret: [] };
    const ending = Endings.compose(player, this.#data.sonlar, this.#data.karakterler, (id) => this.#graph.getNode(id)?.name ?? id);
    const out = [];
    if (player.finished) {
      const wrap = el('div', 'journal-ending');
      wrap.append(this.#portrait(player, ending));
      const text = el('div', 'journal-ending-text');
      text.append(el('p', 'journal-title', ending.unvan));
      for (const para of ending.paragraflar) text.append(el('p', 'journal-para', para));
      wrap.append(text);
      out.push(wrap);
    } else {
      out.push(el('p', 'muted', t('defter.suruyor', { unvan: ending.unvan })));
    }
    const names = yol.ziyaret.map((id) => this.#graph.getNode(id)?.name ?? id);
    out.push(el('p', 'detail', t('defter.ozet', { tur: state.round, kutu: yol.kutu, yer: names.length, yol: player.fog?.roads?.length ?? 0 })));
    if (names.length) out.push(el('p', 'detail small muted', names.join(' · ')));
    return out;
  }

  // Piksel portre: yönelime göre çerçeve, köşelerde Alageyik boynuzu ya da Kurt kulağı, dilek gerçekleştiyse yıldız
  #portrait(player, ending) {
    const W = 180, H = 220;
    const c = document.createElement('canvas');
    c.width = W; c.height = H; c.className = 'pixel portrait';
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    const frame = FRAME[ending.yon] ?? FRAME.orta;
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = frame; ctx.fillRect(4, 4, W - 8, H - 8);
    const bg = ctx.createLinearGradient(0, 14, 0, H - 14);
    bg.addColorStop(0, ending.yon === 'Kurt' ? '#2a1e22' : ending.yon === 'Alageyik' ? '#3a4a5a' : '#30302c');
    bg.addColorStop(1, '#1a1612');
    ctx.fillStyle = bg; ctx.fillRect(14, 14, W - 28, H - 28);
    // Zemin
    ctx.fillStyle = '#4a3a2a'; ctx.fillRect(14, H - 60, W - 28, 46);
    const sprite = spriteCanvas(player.gender, player.color, 8, player.look);
    ctx.drawImage(sprite, (W - sprite.width) / 2, H - 60 - sprite.height + 18);
    // Simge
    ctx.fillStyle = frame;
    if (ending.yon === 'Alageyik') {
      for (const x of [22, W - 38]) { ctx.fillRect(x + 6, 22, 4, 16); ctx.fillRect(x, 22, 4, 8); ctx.fillRect(x + 12, 22, 4, 8); ctx.fillRect(x, 28, 16, 3); }
    } else if (ending.yon === 'Kurt') {
      for (const x of [22, W - 38]) { ctx.fillRect(x, 30, 16, 4); ctx.fillRect(x + 2, 26, 4, 4); ctx.fillRect(x + 10, 26, 4, 4); ctx.fillRect(x + 3, 22, 2, 4); ctx.fillRect(x + 11, 22, 2, 4); }
    }
    if (ending.dilek?.sonuc) {
      ctx.fillStyle = '#f0d070';
      const sx = W / 2 - 6, sy = 20;
      ctx.fillRect(sx + 4, sy, 4, 12); ctx.fillRect(sx, sy + 4, 12, 4); ctx.fillRect(sx + 2, sy + 2, 8, 8);
    }
    if (player.bundle.hasItem('muhur')) { ctx.fillStyle = '#c8402e'; ctx.fillRect(W - 40, H - 44, 14, 14); ctx.fillStyle = '#f0d070'; ctx.fillRect(W - 36, H - 40, 6, 6); }
    return c;
  }

  #people(player) {
    const t = this.#t;
    const npcs = Object.entries(player.story?.npc ?? {});
    if (!npcs.length) return [el('p', 'muted', t('defter.kimse'))];
    return npcs.map(([id, n]) => {
      const row = el('div', 'npc-row');
      const name = this.#data.karakterler?.[id]?.ad ?? id;
      const g = n.guven ?? 0;
      row.append(el('strong', null, name), el('span', `small ${g > 0 ? 'pos' : g < 0 ? 'neg' : 'muted'}`,
        `${n.durum ? t(`defter.durum.${n.durum}`) : t('defter.durum.tanisti')} · ${t('defter.guven', { n: g > 0 ? `+${g}` : g })}`));
      return row;
    });
  }

  #traces(player) {
    const t = this.#t;
    const list = player.journal ?? [];
    const out = [];
    if (!list.length) out.push(el('p', 'muted', t('defter.iz_yok')));
    for (const iz of list) out.push(el('p', 'detail', `• ${iz}`));
    if (player.bundle.burdens.length) {
      out.push(el('p', 'detail neg', `${t('oyun.manevi')}: ${player.bundle.burdens.join(', ')}`));
    }
    return out;
  }

  #quests(player) {
    const t = this.#t;
    const out = [];
    const wish = Wishes.of(player);
    if (wish) {
      out.push(el('p', 'journal-title', `${t('dilek.baslik')}: ${wish.ad}`));
      out.push(el('p', 'small muted', wish.aciklama));
      for (const c of Wishes.progress(player)) out.push(el('p', `detail small ${c.ok ? 'pos' : 'muted'}`, `${c.ok ? '✓' : '·'} ${c.metin}`));
    }
    const all = Object.entries(Quests.all(player));
    if (!all.length) out.push(el('p', 'muted', t('defter.gorev_yok')));
    for (const [, q] of all) {
      const line = el('p', `detail ${q.durum === 'bitti' ? 'pos' : q.durum === 'birakildi' ? 'neg' : ''}`,
        `${t(`defter.gorev_durum.${q.durum}`)} ${q.ad}${q.durum === 'aktif' ? ` → ${q.hedefAd}` : ''}`);
      out.push(line);
      if (q.durum === 'aktif' && q.ipucu) out.push(el('p', 'small muted', q.ipucu));
    }
    return out;
  }

  #achievements(player) {
    const t = this.#t;
    const list = this.#data.basarimlar ?? [];
    const status = Achievements.status(player, list);
    const out = [el('p', 'detail', t('defter.basarim_sayi', { n: status.filter((a) => a.kazanildi).length, toplam: status.length }))];
    for (const a of status) {
      const row = el('div', `npc-row${a.kazanildi ? ' pos' : ''}`);
      row.append(el('strong', a.kazanildi ? null : 'muted', `${a.kazanildi ? '★ ' : ''}${a.ad}`), el('span', 'small muted', a.aciklama));
      out.push(row);
    }
    return out;
  }
}
