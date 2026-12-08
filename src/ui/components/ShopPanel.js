// BUDALA — Kasaba tüccarı penceresi (FAZ 6)
// Tüccarlı köy/kasabada yürüyüşü bitirince "Tüccar (T)" ile açılır. Tezgâhtaki mallar ve fiyatları (seviye ve Alageyik
// indirimi uygulanmış; seviye gösterilmez), Al / Çal (Kurt) düğmeleri; yolcunun satabileceği eşyalar ve Sat.
// Çift modda iki yolcu da ayrı ayrı alışveriş yapar.

import { AlignmentPerks } from '../../rules/AlignmentPerks.js';
import { el } from '../dom.js';
import { ItemCatalog } from '../../items/ItemCatalog.js';
import { MerchantTrade } from '../../rules/MerchantTrade.js';

export class ShopPanel {
  #root;
  #flow;
  #graph;
  #t;
  #onChange;
  #onToast;

  #audio;
  #greeted = new Set(); // bu uğrayışta selam/ret sesi bir kez

  constructor(rootElement, flow, graph, t, { onChange, onToast, audio = null }) {
    this.#audio = audio;
    this.#root = rootElement;
    this.#flow = flow;
    this.#graph = graph;
    this.#t = t;
    this.#onChange = onChange;
    this.#onToast = onToast;
  }

  get open() {
    return !this.#root.hidden;
  }

  show(state) {
    this.#root.hidden = false;
    this.render(state);
  }

  hide() {
    this.#root.hidden = true;
    this.#root.replaceChildren();
  }

