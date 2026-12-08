// BUDALA — Mekân etkileşimi penceresi (Terk Edilmiş Kale gibi özel yerler ve kasabadaki hikâye karşılaşmaları)
// Kart penceresine benzer ama kart destesinden değil, data/locations.json'dan gelir.
// Seçenekler A, B, C... tuşlarıyla; sonuç ekranında Enter devam eder.

import { MiniGames } from '../../rules/MiniGames.js';
import { el } from '../dom.js';
import { portraitCanvas } from '../../render/Portraits.js';

// FAZ 11, 3. adım (kullanıcı): konuşma bir sahne. Konuşanın portresi, metin harf harf (~28 harf/sn; ayardaki hıza göre),
// konuşurken ağız oynar, arada göz kırpar; tıklayınca (ya da Enter/Boşluk) cümle tamamlanır; seçenekler yazı bitince
// küçük bir açılma animasyonuyla gelir. Birkaç harfte bir hafif konuşma sesi. Çevrimiçinde yazılma her cihazda yerel.
const CPS = Object.freeze({ yavas: 20, normal: 28, hizli: 60 });

export class LocationPanel {
  #root;
  #flow;
  #t;
  #onChange;
  #audio;
  #speed;
  #tw = { key: null, start: 0, done: true, text: '', node: null, portrait: null, pid: null, opts: null, blinkAt: 0 };
  #timer = null;

