// BUDALA — Mekân etkileşimi penceresi (Terk Edilmiş Kale gibi özel yerler ve kasabadaki hikâye karşılaşmaları)
// Kart penceresine benzer ama kart destesinden değil, data/locations.json'dan gelir.
// Seçenekler A, B, C... tuşlarıyla; sonuç ekranında Enter devam eder.

import { el } from '../dom.js';

export class LocationPanel {
  #root;
  #flow;
  #t;
  #onChange;

  constructor(rootElement, flow, t, onChange) {
    this.#root = rootElement;
    this.#flow = flow;
    this.#t = t;
    this.#onChange = onChange;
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
    if (visit.stage === 'secim') {
      if (!visit.used.length) box.append(speaker ? this.#bubble(speaker, inter.metin) : el('p', 'card-text', inter.metin));
      this.#options(state).forEach((o, i) => {
        const key = String.fromCharCode(65 + i);
        const b = el('button', `card-option${o.yonelim ? (o.yonelim === 'Kurt' ? ' wolf-option' : ' stag-option') : ''}`);
        b.append(el('span', 'opt-key', key), el('span', 'opt-label', o.etiket));
        if (o.yonelim) b.append(el('span', 'opt-note', this.#t('mekan.yonelim', { yon: o.yonelim })));
        if (o.sinav) b.append(el('span', 'opt-note', this.#t('mekan.sinav', { kaynak: o.sinav.kaynak, esik: o.sinavEsik, mevcut: player.resources.get(o.sinav.kaynak) })));
        if (o.kilit) {
          b.disabled = true;
          b.append(el('span', 'opt-note', this.#t('mekan.kilit', o.kilit)));
        } else b.addEventListener('click', () => this.#choose(state, o.id));
        box.append(b);
      });
    } else {
      const r = visit.result;
      if (r.soz) box.append(this.#bubble(this.#t('mekan.sen', { ad: player.name }), r.label, true));
      else box.append(el('p', 'card-choice', `» ${r.label}`));
      if (r.sinav) box.append(el('p', `card-choice ${r.sinav.basari ? 'pos' : 'neg'}`, this.#t(r.sinav.basari ? 'mekan.sinav_kazandin' : 'mekan.sinav_kaybettin', r.sinav)));
      if (r.text) box.append(speaker ? this.#bubble(speaker, r.text) : el('p', 'card-text dialog', r.text));
      const list = el('ul', 'card-changes');
      for (const c of r.changes) {
        const line = this.#changeText(c);
        if (line) list.append(el('li', (c.olan ?? c.delta ?? 0) < 0 || c.guven < 0 || c.tur === 'manevi_yuk' || c.tur === 'esya_gitti' ? 'neg' : 'pos', line));
      }
      box.append(list);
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
        box.append(q);
      });
      if (r.choices?.length) { this.#root.replaceChildren(box); return; }
      const next = el('button', 'card-continue', r.devam ? this.#t(speaker || r.sonraki ? 'mekan.konus_devam' : 'mekan.devam') : this.#t('mekan.kapat'));
      next.addEventListener('click', () => this.#finish(state));
      box.append(next);
    }
    this.#root.replaceChildren(box);
  }

  // Konuşma balonu (piksel): konuşanın adı + sözü. me: yolcunun kendi sözü (sağa yaslı)
  #bubble(who, text, me = false) {
    const b = el('div', `speech${me ? ' me' : ''}`);
    b.append(el('span', 'speech-who', who), el('p', 'speech-text', text));
    return b;
  }

  #options(state) {
    return this.#flow.locations.options(state);
  }

  #choose(state, id) {
    const r = this.#flow.chooseLocation(state, id);
    this.#onChange({ moved: r.moved });
  }

  #finish(state) {
    this.#flow.finishLocation(state);
    this.#onChange({});
  }

  handleKey(state, event) {
    const visit = state.locationVisit;
    if (!visit || state.activeCard) return false;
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
      case 'emanet_teslim': return this.#t('mekan.emanet_teslim', { ad: c.ad, itibar: c.itibar, alageyik: c.alageyik,
        hediye: c.hediye ? this.#t('mekan.hediye', { ad: c.hediye }) : '' });
      default: return null;
    }
  }
}