  render(state) {
    if (this.#root.hidden) return;
    const shop = this.#flow.shop;
    const visit = state.move?.shop;
    if (!visit) return this.hide();
    const node = this.#graph.getNode(visit.nodeId);

    const box = el('div', 'bundle-card shop-card');
    box.append(el('h3', 'bundle-title', `${node.merchant} · ${node.name}`));
    box.append(el('p', 'muted small', this.#t('dukkan.aciklama')));

    for (const player of this.#flow.inventory.partyOf(state)) {
      const section = el('section', 'bundle-member');
      section.style.borderColor = player.color;
      const head = el('div', 'bundle-head');
      head.append(el('strong', null, player.name), el('span', 'muted', this.#resourcesText(player)));
      section.append(head);

      const problem = shop.problem(state, player);
      const visitKey = `${state.round}|${visit.nodeId}|${player.index}`;
      if (problem && problem !== 'kullanildi') {
        section.append(el('p', 'warn', this.#t(`dukkan.neden.${problem}`)));
        // (FAZ 11.9.2, kullanıcı) Tanınınca ayrı ses; "Üstele" denirse tüccar daha sert reddeder (yalnız söz, kural yok)
        if (!this.#greeted.has(visitKey)) { this.#greeted.add(visitKey); this.#audio?.play('tanindi'); }
        const insist = el('button', 'choice small-choice', this.#t('dukkan.ustele'));
        const reply = el('p', 'shop-greet neg');
        insist.addEventListener('click', () => {
          const lines = this.#t('dukkan.ustele_cevap').split('|');
          reply.textContent = lines[(player.ustele = ((player.ustele ?? -1) + 1)) % lines.length];
          this.#audio?.play('ret');
        });
        section.append(insist, reply);
        box.append(section);
        continue;
      }
      // (FAZ 11.9.2, kullanıcı) Tüccar Dostluğu arttıkça tüccar hal hatır sorar
      if (player.tradeFriendship >= 4) {
        const lines = this.#t(player.tradeFriendship >= 8 ? 'dukkan.selam_dost' : 'dukkan.selam').split('|');
        const k = [...visitKey].reduce((a, ch) => a + ch.charCodeAt(0), 0) % lines.length;
        section.append(el('p', 'shop-greet', lines[k].replace('{ad}', player.name)));
        if (!this.#greeted.has(visitKey)) { this.#greeted.add(visitKey); this.#audio?.play('selam'); }
      }
      if (problem === 'kullanildi') section.append(el('p', 'ok small', this.#t('dukkan.neden.kullanildi')));

      // Şöhret temizle / Borç öde (bu uğrayıştaki işlem sayılır)
      const merchant = shop.merchant;
      if (!problem && (merchant.canRedeem(player) || merchant.canPayDebt(player))) {
        const row = el('div', 'action-buttons');
        if (merchant.canRedeem(player)) {
          const b = el('button', 'choice special', this.#t('ticaret.ozel.sohret'));
          b.addEventListener('click', () => this.#act(state, () => {
            const n = this.#flow.shopRedeem(state, player.index);
            this.#onToast(this.#t('kart.degisim.sohret_temizlendi', { sohret: n }));
          }));
          row.append(b);
        }
        if (merchant.canPayDebt(player)) {
          const b = el('button', 'choice special', this.#t('ticaret.ozel.borc'));
          b.addEventListener('click', () => this.#act(state, () => {
            const paid = this.#flow.shopPayDebt(state, player.index);
            this.#onToast(this.#t('kart.degisim.borc_odendi', { ad: paid.join(' + ') }));
          }));
          row.append(b);
        }
        section.append(row);
      }

      // Tezgâh
      section.append(el('p', 'prompt-title', this.#t('dukkan.tezgah')));
      for (const offer of shop.stock(state)) {
        const row = el('div', 'item-row');
        const info = el('div', 'item-info');
        const { verir, discount } = shop.priceFor(state, player, offer);
        info.append(el('span', 'item-name', offer.ad));
        const entry = offer.tur === 'esya' ? ItemCatalog.get(offer.id) : null;
        info.append(el('span', 'item-meta', `${MerchantTrade.describe(verir, []).replace(/ → $/, '')}${discount ? ` ${this.#t('ticaret.indirimli')}` : ''}${entry ? ` · ${this.#t('bohca.yuk')} ${entry.yuk}` : ` · ${this.#t('dukkan.at')}`}`));
        if (entry?.aciklama) info.append(el('span', 'item-desc', entry.aciklama));
        row.append(info);

        const actions = el('div', 'item-actions');
        const missing = this.#flow.shop && this.#missing(player, verir);
        const noRoom = entry && !player.bundle.canAdd(entry.yuk);
        const buy = el('button', 'choice primary-choice', this.#t('dukkan.al'));
        const hasHorse = offer.tur === 'at' && Boolean(player.horse); // atın varken at alınmaz
        buy.disabled = Boolean(problem) || missing.length > 0 || noRoom || hasHorse;
        if (hasHorse) buy.title = this.#t('dukkan.at_var');
        if (missing.length) buy.title = this.#t('ticaret.kilit', { eksik: missing.map((m) => `${m.ad} ${m.mevcut}/${m.gerekli}`).join(', ') });
        if (noRoom) buy.title = this.#t('bohca.yer_yok');
        buy.addEventListener('click', () => this.#act(state, () => {
          this.#flow.shopBuy(state, player.index, offer.key);
          this.#onToast(this.#t('dukkan.alindi', { ad: offer.ad, kim: player.name }));
        }));
        actions.append(buy);
        if (AlignmentPerks.canSteal(player) && player.notoriety < 3) {
          const steal = el('button', 'choice danger', this.#t('dukkan.cal'));
          steal.disabled = Boolean(problem) || noRoom || hasHorse; // (FAZ 11.9.2) atın varken at çalınmaz
          if (hasHorse) steal.title = this.#t('dukkan.at_var');
          steal.title = this.#t('ticaret.cal_not');
          steal.addEventListener('click', () => this.#act(state, () => {
            const r = this.#flow.shopBuy(state, player.index, offer.key, { steal: true });
            this.#onToast(this.#t('dukkan.calindi', { ad: offer.ad, sohret: this.#t(`ticaret.sohret.${Math.min(r.notoriety, 3)}`) }));
          }));
          actions.append(steal);
        }
        row.append(actions);
        section.append(row);
      }

      // Satış
      const sellable = this.#distinct(player.bundle.items).filter((i) => shop.sellPrice(i));
      if (sellable.length) {
        section.append(el('p', 'prompt-title', this.#t('dukkan.sat_baslik')));
        for (const item of sellable) {
          const price = shop.sellPrice(item);
          const row = el('div', 'item-row');
          const info = el('div', 'item-info');
          info.append(el('span', 'item-name', item.name), el('span', 'item-meta', `→ ${price.miktar} ${price.kaynak}`));
          row.append(info);
          const sell = el('button', 'choice', this.#t('dukkan.sat'));
          sell.disabled = Boolean(problem);
          sell.addEventListener('click', () => this.#act(state, () => {
            const r = this.#flow.shopSell(state, player.index, item.id);
            this.#onToast(this.#t('dukkan.satildi', { ad: r.item.name, n: r.miktar, kaynak: r.kaynak }));
          }));
          const actions = el('div', 'item-actions');
          actions.append(sell);
          row.append(actions);
          section.append(row);
        }
      }
      box.append(section);
    }

    const close = el('button', 'card-continue', this.#t('dukkan.kapat'));
    close.addEventListener('click', () => { this.hide(); this.#onChange(); });
    box.append(close);
    this.#root.replaceChildren(box);
  }

  #missing(player, verir) {
    return verir.filter((l) => player.resources.get(l.kaynak) < l.miktar)
      .map((l) => ({ ad: l.kaynak, gerekli: l.miktar, mevcut: player.resources.get(l.kaynak) }));
  }

  #resourcesText(player) {
    return ['Bilgi', 'İtibar', 'İrade', 'Güç'].map((r) => `${r} ${player.resources.get(r)}`).join(' · ');
  }

  #distinct(items) {
    const seen = new Map();
    for (const i of items) if (!seen.has(i.id)) seen.set(i.id, i);
    return [...seen.values()];
  }

  #act(state, fn) {
    try {
      fn();
    } catch (error) {
      this.#onToast(error.message);
    }
    this.#onChange();
    this.render(state);
  }
}