  constructor(rootElement, flow, t, onChange, { audio = null, speed = () => 'normal' } = {}) {
    this.#root = rootElement;
    this.#flow = flow;
    this.#t = t;
    this.#onChange = onChange;
    this.#audio = audio;
    this.#speed = speed;
    // Metne ya da sahneye tıklamak yazıyı tamamlar (seçenek düğmeleri kendi işini yapar)
    rootElement.addEventListener('click', (e) => { if (!this.#tw.done && !e.target.closest('button')) this.#complete(); });
  }

  get open() {
    return !this.#root.hidden;
  }

  render(state, { visible = true } = {}) {
    const visit = state.locationVisit;
    const show = Boolean(visit) && visible && !state.activeCard;
    this.#root.hidden = !show;
    if (!show) return this.#root.replaceChildren();
    const locations = this.#flow.locations;
    const inter = locations.interaction(visit.interactionId);
    const player = state.players[visit.playerIndex];
    const box = el('article', 'card location-card');
    const head = el('header', 'card-head');
    head.append(el('span', 'card-deck', this.#t('mekan.ust')), el('span', 'card-owner', player.name));
    box.append(head, el('h3', 'card-title', inter.baslik));

    const speaker = inter.konusan ? locations.characterName(inter.konusan) : null;
    const pid = inter.konusan ?? null;
    let typed = null; // { text, node } harf harf yazılacak söz
    if (visit.stage === 'secim') {
      if (!visit.used.length) {
        const said = speaker ? this.#say(speaker, inter.metin, pid) : this.#plain(el('p', 'card-text', inter.metin), inter.metin);
        typed = said.typed;
        box.append(...said.nodes);
      }
      if (visit.game && !visit.game.bitti) { // (FAZ 11.9.2) mini oyun: skor
        const g = visit.game;
        box.append(el('p', 'card-choice duel-score', this.#t(`minioyun.skor_${g.tur}`, { rakip: g.rakip, biz: g.biz, onlar: g.onlar, el: g.el + 1 })));
        if (!g.el && !g.biz && !g.onlar) box.append(el('p', 'small muted', this.#t(`minioyun.kural_${g.tur}`)));
      }
      if (visit.duel && !visit.duel.bitti) { // (FAZ 11.5) düello: skor ve sıradaki el
        box.append(el('p', 'card-choice duel-score', this.#t('duello.skor', { rakip: visit.duel.rakip, el: visit.duel.el + 1, eller: visit.duel.eller, biz: visit.duel.biz, onlar: visit.duel.onlar })));
        if (!visit.duel.el) box.append(el('p', 'small muted', this.#t('duello.kural')));
      }
      const opts = el('div', 'scene-options');
      this.#options(state).forEach((o, i) => {
        const key = String.fromCharCode(65 + i);
        const b = el('button', `card-option${o.yonelim ? (o.yonelim === 'Kurt' ? ' wolf-option' : ' stag-option') : ''}`);
        b.append(el('span', 'opt-key', key), el('span', 'opt-label', o.etiket));
        if (o.yonelim) b.append(el('span', 'opt-note', this.#t('mekan.yonelim', { yon: o.yonelim })));
        if (o.not) b.append(el('span', 'opt-note', o.not));
        if (o.sinav) b.append(el('span', 'opt-note', this.#t('mekan.sinav', { kaynak: o.sinav.kaynak, esik: o.sinavEsik, mevcut: player.resources.get(o.sinav.kaynak) })));
        if (o.kilit) {
          b.disabled = true;
          b.append(el('span', 'opt-note', this.#t('mekan.kilit', o.kilit)));
        } else b.addEventListener('click', () => this.#choose(state, o.id));
        b.style.animationDelay = `${i * 70}ms`;
        opts.append(b);
      });
      box.append(opts);
      this.#root.replaceChildren(box);
      return this.#startTyping(visit, typed, pid, opts);
    } else {
      const r = visit.result;
      if (r.soz) box.append(this.#bubble(this.#t('mekan.sen', { ad: player.name }), r.label, true, `yolcu:${player.gender}:${player.color}`));
      else box.append(el('p', 'card-choice', `» ${r.label}`));
      if (r.sinav) box.append(el('p', `card-choice ${r.sinav.basari ? 'pos' : 'neg'}`, this.#t(r.sinav.basari ? 'mekan.sinav_kazandin' : 'mekan.sinav_kaybettin', r.sinav)));
      if (r.text) {
        const said = speaker && !r.duello && !r.oyun ? this.#say(speaker, r.text, pid) : this.#plain(el('p', `card-text dialog${r.duello || r.oyun ? ' duel-text' : ''}`, r.text), r.text);
        typed = said.typed;
        box.append(...said.nodes);
      }
      const after = el('div', 'scene-options'); // sonuç, sorular ve devam: yazı bitince
      const list = el('ul', 'card-changes');
      for (const c of r.changes) {
        const line = this.#changeText(c);
        if (line) list.append(el('li', (c.olan ?? c.delta ?? 0) < 0 || c.guven < 0 || c.tur === 'manevi_yuk' || c.tur === 'esya_gitti' ? 'neg' : 'pos', line));
      }
      after.append(list);
      // Seçim soruları (ör. hangi eşyayı vereceksin)
      (r.choices ?? []).forEach((choice, ci) => {
        const q = el('div', 'choice-box');
        q.append(el('p', null, this.#t(`kart.soru.${choice.tur}`)));
        const row = el('div', 'choice-group wrap');
        choice.secenekler.forEach((opt, oi) => {
          const b = el('button', 'choice', opt.etiket);
          b.addEventListener('click', () => { this.#flow.answerLocationChoice(state, ci, oi); this.#onChange({}); });
          row.append(b);
        });
        q.append(row);
        after.append(q);
      });
      if (r.choices?.length) { box.append(after); this.#root.replaceChildren(box); return this.#startTyping(visit, typed, pid, after); }
      // (FAZ 11.9.2) Mini oyun sürüyor: sonraki hamleler hemen burada (ara "devam" yok)
      if (r.oyun && !r.oyun.bitti && visit.game && !visit.game.bitti) {
        const g = visit.game;
        after.append(el('p', 'card-choice duel-score', this.#t(`minioyun.skor_${g.tur}`, { rakip: g.rakip, biz: g.biz, onlar: g.onlar, el: g.el + 1 })));
        const moves = el('div', 'action-buttons wrap');
        for (const m of MiniGames.options(g)) {
          const b = el('button', 'card-option', m.etiket);
          b.addEventListener('click', () => { this.#flow.finishLocation(state); this.#choose(state, m.id); });
          moves.append(b);
        }
        after.append(moves);
        box.append(after);
        this.#root.replaceChildren(box);
        return this.#startTyping(visit, typed, pid, after);
      }
      const next = el('button', 'card-continue', r.devam ? this.#t(speaker || r.sonraki ? 'mekan.konus_devam' : 'mekan.devam') : this.#t('mekan.kapat'));
      next.addEventListener('click', () => this.#finish(state));
      after.append(next);
      box.append(after);
      this.#root.replaceChildren(box);
      return this.#startTyping(visit, typed, pid, after);
    }
    this.#root.replaceChildren(box);
  }

  // (FAZ 11.9.2, kullanıcı) Anlatım ile konuşma ayrı: tırnak içi sözler konuşanın balonunda, aradaki anlatım balonun dışında.
  // Tırnak yoksa metnin tamamı balonda (eskisi gibi). Dönen: { nodes, typed: { text, segs: [{ node, text }] } }
  #say(speaker, text, pid) {
    const parts = LocationPanel.splitSpeech(text);
    if (!parts.some((x) => x.soz)) { // tırnaksız metin anlatımdır: konuşanın adı üstte küçük, yazı balonsuz
      const who = el('p', 'scene-who', speaker);
      const n = el('p', 'scene-narration', text);
      return { nodes: [who, n], typed: { text, segs: [{ node: n, text, soz: false }] } };
    }
    if (parts.length === 1) {
      const b = this.#bubble(speaker, parts[0].text, false, pid);
      return { nodes: [b], typed: { text: parts[0].text, segs: [{ node: b.querySelector('.speech-text'), text: parts[0].text }], portrait: b.querySelector('.scene-portrait') } };
    }
    const nodes = [];
    const segs = [];
    let portrait = null;
    let first = true;
    for (const part of parts) {
      if (part.soz) {
        const b = this.#bubble(first ? speaker : '', part.text, false, first ? pid : null);
        if (!first) b.classList.add('cont');
        portrait ??= b.querySelector('.scene-portrait');
        first = false;
        nodes.push(b);
        segs.push({ node: b.querySelector('.speech-text'), text: part.text, soz: true });
      } else {
        const n = el('p', 'scene-narration', part.text);
        nodes.push(n);
        segs.push({ node: n, text: part.text, soz: false });
      }
    }
    return { nodes, typed: { text: segs.map((x) => x.text).join(''), segs, portrait } };
  }

  #plain(node, text) {
    return { nodes: [node], typed: { text, segs: [{ node, text }] } };
  }

  // "Anlatım: "Söz" anlatım" → [{ text, soz }]
  static splitSpeech(text) {
    const out = [];
    const re = /"([^"]+)"|“([^”]+)”|«([^»]+)»/g;
    let last = 0;
    let m;
    while ((m = re.exec(text))) {
      const before = text.slice(last, m.index).trim();
      if (before) out.push({ text: before, soz: false });
      out.push({ text: (m[1] ?? m[2] ?? m[3]).trim(), soz: true });
      last = re.lastIndex;
    }
    const rest = text.slice(last).trim();
    if (rest) out.push({ text: rest, soz: false });
    return out.length ? out : [{ text, soz: false }];
  }

  // Konuşma satırı: portre + ad + söz. me: yolcunun kendi sözü (sağda)
  #bubble(who, text, me = false, portraitId = null) {
    const line = el('div', `scene-line${me ? ' me' : ''}`);
    const b = el('div', `speech${me ? ' me' : ''}`);
    if (who) b.append(el('span', 'speech-who', who));
    b.append(el('p', 'speech-text', text));
    if (portraitId) {
      const frame = el('div', 'scene-portrait');
      frame.append(portraitCanvas(portraitId));
      line.append(frame);
    }
    line.append(b);
    return line;
  }

  // ---- Harf harf yazılma ----
  #startTyping(visit, typed, pid, opts) {
    const key = typed ? `${visit.interactionId}|${visit.stage}|${visit.used.length}|${typed.text}` : null;
    if (!typed) { this.#tw = { ...this.#tw, key: null, done: true }; opts.classList.add('pop'); return; }
    if (key !== this.#tw.key) this.#tw = { key, start: performance.now(), done: false, text: typed.text, blinkAt: performance.now() + 2500 };
    const first = typed.segs[0].node;
    Object.assign(this.#tw, { node: first, segs: typed.segs, opts, pid, portrait: typed.portrait ?? first.closest('.scene-line')?.querySelector('.scene-portrait') });
    // Pencere yazı aktıkça zıplamasın: tam metnin yüksekliği baştan ayrılır
    for (const sg of typed.segs) {
      sg.node.textContent = sg.text;
      if (sg.node.offsetHeight) sg.node.style.minHeight = `${sg.node.offsetHeight}px`;
    }
    if (this.#tw.done) { opts.classList.add('pop', 'shown'); this.#frame(true); }
    else { opts.classList.add('waiting'); this.#frame(false); }
    clearInterval(this.#timer);
    this.#timer = setInterval(() => this.#tick(), 40);
  }

  #tick() {
    if (this.#root.hidden || !this.#tw.node?.isConnected) { clearInterval(this.#timer); this.#timer = null; return; }
    const tw = this.#tw;
    const now = performance.now();
    if (!tw.done) {
      const cps = CPS[this.#speed()] ?? CPS.normal;
      const n = Math.min(tw.text.length, Math.floor(((now - tw.start) / 1000) * cps));
      if (n !== tw.shown) {
        this.#paintSegs(n);
        if (n % 3 === 0 && /\S/.test(tw.text[n - 1] ?? '')) this.#audio?.play('konusma', { f: 260 + (hashOf(tw.pid) % 160) });
        tw.shown = n;
      }
      if (n >= tw.text.length) return this.#complete();
      this.#setPortrait({ talk: this.#inSpeech(n) && Math.floor(now / 110) % 2 === 0 && /[^\s.,!?…"]/.test(tw.text[n - 1] ?? '') });
    } else {
      // Boşta: ara sıra göz kırpar
      const blink = now > tw.blinkAt && now < tw.blinkAt + 140;
      if (now > tw.blinkAt + 140) tw.blinkAt = now + 2200 + Math.random() * 2500;
      this.#setPortrait({ blink });
    }
  }

  #frame(done) {
    if (!this.#tw.node) return;
    this.#paintSegs(done ? this.#tw.text.length : (this.#tw.shown ?? 0));
  }

  #setPortrait(frame) {
    const holder = this.#tw.portrait;
    if (!holder || !this.#tw.pid) return;
    const k = `${frame.talk ? 1 : 0}${frame.blink ? 1 : 0}`;
    if (holder.dataset.k === k) return;
    holder.dataset.k = k;
    holder.replaceChildren(portraitCanvas(this.#tw.pid, frame));
  }

  // İlk n harf: parçalara sırayla dağıtılır (anlatım ve balonlar)
  #paintSegs(n) {
    let left = n;
    for (const sg of this.#tw.segs ?? [{ node: this.#tw.node, text: this.#tw.text }]) {
      sg.node.textContent = sg.text.slice(0, Math.max(0, left));
      left -= sg.text.length;
    }
  }

  // n. harf bir sözün içinde mi (portre yalnız konuşurken ağız oynatır)
  #inSpeech(n) {
    let at = 0;
    for (const sg of this.#tw.segs ?? []) {
      if (n <= at + sg.text.length) return sg.soz !== false;
      at += sg.text.length;
    }
    return true;
  }

  // Yazıyı hemen tamamla, seçenekleri aç
  #complete() {
    const tw = this.#tw;
    if (tw.done) return;
    tw.done = true;
    if (tw.node) this.#paintSegs(tw.text.length);
    tw.opts?.classList.remove('waiting');
    tw.opts?.classList.add('pop', 'shown');
    this.#setPortrait({});
  }

  get typing() {
    return !this.#tw.done && !this.#root.hidden;
  }

  #options(state) {
    return this.#flow.locations.options(state);
  }

  #choose(state, id) {
    const r = this.#flow.chooseLocation(state, id);
    this.#onChange({ moved: r.moved, bitti: r.bitti });
  }

  #finish(state) {
    this.#flow.finishLocation(state);
    this.#onChange({});
  }

  handleKey(state, event) {
    const visit = state.locationVisit;
    if (!visit || state.activeCard) return false;
    // Yazı sürerken herhangi bir tuş önce cümleyi tamamlar
    if (this.typing && (event.key === 'Enter' || event.key === ' ' || /^[a-z]$/i.test(event.key))) { this.#complete(); return true; }
    if (visit.stage === 'sonuc' && event.key === 'Enter') { this.#finish(state); return true; }
    if (visit.stage === 'secim' && /^[a-z]$/i.test(event.key)) {
      const o = this.#options(state)[event.key.toUpperCase().charCodeAt(0) - 65];
      if (o && !o.kilit) { this.#choose(state, o.id); return true; }
    }
    return false;
  }

  #changeText(c) {
    const sign = (n) => (n > 0 ? `+${n}` : `${n}`);
    switch (c.tur) {
      case 'kaynak': return c.ustalik ? this.#t('kart.degisim.ustalik', { istenen: sign(c.istenen), olan: c.olan ? sign(c.olan) : '+½', ad: c.ad }) : `${sign(c.olan)} ${c.ad}`;
      case 'enerji': return `${sign(c.olan ?? c.delta)} Enerji`;
      case 'defter': return this.#t('mekan.defter', { iz: c.iz });
      case 'gorev': return this.#t(`gorev.${c.durum}`, { ad: c.ad, yer: c.hedef ?? '' });
      case 'tutum': return this.#t(c.durum ? `mekan.tutum.${c.durum}` : 'mekan.tutum.guven', { ad: c.karakter, n: sign(c.guven) });
      case 'manevi_yuk': return this.#t('mekan.yuk', { ad: c.ad });
      case 'esya_eklendi': return `+ ${c.ad ?? c.esya ?? ''}`.trim();
      case 'esya_gitti': return `− ${c.ad}`;
      case 'gorunum': return this.#t('mekan.gorunum', { ad: c.ad });
      case 'emanet_teslim': return this.#t('mekan.emanet_teslim', { ad: c.ad, itibar: c.itibar, alageyik: c.alageyik,
        hediye: c.hediye ? this.#t('mekan.hediye', { ad: c.hediye }) : '' });
      default: return null;
    }
  }
}

function hashOf(s) {
  let h = 7;
  for (const ch of String(s ?? '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}
