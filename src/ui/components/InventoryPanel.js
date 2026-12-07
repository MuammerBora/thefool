// BUDALA — Bohça penceresi (FAZ 5)
// B tuşu ya da "Bohça" düğmesiyle açılır. Sırası gelen yolcunun (çift modda ikisinin) bohçası:
// eşyalar, yükleri, türü ve açıklaması; Kullan / Bırak düğmeleri; kavşakta yerde duran eşyalar ve Al.
// Kural uygulamaz; her şeyi TurnFlow / Inventory / MovementEngine'e sorar.

import { el } from '../dom.js';
import { Errands } from '../../rules/Errands.js';
import { ItemCatalog } from '../../items/ItemCatalog.js';
import { GameConfig } from '../../core/GameConfig.js';
import { bundleGrid, bundleBreakdown } from './PlayerInfo.js';

export class InventoryPanel {
  #root;
  #flow;
  #t;
  #onChange;
  #onToast;

  // onChange: durum değişti (ekran yeniden çizsin), onToast(metin, etkiler): kısa bildirim
  constructor(rootElement, flow, t, { onChange, onToast }) {
    this.#root = rootElement;
    this.#flow = flow;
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
    const inventory = this.#flow.inventory;
    const movement = this.#flow.movement;
    const box = el('div', 'bundle-card');
    // (FAZ 11.9) Başlıkta da kapatma düğmesi: bohça uzayınca alttaki "Kapat"ı aramak gerekmesin
    const head = el('div', 'bundle-title-row');
    const x = el('button', 'choice close-x', '✕');
    x.title = this.#t('bohca.kapat');
    x.addEventListener('click', () => { this.hide(); this.#onChange(); });
    head.append(el('h3', 'bundle-title', this.#t('bohca.baslik')), x);
    box.append(head);

    const canDrop = state.move ? movement.canDropAtNode(state) : false;
    for (const member of inventory.partyOf(state)) {
      box.append(this.#memberSection(state, member, canDrop));
    }

    // Kavşakta yerde duran eşyalar
    const ground = inventory.groundAt(state);
    if (ground.length) {
      const section = el('section', 'bundle-ground');
      section.append(el('p', 'prompt-title', this.#t('bohca.yerde')));
      const canPick = inventory.canPickUp(state);
      ground.forEach((item, index) => {
        const row = el('div', 'item-row');
        const entry = ItemCatalog.get(item.id);
        row.append(this.#itemInfo(item, entry, 1));
        const actions = el('div', 'item-actions');
        for (const member of inventory.partyOf(state)) {
          const label = inventory.partyOf(state).length > 1 ? this.#t('bohca.al_kim', { ad: member.name }) : this.#t('bohca.al');
          const button = el('button', 'choice', label);
          button.disabled = !canPick || !member.bundle.canAdd(item.weight);
          button.title = !canPick ? this.#t('bohca.al_kural') : (!member.bundle.canAdd(item.weight) ? this.#t('bohca.yer_yok') : '');
          button.addEventListener('click', () => this.#act(state, () => {
            const picked = this.#flow.pickUp(state, index, member.index);
            this.#onToast(this.#t('bohca.alindi', { ad: picked.name, kim: member.name }));
          }));
          actions.append(button);
        }
        row.append(actions);
        section.append(row);
      });
      box.append(section);
    }

    // Yolcular arası takas teklifi (aynı bölgede, en çok 3 kutu; karşı taraf kendi sırasında cevaplar)
    const trade = this.#flow.trade;
    if (trade && state.players.length > 1) box.append(this.#tradeSection(state, trade));
    if (trade && state.players.length > 1) { const steal = this.#stealSection(state, trade); if (steal) box.append(steal); }

    box.append(el('p', 'muted small', this.#t('bohca.kurallar')));
    const close = el('button', 'card-continue', this.#t('bohca.kapat'));
    close.addEventListener('click', () => { this.hide(); this.#onChange(); });
    box.append(close);
    this.#root.replaceChildren(box);
  }

  // Tam Kurt: yakındaki yol arkadaşından 1 eşya çal
  #stealSection(state, trade) {
    const me = state.currentPlayer;
    if (trade.stealProblem(state, me) === 'tam_kurt_degil') return null;
    const section = el('section', 'bundle-ground steal-section');
    section.append(el('p', 'prompt-title', this.#t('calma.baslik')));
    for (const target of trade.nearby(state)) {
      const problem = trade.stealProblem(state, target);
      if (problem) { section.append(el('p', 'muted small', `${target.name}: ${this.#t(`calma.neden.${problem}`)}`)); continue; }
      const row = el('div', 'trade-row');
      const pick = el('select', 'trade-select');
      for (const it of target.bundle.distinctItems()) pick.append(new Option(`${it.name} (${it.weight})`, it.id));
      const go = el('button', 'choice danger', this.#t('calma.cal', { b: target.name }));
      go.title = this.#t(trade.canBlock(target) ? 'calma.engelleyebilir' : 'calma.goremez_engel');
      go.addEventListener('click', () => this.#act(state, () => {
        const r = this.#flow.stealFromPartner(state, target.index, pick.value);
        this.#onToast(r.pending ? this.#t('calma.bekliyor', { b: target.name }) : this.#t('calma.calindi', { esya: r.itemName, b: target.name })
          + (r.curse ? ` ${this.#t('calma.lanetlendi')}` : ''));
      }));
      row.append(el('span', 'small', target.name), pick, go);
      section.append(row);
    }
    section.append(el('p', 'muted small', this.#t('calma.kural')));
    return section;
  }

  #tradeSection(state, trade) {
    const section = el('section', 'bundle-ground');
    section.append(el('p', 'prompt-title', this.#t('takas.baslik')));
    const problem = trade.problem(state);
    if (problem) {
      section.append(el('p', problem === 'kullanildi' || problem === 'bekliyor' ? 'ok small' : 'muted small', this.#t(`takas.neden.${problem}`)));
      section.append(el('p', 'muted small', this.#t('takas.kural')));
      return section;
    }
    const me = state.currentPlayer;
    for (const partner of trade.partners(state)) {
      const form = el('div', 'offer-form');
      const side = (owner, label) => {
        const col = el('div', 'offer-side');
        col.append(el('p', 'small', label));
        const item = el('select', 'trade-select');
        item.append(new Option(this.#t('takas.esya_yok'), ''));
        for (const it of owner.bundle.distinctItems()) item.append(new Option(`${it.name} (${it.weight})`, it.id));
        col.append(item);
        const res = {};
        for (const k of GameConfig.trade.resources) {
          const max = owner.resources.get(k);
          const input = el('input', 'offer-num');
          input.type = 'number'; input.min = '0'; input.max = String(max); input.value = '0';
          input.title = `${k} (en çok ${max})`;
          const row = el('label', 'offer-res small');
          row.append(el('span', null, k), input, el('span', 'muted', `/${max}`));
          col.append(row);
          res[k] = input;
        }
        return { col, read: () => ({ item: item.value || null, res: Object.fromEntries(Object.entries(res).map(([k, i]) => [k, Number(i.value) || 0])) }) };
      };
      const give = side(me, this.#t('takas.sen_verirsin', { a: me.name }));
      const want = side(partner, this.#t('takas.sen_istersin', { b: partner.name }));
      const cols = el('div', 'offer-cols');
      cols.append(give.col, el('span', 'offer-arrow', '⇄'), want.col);
      form.append(cols);
      const send = el('button', 'choice primary-choice', this.#t('takas.gonder', { b: partner.name }));
      send.addEventListener('click', () => this.#act(state, () => {
        this.#flow.proposeTrade(state, partner.index, give.read(), want.read());
        this.#onToast(this.#t('takas.gonderildi', { b: partner.name }));
      }));
      form.append(send);
      section.append(form);
    }
    section.append(el('p', 'muted small', this.#t('takas.kural')));
    return section;
  }

  #memberSection(state, member, canDrop) {
    const inventory = this.#flow.inventory;
    const section = el('section', 'bundle-member');
    section.style.borderColor = member.color;
    const over = member.bundle.overloaded;
    const head = el('div', 'bundle-head');
    head.append(el('strong', null, member.name), el('span', over ? 'error' : 'muted',
      `${this.#t('oyun.bohca')} ${member.bundle.load}/${member.bundle.capacity}`));
    section.append(head);
    section.append(el('p', 'muted small', bundleBreakdown(member, this.#t)));
    section.append(bundleGrid(member, this.#t));
    for (const burden of member.bundle.burdens) {
      const row = el('div', 'item-row burden-row');
      const info = el('div', 'item-info');
      info.append(el('span', 'item-name neg', burden), el('span', 'item-meta', `${this.#t('bohca.yuk')} 1 · ${this.#t('bohca.manevi_not')}`),
        el('span', 'item-desc', this.#t(`yuk.aciklama.${burden}`)));
      row.append(info);
      if (burden === 'Şüphe' && member.index === state.currentPlayerIndex) {
        const verify = el('button', 'choice', this.#t('yuk.dogrula'));
        verify.disabled = member.resources.get('Bilgi') < 1;
        verify.addEventListener('click', () => this.#act(state, () => {
          this.#flow.verifyDoubt(state, member.index);
          this.#onToast(this.#t('yuk.kalkti', { yuk: 'Şüphe' }));
        }));
        const actions = el('div', 'item-actions');
        actions.append(verify);
        row.append(actions);
      }
      section.append(row);
    }
    if (over) section.append(el('p', 'warn small', this.#t('bohca.fazla', { n: member.bundle.load - member.bundle.capacity })));

    const groups = this.#group(member.bundle.items);
    if (!groups.length) section.append(el('p', 'muted small', this.#t('bohca.bos')));
    const isCurrent = member.index === state.currentPlayerIndex;
    for (const { item, count } of groups) {
      const entry = ItemCatalog.get(item.id);
      const row = el('div', 'item-row');
      row.append(this.#itemInfo(item, entry, count));
      const actions = el('div', 'item-actions');

      if (entry?.kullan && isCurrent) {
        const check = item.id === 'emanet'
          ? (Errands.canOpen(member) ? { ok: true } : { ok: false, sebep: 'kurt' }) // emanet: Kurt 6+ ile açılır
          : inventory.canUse(state, item);
        const button = el('button', 'choice primary-choice', entry.kullan.fiil ?? this.#t('bohca.kullan'));
        button.disabled = !check.ok;
        if (!check.ok) button.title = this.#t(`bohca.neden.${check.sebep}`);
        button.addEventListener('click', () => this.#act(state, () => this.#use(state, item, entry)));
        actions.append(button);
      }
      if (over && !Errands.droppable(member, item.id)) {
        actions.append(el('span', 'muted small', this.#t('bohca.emanet_birakilmaz')));
      } else if (canDrop && !Errands.droppable(member, item.id, { voluntary: true })) {
        actions.append(el('span', 'muted small', this.#t('bohca.emanet_birakilmaz')));
      } else if (over) {
        const button = el('button', 'choice danger', this.#t('bohca.birak'));
        button.addEventListener('click', () => this.#act(state, () => {
          const { item: dropped, where } = this.#flow.dropOverload(state, member.index, item.id);
          this.#onToast(this.#t(`bohca.birakildi_${where}`, { ad: dropped.name }));
        }));
        actions.append(button);
      } else if (canDrop) {
        const button = el('button', 'choice', this.#t('bohca.kavsaga_birak'));
        button.addEventListener('click', () => this.#act(state, () => {
          const { item: dropped, removed } = this.#flow.dropAtNode(state, item.id, member.index);
          this.#onToast(this.#t('harita.birakildi', { ad: dropped.name }) + (removed.length ? ` ${this.#t('yuk.kalkti', { yuk: removed.join(', ') })}` : ''));
        }));
        actions.append(button);
      }
      row.append(actions);
      section.append(row);
    }
    return section;
  }

  #itemInfo(item, entry, count) {
    const info = el('div', 'item-info');
    const name = `${item.name}${count > 1 ? ` ×${count}` : ''}`;
    const title = el('span', 'item-name', name);
    const meta = [`${this.#t('bohca.yuk')} ${item.weight}`];
    if (entry) meta.push(this.#t(`bohca.tur.${entry.tur}`));
    if (item.used) meta.push(this.#t('bohca.kullanildi'));
    info.append(title, el('span', 'item-meta', meta.join(' · ')));
    if (entry?.aciklama) info.append(el('span', 'item-desc', entry.aciklama));
    return info;
  }

  // Aynı kimlik + aynı kullanılma durumu bir satırda
  #group(items) {
    const map = new Map();
    for (const item of items) {
      const key = `${item.id}|${item.used ? 1 : 0}`;
      if (!map.has(key)) map.set(key, { item, count: 0 });
      map.get(key).count += 1;
    }
    return [...map.values()];
  }

  #use(state, item, entry) {
    const { changes, effects, opened } = this.#flow.useItem(state, item.id);
    if (opened) { this.#onToast(this.#t('rica.acildi', { esya: opened.item?.name ?? '-' })); return; }
    const parts = changes.map((c) => this.#changeText(c)).filter(Boolean);
    this.#onToast(`${entry.kullan.fiil ?? ''}: ${item.name} — ${parts.join(', ') || this.#t('kart.degisim.etki_yok')}`, effects);
  }

  #act(state, fn) {
    try {
      fn();
    } catch (error) {
      const code = /\((\w+)\)$/.exec(error.message)?.[1];
      const key = code ? `takas.neden.${code}` : null;
      const text = key ? this.#t(key) : null;
      this.#onToast(text && text !== key ? text : error.message);
    }
    this.#onChange();
    this.render(state);
  }

  #changeText(c) {
    const sign = (n) => (n > 0 ? `+${n}` : `${n}`);
    if (c.tur === 'kaynak') return `${sign(c.olan)} ${c.ad}`;
    if (c.tur === 'bekleyen') return null; // harita etkisi ayrıca bildirilir
    return this.#t(`kart.degisim.${c.tur}`, { ad: c.ad, iz: c.iz, delta: sign(c.delta ?? 0), adet: c.adet, turSayisi: c.turSayisi });
  }
}
