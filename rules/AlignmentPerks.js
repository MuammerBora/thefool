// BUDALA — Yönelim barının eşikleri (FAZ 7, 2. bölüm)
// (KESIN, 2026-12-05) Bar 1-2 birimdeyken baskınlık yok: yönelim kutusunda kart çıkmaz. Baskınlık 3. birimden başlar.
// (KESIN, 2026-12-05) 6+: Kurt tüccardan çalabilir, Alageyik tüccarda indirim alır; kartlarda yönelime özel seçenek (Y).
// (KESIN, 2026-12-05) 12+: her dinlenmede Kurt +1 Güç, Alageyik +1 İrade.
// (KESIN, Claude önerdi, kullanıcı onayladı) 9'a ilk varışta bir kerelik eşya: Kurt → Kurt Dişi Kolye, Alageyik → Eski Yolcu Yadigârı.
// (KESIN, Claude önerdi, kullanıcı onayladı) 16+: Kurt "Korkulan": yerleşime girerken İtibar yerine Güç de sayılır.
//                         Alageyik "Arınmış": her dinlenmede bir Manevi Yük kalkar (İhanet ve Verilen Söz hariç).
// Bar geri çekilirse o eşiğin özelliği kapanır; eşya hediyesi bir kez verilir.

import { GameConfig } from '../core/GameConfig.js';
import { ItemCatalog } from '../items/ItemCatalog.js';

export const Perk = Object.freeze({
  DOMINANT: 'baskin', STEAL: 'calma', DISCOUNT: 'indirim', GIFT: 'hediye', REST: 'dinlenme', MASTERY: 'ustalik'
});

const UNREMOVABLE = new Set(['İhanet', 'Verilen Söz']);

export class AlignmentPerks {
  static #cfg() { return GameConfig.alignment.perks; }

  // Hangi taraf ve o tarafta kaç birim
  static side(player) {
    const v = player.alignment.value;
    if (v > 0) return { name: 'Alageyik', level: v };
    if (v < 0) return { name: 'Kurt', level: -v };
    return { name: null, level: 0 };
  }

  static level(player, name) {
    const s = AlignmentPerks.side(player);
    return s.name === name ? s.level : 0;
  }

  // Açık olan özellikler: ['Kurt:calma', ...] (görünür geri bildirim için)
  static active(player) {
    const c = AlignmentPerks.#cfg();
    const { name, level } = AlignmentPerks.side(player);
    if (!name || level < GameConfig.alignment.dominantAt) return [];
    const list = [Perk.DOMINANT];
    if (level >= (name === 'Kurt' ? c.stealAt : c.discountAt)) list.push(name === 'Kurt' ? Perk.STEAL : Perk.DISCOUNT);
    if (level >= c.restBonusAt) list.push(Perk.REST);
    if (level >= c.masteryAt) list.push(Perk.MASTERY);
    return list.map((p) => `${name}:${p}`);
  }

  // Bulunulan taraftaki bir sonraki eşik: { at, key: 'Kurt:calma' | 'hediye', text }
  static nextStep(player) {
    const c = AlignmentPerks.#cfg();
    const { name, level } = AlignmentPerks.side(player);
    if (!name) return null;
    const steps = [
      { at: GameConfig.alignment.dominantAt, key: `${name}:${Perk.DOMINANT}` },
      { at: name === 'Kurt' ? c.stealAt : c.discountAt, key: `${name}:${name === 'Kurt' ? Perk.STEAL : Perk.DISCOUNT}` },
      { at: c.giftAt, key: 'hediye', text: ItemCatalog.get(c.giftItem[name])?.ad ?? '' },
      { at: c.restBonusAt, key: `${name}:${Perk.REST}` },
      { at: c.masteryAt, key: `${name}:${Perk.MASTERY}` }
    ];
    return steps.find((s) => level < s.at) ?? null;
  }

  static canSteal(player) {
    return AlignmentPerks.level(player, 'Kurt') >= AlignmentPerks.#cfg().stealAt;
  }

  static discount(player) {
    return AlignmentPerks.level(player, 'Alageyik') >= AlignmentPerks.#cfg().discountAt ? GameConfig.merchant.stagBonus : 0;
  }

  // Yerleşime girişte sayılan değer (Kurt 17+: İtibar ya da Güç, büyüğü)
  static entryStanding(player) {
    const rep = player.resources.get('İtibar');
    if (AlignmentPerks.level(player, 'Kurt') >= AlignmentPerks.#cfg().masteryAt) return Math.max(rep, player.resources.get('Güç'));
    return rep;
  }

  // Dinlenince: kaynak bonusu ve (Alageyik 17+) bir Manevi Yük silme. Dönen: { bonus: {kaynak, olan}|null, cleansed: ad|null }
  static onRest(player) {
    const c = AlignmentPerks.#cfg();
    const { name, level } = AlignmentPerks.side(player);
    let bonus = null;
    let cleansed = null;
    if (name && level >= c.restBonusAt) {
      const kaynak = c.restResource[name];
      bonus = { kaynak, olan: player.resources.add(kaynak, 1) };
    }
    if (name === 'Alageyik' && level >= c.masteryAt) {
      const burden = player.bundle.burdens.find((b) => !UNREMOVABLE.has(b));
      if (burden && player.bundle.removeBurden(burden)) cleansed = burden;
    }
    return { bonus, cleansed };
  }

  // 10'a ilk varışta eşya (bohçada yer yoksa yer açılınca verilir). Dönen: verilen eşya | null
  static checkGift(player) {
    const c = AlignmentPerks.#cfg();
    const { name, level } = AlignmentPerks.side(player);
    if (!name || level < c.giftAt) return null;
    player.alignmentGifts ??= {};
    if (player.alignmentGifts[name]) return null;
    const item = ItemCatalog.create(c.giftItem[name]);
    if (!player.bundle.canAdd(item.weight) || !player.bundle.addItem(item)) return null;
    player.alignmentGifts[name] = true;
    return item;
  }
}
