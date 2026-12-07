// BUDALA — Kart penceresi
// Ekrandaki kartı (state.activeCard) çizer: başlık, metin, seçenekler → sonuç, değişiklikler, seçim soruları.
// Kural uygulamaz; her şeyi CardFlow'a sorar ve ona yaptırır. İki yolcu da aynı ekranda görür, kararı sırası gelen verir.

import { el } from '../dom.js';
import { CardStage } from '../../rules/CardFlow.js';
import { cardArt } from '../../render/CardArt.js';

// Destelerin kart üstü renk şeridi
const DECK_COLORS = Object.freeze({
  1: '#c8853d', 2: '#5f9e4a', 3: '#a8473a', 4: '#8a5fb0', 5: '#3d6c8a',
  6: '#c9b27a', 7: '#7d7d7d', 8: '#d4a72c', 9: '#8b6a3e'
});

export class CardPanel {
  #root;
  #flow;
  #texts;
  #onChange;
  #onFinished;
  #seen = { card: null, stage: null }; // açılış ve sonuç animasyonu yalnız ilk görünüşte

  // onChange: kart üzerinde bir şey değişince oyun ekranı kendini yeniden çizsin
  // onFinished: kart kapanınca (harita etkileri uygulansın diye)
  constructor(rootElement, cardFlow, texts, onChange, onFinished = () => {}) {
    this.#root = rootElement;
    this.#flow = cardFlow;
    this.#texts = texts;
    this.#onChange = onChange;
    this.#onFinished = onFinished;
  }

