// BUDALA — Tüccar kuralları (FAZ 6)
// Tüccar kartı ({x} kutusu, deste 9) ve kasaba tüccarı aynı kuralları kullanır.
//
// (KESIN, 2026-12-05) Tüccarın seviyesi vardır, oyuncu görmez; seviye arttıkça pahalanır ve daha nadir mal satar.
//   Seviye = haritadaki katman: iki harfli yollar ve köyler 3, üç harfli yollar 4, dört harfli yollar ve Büyük Kasaba 5.
// (KESIN) İndirim = Tüccar Dostluğu kademesi (0-3: 0, 4-8: 1, 9-10: 2) + Alageyik tarafındaysan 1.
//   Tüccar Dostluğu her alışverişte +1 (en çok 10), çalınca -3 (VARSAYILAN sayılar).
// (KESIN) Kötü Şöhret 1-2 olan, 5 Tüccar Dostluğu vererek şöhretini bir kademe indirir. Lanetli inmez.
// (VARSAYILAN) Seviye 4'te bedel +1, seviye 5'te +2 (seviye 3 kartın yazdığı fiyat). Borç ve Hırs Manevi Yükü her biri +1.
// (KESIN) Kurt tarafındaysan tüccarın sattığı bir ürünü bedelsiz alabilirsin (çalmak zorunda değilsin). Her çalış:
//   1. kez Kötü Şöhret 1, 2. kez Kötü Şöhret 2: ardından gelen 1 tüccar karşılaşmasında alışveriş yok.
//   3. kez Lanetli Kötü Şöhret: bir daha hiçbir tüccardan bir şey alamazsın.

import { AlignmentPerks } from './AlignmentPerks.js';
import { GameConfig } from '../core/GameConfig.js';
import { ItemCatalog } from '../items/ItemCatalog.js';
import { BurdenEffects, Burden } from './BurdenEffects.js';

const RESOURCES = new Set(['Bilgi', 'İtibar', 'İrade', 'Güç']);
const HORSES = Object.freeze({ 'Alaca Atı': 'alaca', 'Isabel Atı': 'isabel', 'Ahal Teke Atı': 'ahalTeke' });

export const MerchantAccess = Object.freeze({ OPEN: 'acik', BANNED: 'yasak', CURSED: 'lanet' });

export class MerchantTrade {
  #graph;

  constructor(graph) {
    this.#graph = graph;
  }

