// BUDALA — Kasaba tüccarı (FAZ 6)
// Haritada tüccarı olan köy/kasabada (map.json "merchant") yürüyüşünü bitiren yolcu tezgâha bakabilir.
// Tezgâh seviyeye göre dolar: nadirlik 1 her yerde, 2 seviye 4+, 3 yalnız seviye 5 (Büyük Kasaba). Fiyatlar seviyeyle artar.
// At Taciri at da satar, Haritacı her zaman harita ve pusula bulundurur.
// (VARSAYILAN) Her yolcu bir uğrayışta 1 alışveriş yapar (al, sat ya da çal). Çift modda ikisi de ayrı ayrı.
// Tezgâh her tur yeniden dizilir (kasaba ve tur numarasından üretilir, sayfa yenilense de aynı kalır).

import { GameConfig } from '../core/GameConfig.js';
import { ItemCatalog } from '../items/ItemCatalog.js';
import { MerchantAccess } from './MerchantTrade.js';

const RARITY_BY_LEVEL = Object.freeze({ 3: 1, 4: 2, 5: 3 });
const MERCHANT_FAVORITES = Object.freeze({ 'Haritacı': ['harita', 'pusula', 'durbun'] });

function seeded(text) {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.codePointAt(0), 16777619) >>> 0;
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 3266489909) >>> 0;
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

export class TownShop {
  #graph;
  #merchant;
  #horses;

  // horses: items.json "atlar"
  constructor(graph, merchant, horses = []) {
    this.#graph = graph;
    this.#merchant = merchant;
    this.#horses = horses;
  }

  // Yolcu tüccarlı bir yerde mi? (düğüm kimliği ya da null)
  merchantNodeOf(player) {
    const id = this.#graph.canonicalId(player.position.nodeId);
    return id && this.#graph.getNode(id)?.merchant ? id : null;
  }

