// BUDALA — Eşinle mini oyun (FAZ 11.9.2, kullanıcı): çift ya da çok kişide, aynı bölgedeyken.
// Aynı cihazda sırayla oynanır (Taş Kağıt Makas'ta ilk seçim gizli kalır). Ödül yok; yalnız keyif.

import { el } from '../dom.js';
import { MiniGames, GameKind } from '../../rules/MiniGames.js';

export class MiniGamePanel {
  #root;
  #t;
  #audio;
  #pair = null;   // [a, b] yolcular
  #game = null;
  #log = [];

  constructor(rootElement, t, { audio = null } = {}) {
    this.#root = rootElement;
    this.#t = t;
    this.#audio = audio;
    this.#root.hidden = true;
    this.#root.addEventListener('click', (e) => { if (e.target === this.#root) this.close(); });
  }

  get open() { return !this.#root.hidden; }

  // Aynı bölgedeki yolcu çiftleri (yolun ya da kavşağın bölgesi: L, S, R, D)
  static pairs(state, graph) {
    const region = (p) => {
      const pos = p.position ?? {};
      if (pos.nodeId) return graph.getNode(graph.canonicalId(pos.nodeId))?.region ?? null;
      return graph.getRoad(pos.roadCode)?.region ?? null;
    };
    const list = state.players.filter((p) => !p.finished);
    const out = [];
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      if (region(list[i]) && region(list[i]) === region(list[j])) out.push([list[i], list[j]]);
    }
    return out;
  }

  show(state, graph) {
    this.#game = null; this.#pair = null; this.#log = [];
    this.#root.hidden = false;
    this.#renderPick(state, graph);
  }

  close() {
    this.#root.hidden = true;
    this.#root.replaceChildren();
  }

  #card() {
    const card = el('div', 'bundle-card minigame-card');
    card.append(el('h3', 'bundle-title', this.#t('minioyun.baslik')));
    return card;
  }

  #renderPick(state, graph) {
    const card = this.#card();
    const cur = state.currentPlayer;
    const pairs = MiniGamePanel.pairs(state, graph).filter(([a, b]) => a === cur || b === cur);
    if (!pairs.length) {
      card.append(el('p', 'warn', this.#t('minioyun.yok')));
    } else {
      card.append(el('p', 'muted', this.#t('minioyun.sec')));
      for (const [a, b] of pairs) {
        const other = a === cur ? b : a;
        const row = el('div', 'action-buttons wrap');
        for (const kind of Object.values(GameKind)) {
          const btn = el('button', 'choice', `${other.name} · ${this.#t(`minioyun.${kind}`)}`);
          btn.addEventListener('click', () => {
            this.#pair = [cur, other];
            this.#game = MiniGames.start({ tur: kind, rakip: other.name }, { ikiKisi: true });
            this.#log = [this.#t(`minioyun.kural_${kind}`)];
            this.#renderGame();
          });
          row.append(btn);
        }
        card.append(row);
      }
    }
    const close = el('button', 'card-continue', this.#t('minioyun.kapat'));
    close.addEventListener('click', () => this.close());
    card.append(close);
    this.#root.replaceChildren(card);
  }

  #turnSide() {
    const g = this.#game;
    if (g.tur === GameKind.TKM) return g.bekleyen ? 'onlar' : 'biz';
    return g.sira;
  }

  #renderGame() {
    const g = this.#game;
    const [a, b] = this.#pair;
    const card = this.#card();
    card.append(el('p', 'card-choice duel-score', `${this.#t(`minioyun.${g.tur}`)} · ${a.name} ${g.biz} – ${g.onlar} ${b.name}`));
    const log = el('div', 'minigame-log');
    for (const line of this.#log.slice(-5)) log.append(el('p', null, line.replaceAll('Sen', a.name)));
    card.append(log);
    if (!g.bitti) {
      const side = this.#turnSide();
      const who = side === 'biz' ? a : b;
      card.append(el('p', 'prompt-title', this.#t('minioyun.sira', { ad: who.name })));
      const row = el('div', 'action-buttons wrap');
      for (const o of MiniGames.options(g)) {
        const btn = el('button', 'choice', o.etiket);
        btn.addEventListener('click', () => {
          const r = MiniGames.play(g, o.id, Math.random, side);
          this.#audio?.play(g.tur === GameKind.TKM ? 'secim' : 'zar');
          this.#log.push(r.bekliyor ? this.#t('minioyun.gizli', { ad: a.name, ad2: b.name }) : r.metin);
          if (r.bitti) { this.#log.push(MiniGames.ending(g).replace('Kazandın', `${a.name} kazandı`)); this.#audio?.play(g.sonuc === 'berabere' ? 'sonuc' : 'basarim'); }
          this.#renderGame();
        });
        row.append(btn);
      }
      card.append(row);
    } else {
      const again = el('button', 'choice', this.#t('minioyun.tekrar'));
      again.addEventListener('click', () => {
        this.#game = MiniGames.start({ tur: g.tur, rakip: b.name }, { ikiKisi: true });
        this.#log = [];
        this.#renderGame();
      });
      card.append(again);
    }
    const close = el('button', 'card-continue', this.#t('minioyun.kapat'));
    close.addEventListener('click', () => this.close());
    card.append(close);
    this.#root.replaceChildren(card);
  }
}