  // Yolcunun bulunduğu yerin tüccar seviyesi (3-5)
  levelAt(position) {
    let layer;
    // Mibo: mahalleleri ve sokakları en üst seviye (Harita 2.3)
    if (position.nodeId && this.#graph.getNode(position.nodeId)?.kind === 'bigtown') return 5;
    if (!position.nodeId && this.#graph.getRoad(position.roadCode)?.street) return 5;
    if (position.nodeId) layer = this.#graph.getNode(position.nodeId)?.layer;
    else layer = (position.roadCode?.length ?? 2) + 1;
    return Math.max(3, Math.min(5, layer ?? 3));
  }

  // Tüccarla karşılaşınca çağrılır: girebilir mi? Yasak bu karşılaşmada harcanır.
  encounter(player) {
    if (player.notoriety >= GameConfig.merchant.curseAt || player.banditCurse) return MerchantAccess.CURSED; // Yol Haydudu da
    if (player.merchantBan > 0) {
      player.merchantBan -= 1;
      return MerchantAccess.BANNED;
    }
    return MerchantAccess.OPEN;
  }

  hasDiscount(player) {
    return this.discountFor(player) > 0;
  }

  // Tüccar Dostluğu kademesi + Alageyik
  discountFor(player) {
    const tier = GameConfig.merchant.friendshipTiers.find((t) => player.tradeFriendship >= t.min)?.discount ?? 0;
    return tier + AlignmentPerks.discount(player); // Alageyik 7+
  }

  addFriendship(player, amount) {
    const before = player.tradeFriendship;
    player.tradeFriendship = Math.max(0, Math.min(GameConfig.merchant.friendshipMax, before + amount));
    return player.tradeFriendship - before;
  }

  // Kötü Şöhreti 5 Tüccar Dostluğu ile bir kademe indir (Lanetli inmez)
  canRedeem(player) {
    return player.notoriety > 0 && player.notoriety < GameConfig.merchant.curseAt
      && player.tradeFriendship >= GameConfig.merchant.redeemCost;
  }

  redeem(player) {
    if (!this.canRedeem(player)) throw new Error('Şöhret temizlenemez.');
    player.tradeFriendship -= GameConfig.merchant.redeemCost;
    player.notoriety -= 1;
    if (player.notoriety === 0) player.merchantBan = 0;
    return player.notoriety;
  }

  // Borç Manevi Yükü: tüccara 2 kaynak kefaret (en çok olan kaynaklardan sırayla)
  canPayDebt(player) {
    if (!BurdenEffects.has(player, Burden.DEBT)) return false;
    const total = ['Bilgi', 'İtibar', 'İrade', 'Güç'].reduce((s, r) => s + player.resources.get(r), 0);
    return total >= GameConfig.merchant.debtCost;
  }

  payDebt(player) {
    if (!this.canPayDebt(player)) throw new Error('Borç ödenemez.');
    const paid = [];
    for (let i = 0; i < GameConfig.merchant.debtCost; i++) {
      const richest = ['Bilgi', 'İtibar', 'İrade', 'Güç'].reduce((a, b) => (player.resources.get(b) > player.resources.get(a) ? b : a));
      player.resources.add(richest, -1);
      paid.push(richest);
    }
    player.bundle.removeBurden(Burden.DEBT);
    return paid;
  }

  canSteal(player) {
    return AlignmentPerks.canSteal(player) && player.notoriety < GameConfig.merchant.curseAt && !player.banditCurse; // Kurt 6+
  }

  // Çaldıktan sonra: şöhret artar, sonraki karşılaşma yasak (ya da lanet)
  recordTheft(player) {
    player.notoriety += 1;
    this.addFriendship(player, -GameConfig.merchant.friendshipTheftLoss);
    if (player.notoriety < GameConfig.merchant.curseAt) player.merchantBan = GameConfig.merchant.banEncountersAfterSteal;
    return player.notoriety;
  }

  // Kartın/tezgâhın bedel listesine seviye farkını ve Alageyik indirimini uygular.
  // verir: [{ kaynak, miktar } | { esya, adet } | { metin }]. Dönen: { verir, surcharge, discount }
  adjustCost(player, verir, level) {
    const lines = verir.map((v) => ({ ...v }));
    const resourceLines = lines.filter((l) => RESOURCES.has(l.kaynak) && typeof l.miktar === 'number');
    const surcharge = Math.max(0, level - GameConfig.merchant.baseLevel) * GameConfig.merchant.surchargePerLevel
      + BurdenEffects.merchantExtra(player);
    const discount = this.discountFor(player);
    if (!resourceLines.length) return { verir: lines, surcharge: 0, discount: 0 };
    // Ek bedel en büyük kaleme; indirim en büyükten başlayarak dağılır (her kalem en az 1)
    const biggest = resourceLines.reduce((a, b) => (b.miktar > a.miktar ? b : a));
    biggest.miktar += surcharge;
    let left = discount;
    let applied = 0;
    while (left > 0) {
      const target = resourceLines.filter((l) => l.miktar > GameConfig.merchant.minCost).sort((a, b) => b.miktar - a.miktar)[0];
      if (!target) break;
      target.miktar -= 1;
      left -= 1;
      applied += 1;
    }
    return { verir: lines, surcharge, discount: applied };
  }

  // Bedeli ödeyebilir mi? Eksik olanların listesi (boşsa ödeyebilir)
  missing(player, verir) {
    const out = [];
    for (const line of verir) {
      if (RESOURCES.has(line.kaynak)) {
        const have = player.resources.get(line.kaynak);
        if (have < line.miktar) out.push({ ad: line.kaynak, gerekli: line.miktar, mevcut: have });
      } else if (line.kaynak === 'Eşya') {
        const have = player.bundle.items.length;
        if (have < line.miktar) out.push({ ad: 'Eşya', gerekli: line.miktar, mevcut: have });
      } else if (line.esya) {
        const id = ItemCatalog.create(line.esya).id;
        const need = line.adet ?? 1;
        const have = player.bundle.items.filter((i) => i.id === id).length;
        if (have < need) out.push({ ad: line.esya, gerekli: need, mevcut: have });
      } else if (line.metin) {
        const izMatch = /(\d+)\s*Kart İzi/.exec(line.metin);
        if (izMatch && player.journal.length < Number(izMatch[1])) {
          out.push({ ad: 'Kart İzi', gerekli: Number(izMatch[1]), mevcut: player.journal.length });
        }
        if (/bölge bilgisi/.test(line.metin) && player.fog.roads.length < 1) out.push({ ad: 'Açılmış yol', gerekli: 1, mevcut: 0 });
      }
    }
    return out;
  }

  // Bedel satırları -> kart etkileri (ödeme)
  payEffects(verir) {
    const effects = [];
    for (const line of verir) {
      if (RESOURCES.has(line.kaynak)) effects.push({ kaynak: line.kaynak, delta: -line.miktar });
      else if (line.kaynak === 'Eşya') effects.push({ kaynak: 'Eşya', delta: -line.miktar });
      else if (line.esya) effects.push({ islem: 'esya_sil', id: ItemCatalog.create(line.esya).id, adet: line.adet ?? 1 });
      // "Kart İzi göster", "bölge bilgisi": göstermek bedeldir, bir şey eksilmez
    }
    return effects;
  }

  // Alınan satırları -> kart etkileri (kazanç)
  gainEffects(alir) {
    const effects = [];
    for (const line of alir) {
      if (line.kaynak === 'Eşya') effects.push({ kaynak: 'Eşya', delta: line.miktar ?? 1 });
      else if (line.kaynak) effects.push({ kaynak: line.kaynak, delta: line.miktar ?? 1 });
      else if (line.esya) effects.push({ islem: 'esya_ekle', id: ItemCatalog.create(line.esya).id, adet: line.adet ?? 1 });
      else if (line.metin) effects.push(...MerchantTrade.#textGain(line.metin));
    }
    return effects;
  }

  static #textGain(text) {
    if (HORSES[text]) return [{ islem: 'at_al', at: HORSES[text] }];
    const region = /(\d+)\s*bölge açılır/.exec(text);
    if (region) return [{ islem: 'bolge_goster', adet: Number(region[1]) }];
    if (/Alageyik veya .*Kurt/.test(text)) {
      return [{ islem: 'secim', secenekler: [{ kaynak: 'Alageyik', delta: 1 }, { kaynak: 'Kurt', delta: 1 }] }];
    }
    if (text.includes('/')) {
      // "Sağlam Halat / Şifa İksiri": yolcu birini seçer
      const names = text.split('/').map((s) => s.replace(/^Sağlam\s+/, '').trim());
      return [{ islem: 'secim', secenekler: names.map((n) => ({ islem: 'esya_ekle', id: ItemCatalog.create(n).id, adet: 1, etiket: n })) }];
    }
    const item = ItemCatalog.get(text);
    return item ? [{ islem: 'esya_ekle', id: item.id, adet: 1 }] : [];
  }

  // Ekranda gösterilecek kısa metin: "4 Bilgi → 2 İrade"
  static describe(verir, alir) {
    const side = (lines) => lines.map((l) => {
      if (l.kaynak) return `${l.miktar ?? 1} ${l.kaynak}`;
      if (l.esya) return `${(l.adet ?? 1) > 1 ? `${l.adet} ` : ''}${l.esya}`;
      return l.metin;
    }).join(' + ');
    return `${side(verir)} → ${side(alir)}`;
  }
}