  // Yürüyüş bitince tüccarlı kasabadaysa: her yolcu için giriş durumu (yasak burada harcanır)
  arrive(state, party) {
    const nodeId = this.merchantNodeOf(party[0]);
    if (!nodeId || !state.move?.trail.length) return null;
    const visit = { nodeId, level: this.#merchant.levelAt({ nodeId }), round: state.round, access: {}, used: [] };
    for (const p of party) visit.access[p.index] = this.#merchant.encounter(p);
    state.move.shop = visit;
    return visit;
  }

  // Bu yolcu şimdi tezgâhı kullanabilir mi? (sebep ya da null)
  problem(state, player) {
    const visit = state.move?.shop;
    if (!visit || !state.move.settled) return 'yok';
    if (state.activeCard) return 'kart_acik';
    const access = visit.access[player.index];
    if (access === undefined) return 'yok';
    if (access !== MerchantAccess.OPEN) return access;
    if (visit.used.includes(player.index)) return 'kullanildi';
    return null;
  }

  available(state) {
    return Boolean(state.move?.shop && state.move.settled);
  }

  // Tezgâhtaki mallar: [{ key, tur: 'esya'|'at', id, ad, fiyat: [...], nadirlik }]
  stock(state) {
    const visit = state.move?.shop;
    if (!visit) return [];
    const node = this.#graph.getNode(visit.nodeId);
    const maxRarity = RARITY_BY_LEVEL[visit.level] ?? 1;
    const pool = ItemCatalog.all().filter((i) => i.fiyat && i.nadirlik <= maxRarity);
    const rng = seeded(`${visit.nodeId}|${visit.round}`);
    const favorites = (MERCHANT_FAVORITES[node.merchant] ?? []).filter((id) => pool.some((i) => i.id === id && i.nadirlik <= maxRarity));
    const picked = [...favorites];
    const rest = pool.filter((i) => !picked.includes(i.id));
    // Nadir mallar seviye arttıkça tezgâha daha sık çıksın
    const weight = (i) => (i.nadirlik === maxRarity && maxRarity > 1 ? 3 : 2);
    while (picked.length < GameConfig.merchant.shopSize && rest.length) {
      const total = rest.reduce((s, i) => s + weight(i), 0);
      let roll = rng() * total;
      const index = rest.findIndex((i) => (roll -= weight(i)) < 0);
      picked.push(rest.splice(Math.max(0, index), 1)[0].id);
    }
    const offers = picked.map((id) => {
      const item = ItemCatalog.get(id);
      return { key: `esya:${id}`, tur: 'esya', id, ad: item.ad, fiyat: [{ ...item.fiyat }], nadirlik: item.nadirlik };
    });
    if (node.merchant === 'At Taciri') {
      for (const h of this.#horses) offers.push({ key: `at:${h.id}`, tur: 'at', id: h.id, ad: h.ad, fiyat: h.fiyat.map((f) => ({ ...f })) });
    }
    return offers;
  }

  // Bu yolcu için fiyat (seviye + indirim)
  priceFor(state, player, offer) {
    return this.#merchant.adjustCost(player, offer.fiyat, state.move.shop.level);
  }

  // Satış teklifi: bohçadaki eşya -> alınacak kaynak (yoksa null)
  sellPrice(item) {
    const entry = ItemCatalog.get(item.id);
    return entry?.satis ? { ...entry.satis } : null;
  }

  buy(state, player, offerKey, { steal = false } = {}) {
    const problem = this.problem(state, player);
    if (problem) throw new Error(`Tezgâh kullanılamaz (${problem}).`);
    const offer = this.stock(state).find((o) => o.key === offerKey);
    if (!offer) throw new Error('Tezgâhta böyle bir mal yok.');
    if (offer.tur === 'esya' && !player.bundle.canAdd(ItemCatalog.get(offer.id).yuk)) throw new Error('Bohçada yer yok.');
    if (offer.tur === 'at' && player.horse) throw new Error('Zaten bir atın var.'); // (kullanıcı, 2026-12-06)

    let paid = [];
    if (steal) {
      if (!this.#merchant.canSteal(player)) throw new Error('Çalamazsın.');
      this.#merchant.recordTheft(player);
    } else {
      const { verir } = this.priceFor(state, player, offer);
      const missing = this.#merchant.missing(player, verir);
      if (missing.length) throw new Error('Bedel yetmiyor.');
      for (const line of verir) player.resources.add(line.kaynak, -line.miktar);
      paid = verir;
    }
    if (offer.tur === 'esya') player.bundle.addItem(ItemCatalog.create(offer.id));
    else player.setHorse(offer.id);
    if (!steal) this.#merchant.addFriendship(player, GameConfig.merchant.friendshipPerTrade);
    state.move.shop.used.push(player.index);
    state.addLog(steal ? 'tuccardan_caldi' : 'tuccardan_aldi', { mal: offer.ad, yolcu: player.index });
    return { offer, paid, stolen: steal, notoriety: player.notoriety };
  }

  // Kötü Şöhreti temizle / Borcu öde: bu uğrayıştaki işlem sayılır
  redeem(state, player) {
    const problem = this.problem(state, player);
    if (problem) throw new Error(`Tezgâh kullanılamaz (${problem}).`);
    const sohret = this.#merchant.redeem(player);
    state.move.shop.used.push(player.index);
    return sohret;
  }

  payDebt(state, player) {
    const problem = this.problem(state, player);
    if (problem) throw new Error(`Tezgâh kullanılamaz (${problem}).`);
    const paid = this.#merchant.payDebt(player);
    state.move.shop.used.push(player.index);
    return paid;
  }

  get merchant() {
    return this.#merchant;
  }

  sell(state, player, itemId) {
    const problem = this.problem(state, player);
    if (problem) throw new Error(`Tezgâh kullanılamaz (${problem}).`);
    const item = player.bundle.items.find((i) => i.id === itemId);
    const price = item && this.sellPrice(item);
    if (!price) throw new Error('Tüccar bunu almıyor.');
    player.bundle.removeItem(itemId);
    const got = player.resources.add(price.kaynak, price.miktar);
    this.#merchant.addFriendship(player, GameConfig.merchant.friendshipPerTrade);
    state.move.shop.used.push(player.index);
    state.addLog('tuccara_satti', { esya: item.name, yolcu: player.index });
    return { item, kaynak: price.kaynak, miktar: got };
  }
}