  #t(path, params) {
    return this.#texts.t(path, params);
  }

  render(state) {
    const entry = state.activeCard;
    this.#root.hidden = !entry;
    if (!entry) {
      this.#root.replaceChildren();
      return;
    }
    const card = this.#flow.cardOf(entry);
    const player = state.players[entry.playerIndex];

    const box = el('article', `card deck-${entry.deckId}`);
    box.style.setProperty('--deck-color', DECK_COLORS[entry.deckId] ?? '#888');
    // FAZ 11: kart açılırken dönerek gelir; sonuç açılınca parıltı
    const cardKey = `${entry.playerIndex}|${entry.deckId}|${entry.cardId}|${state.round}`;
    if (this.#seen.card !== cardKey) { box.classList.add('card-enter'); this.#seen = { card: cardKey, stage: entry.stage }; }
    else if (this.#seen.stage !== entry.stage) { box.classList.add('card-reveal'); this.#seen.stage = entry.stage; }

    const head = el('header', 'card-head');
    head.append(
      el('span', 'card-deck', this.#flow.deckName(entry.deckId)),
      el('span', 'card-owner', player.name)
    );
    const art = el('div', 'card-art-frame');
    art.append(cardArt(entry.deckId, { id: entry.cardId, title: card.title }));
    box.append(head, art, el('h3', 'card-title', card.title));

    const text = el('p', card.textType === 'diyalog' ? 'card-text dialog' : 'card-text', card.textType === 'diyalog' ? `“${card.text}”` : card.text);
    box.append(text);

    if (entry.stage === CardStage.CHOOSE) box.append(this.#chooseView(state, entry));
    else box.append(this.#resultView(state, entry));

    this.#root.replaceChildren(box);
  }

  #chooseView(state, entry) {
    const wrap = el('div', 'card-options');

    if (entry.cancelled) {
      wrap.append(el('p', 'ok', this.#t(entry.cancelReason === 'tufek' ? 'kart.iptal_tufek' : 'kart.iptal_edildi')));
      wrap.append(this.#button(this.#t('kart.devam'), () => this.#choose(state, null), 'card-continue'));
      return wrap;
    }

    // Tüccar seni tanıyor (Kötü Şöhret) ya da lanetlisin: alışveriş yok
    if (entry.merchant && entry.merchant.access !== 'acik') {
      wrap.append(el('p', 'warn', this.#t(`ticaret.giris.${entry.merchant.access}`)));
      wrap.append(this.#button(this.#t('kart.devam'), () => this.#choose(state, null), 'card-continue'));
      return wrap;
    }

    const options = this.#flow.optionsFor(state, entry);
    if (options.length === 0) {
      // Şans kartı: seçim yok, sadece sonuç
      wrap.append(this.#button(this.#t('kart.ne_oldu'), () => this.#choose(state, null), 'card-continue'));
      return wrap;
    }

    if (options.some((o) => o.zorunluAcildi)) wrap.append(el('p', 'warn small', this.#t('kart.zorunlu_acildi')));
    for (const opt of options) {
      const button = el('button', `card-option${opt.gizli ? ' hidden-option' : ''}${opt.ayril ? ' leave-option' : ''}`);
      const label = opt.ayril ? this.#t('ticaret.ayril')
        : opt.ozel === 'gizem' ? this.#t('kart.sirri_coz', { n: opt.bedel })
          : (opt.ozel ? this.#t(`ticaret.ozel.${opt.ozel}`) : opt.etiket);
      button.append(el('span', 'opt-key', opt.anahtar), el('span', 'opt-label', label));
      if (opt.ozel) button.classList.add('special-option');
      if (opt.teklif) button.append(el('span', 'opt-offer', `${opt.teklif}${opt.indirim ? `  ${this.#t('ticaret.indirimli')}` : ''}`));
      if (opt.gizli) button.append(el('span', 'opt-note', this.#t('kart.gizli_secenek')));
      if (opt.gozetlenme && !opt.kilit) button.append(el('span', 'opt-note', this.#t('kart.gozetlenme_not', opt.gozetlenme)));
      if (opt.ozel === 'gizem') button.append(el('span', 'opt-note', this.#t('kart.sirri_coz_not')));
      if (opt.yonelim) {
        button.classList.add(opt.yonelim === 'Kurt' ? 'wolf-option' : 'stag-option');
        button.append(el('span', 'opt-note', this.#t('kart.yonelim_secenek', { yon: opt.yonelim })));
      }
      if (opt.kilit) {
        button.disabled = true;
        button.append(el('span', 'opt-note', this.#lockText(opt.kilit)));
      } else {
        button.addEventListener('click', () => this.#choose(state, opt.anahtar));
      }
      wrap.append(button);
      // Kurt tarafındaysan: bedel ödemeden al (Kötü Şöhret)
      if (opt.calinabilir) {
        const steal = el('button', 'card-option steal-option');
        steal.append(el('span', 'opt-key', '☾'), el('span', 'opt-label', this.#t('ticaret.cal', { n: opt.anahtar })),
          el('span', 'opt-note', this.#t('ticaret.cal_not')));
        steal.addEventListener('click', () => {
          this.#flow.choose(state, opt.anahtar, { steal: true });
          this.#onChange();
        });
        wrap.append(steal);
      }
    }
    return wrap;
  }

  #resultView(state, entry) {
    const outcome = entry.outcome;
    const wrap = el('div', 'card-result');

    if (outcome.optionLabel) wrap.append(el('p', 'muted small', `${outcome.optionKey}) ${outcome.optionLabel}`));
    if (outcome.variantName) wrap.append(el('p', 'variant-name', outcome.variantName));
    if (outcome.text) wrap.append(el('p', 'result-text', outcome.text));

    const list = el('ul', 'change-list');
    for (const change of outcome.changes) {
      const line = this.#changeText(change);
      if (line) list.append(el('li', this.#changeClass(change), line));
    }
    wrap.append(list);

    // Seçim soruları (ör. "+1 Alageyik veya +1 Kurt")
    outcome.choices.forEach((choice, choiceIndex) => {
      const box = el('div', 'choice-box');
      box.append(el('p', null, this.#t(`kart.soru.${choice.tur}`)));
      const row = el('div', 'choice-group');
      choice.secenekler.forEach((option, optionIndex) => {
        row.append(this.#button(option.etiket, () => {
          this.#flow.answerChoice(state, choiceIndex, optionIndex);
          this.#onChange();
        }, 'choice'));
      });
      box.append(row);
      wrap.append(box);
    });

    if (outcome.choices.length === 0) {
      wrap.append(this.#button(this.#t('kart.tamam'), () => {
        this.#flow.finish(state);
        this.#onFinished();
        this.#onChange();
      }, 'card-continue'));
    }
    return wrap;
  }

  // Klavye: A/B/C/D seçer, Enter kartı kapatır. Bir şey yaptıysa true döner.
  handleKey(state, event) {
    const entry = state.activeCard;
    if (!entry) return false;
    if (entry.stage === CardStage.CHOOSE) {
      if (event.key === 'Enter' && (entry.cancelled || this.#flow.optionsFor(state, entry).length === 0)) {
        this.#choose(state, null);
        return true;
      }
      const key = event.key.toUpperCase();
      const option = this.#flow.optionsFor(state, entry).find((o) => o.anahtar === key && !o.kilit);
      if (option) {
        this.#choose(state, option.anahtar);
        return true;
      }
    } else if (event.key === 'Enter' && this.#flow.canFinish(state)) {
      this.#flow.finish(state);
      this.#onFinished();
      this.#onChange();
      return true;
    }
    return false;
  }

  #choose(state, optionKey) {
    this.#flow.choose(state, optionKey);
    this.#onChange();
  }

  #button(label, onClick, className) {
    const button = el('button', className, label);
    button.addEventListener('click', onClick);
    return button;
  }

  #lockText(lock) {
    if (lock.sebep === 'bedel') return this.#t('ticaret.kilit', { eksik: lock.eksik.map((e) => `${e.ad} ${e.mevcut}/${e.gerekli}`).join(', ') });
    if (lock.sebep === 'sart') {
      return lock.esya ? this.#t('kart.kilit_sart_esya', lock) : this.#t('kart.kilit_sart', lock);
    }
    if (lock.sebep === 'esya') return this.#t('kart.kilit_esya', lock);
    if (lock.sebep === 'at_var') return this.#t('dukkan.at_var');
    if (lock.sebep === 'gozetlenme') return this.#t('kart.kilit_gozetlenme', lock);
    return this.#t('kart.kilitli');
  }

  #changeClass(change) {
    const value = change.olan ?? change.delta ?? 0;
    if (['esya_gitti', 'manevi_yuk', 'at_kaybi', 'calindi', 'tuccar_yasak', 'tuccar_lanet'].includes(change.tur)) return 'neg';
    if (change.tur === 'indirim' || change.tur === 'at_alindi') return 'pos';
    if (change.tur === 'bekleyen' || change.tur === 'takas_sonra' || change.tur === 'yuk_etkisi') return 'muted';
    if (value < 0) return 'neg';
    if (value > 0 || change.tur === 'defter' || change.tur === 'esya_eklendi' || change.tur === 'manevi_yuk_silindi') return 'pos';
    return null;
  }

  // Değişiklik kaydını Türkçe cümleye çevirir
  #changeText(c) {
    const sign = (n) => (n > 0 ? `+${n}` : `${n}`);
    switch (c.tur) {
      case 'yonelim_tavan':
        return this.#t('kart.degisim.yonelim_tavan', { ad: c.ad });
      case 'kaynak':
        if (c.hafifledi) return this.#t('kart.degisim.hafifledi', { istenen: sign(c.istenen), olan: sign(c.olan), ad: c.ad });
        if (c.ustalik) return this.#t('kart.degisim.ustalik', { istenen: sign(c.istenen), olan: c.olan ? sign(c.olan) : '+½', ad: c.ad });
        if (c.olan === c.istenen) return `${sign(c.olan)} ${c.ad}`;
        return this.#t('kart.degisim.sinir', { istenen: sign(c.istenen), olan: sign(c.olan), ad: c.ad });
      case 'esya_eklendi': {
        const parts = [];
        if (c.adet > 0) parts.push(this.#t('kart.degisim.esya_eklendi', { adet: c.adet, ad: c.ad }));
        if (c.sigmadi > 0) parts.push(this.#t('kart.degisim.sigmadi', { adet: c.sigmadi, ad: c.ad }));
        return parts.join(' · ');
      }
      case 'bekleyen':
        return this.#t(`kart.bekleyen.${c.islem}`, { delta: sign(c.delta ?? 0), adet: c.adet ?? 1 }) ;
      default:
        return this.#t(`kart.degisim.${c.tur}`, {
          ad: c.ad, iz: c.iz, delta: sign(c.delta ?? 0), adet: c.adet, turSayisi: c.turSayisi,
          at: c.at ? this.#t(`harita.at.${c.at}`) : undefined, sohret: c.sohret,
          yukler: c.yukler, istenen: c.istenen, olan: c.olan
        });
    }
  }
}
