// BUDALA — Kart etkilerini yolcuya uygular
// Kart verisindeki "etkiler" listesini PlayerState'e işler ve ekranda gösterilecek değişiklik kayıtlarını döndürür.
// Oyuncunun seçmesi gereken durumlar (ör. "+1 Alageyik veya +1 Kurt") "choices" olarak döner; cevap applyChoice ile işlenir.
// Haritayla ilgili etkiler (adım, bölge gösterme, ışınlanma...) FAZ 4'e kadar yolcunun "bekleyen" listesinde durur.
// Yeni bir etki türü = #handlers'a bir satır (OCP).

import { Character } from './Character.js';
import { ConditionEvaluator } from '../cards/core/ConditionEvaluator.js';
import { ItemCatalog } from '../items/ItemCatalog.js';
import { BurdenEffects } from './BurdenEffects.js';
import { GameConfig } from '../core/GameConfig.js';

// Katalog kurulmamışsa (eski testler) "+1 Eşya" bu genel eşyayı ekler. Katalog varsa rastgele bulunan eşya (kararlar 17).
export const GENERIC_ITEM = Object.freeze({ id: 'erzak', name: 'Erzak', weight: 1 });
export const SPECIAL_ITEM = Object.freeze({ id: 'ozel_esya', name: 'Özel Eşya', weight: 1 });

// Haritaya bağlı etkiler: FAZ 4'te MovementEngine uygular
const MAP_OPERATIONS = new Set([
  'adim', 'bolge_goster', 'komsu_yola_gecis', 'rastgele_kavsaka_isinlan',
  'gizli_gecit_ac', 'dag_limiti_bonus', 'sonraki_kopru_limit_yok'
]);

export class CardEffectApplier {
  #nextChoiceId = 1;
  #rng;
  #context = null; // uygulanan kartın { deckId, cardId }'si; kart dışı (eşya, dinlenme) etkilerde null

  constructor({ rng = Math.random } = {}) {
    this.#rng = rng;
  }

  // Adsız "+1 Eşya": katalogdan rastgele (bulunma ağırlıklarıyla)
  #foundItem() {
    return ItemCatalog.all().length ? ItemCatalog.randomFind(this.#rng) : GENERIC_ITEM;
  }

  // result: kart sonucu ({ metin, etkiler, kosul, kosullu }), player: PlayerState
  // context: { deckId, cardId } kart etkisiyse (Manevi Yük düzeltmeleri yalnız kartlara uygulanır)
  // Dönen: { changes: [...], choices: [...] }
  applyResult(result, player, context = null) {
    this.#context = context;
    try {
      return this.#applyResult(result, player);
    } finally {
      this.#context = null;
    }
  }

  #applyResult(result, player) {
    const out = { changes: [], choices: [] };

    // Sonucun kendi koşulu (ör. "Geçmişte bir Kart İzin varsa")
    if (result.kosul && !ConditionEvaluator.matches(result.kosul, player.cardView())) {
      out.changes.push({ tur: 'kosul_tutmadi' });
      return out;
    }

    const effects = this.#withConditionalAlternatives(result, player);
    const itemName = CardEffectApplier.#itemNameFromText(result.metin);
    for (const effect of effects) this.#applyEffect(effect, player, out, itemName);
    return out;
  }

  // Oyuncu bir seçim yaptı: choice = applyResult'ın döndürdüğü seçim, optionIndex = seçilen sıra
  applyChoice(choice, optionIndex, player) {
    this.#context = choice.baglam ?? null;
    try {
      return this.#applyChoice(choice, optionIndex, player);
    } finally {
      this.#context = null;
    }
  }

  #applyChoice(choice, optionIndex, player) {
    const out = { changes: [], choices: [] };
    const option = choice.secenekler[optionIndex];
    if (!option) throw new Error('Geçersiz seçim.');

    switch (choice.tur) {
      case 'etki_sec':
        this.#applyEffect(option.etki, player, out, null);
        break;
      case 'manevi_yuk_ekle':
        player.bundle.addBurden(option.deger);
        out.changes.push({ tur: 'manevi_yuk', ad: option.deger });
        break;
      case 'manevi_yuk_sil':
        player.bundle.removeBurden(option.deger);
        out.changes.push({ tur: 'manevi_yuk_silindi', ad: option.deger });
        break;
      case 'esya_ver':
        this.#loseItem(player, option.deger, out);
        break;
      default:
        throw new Error(`Bilinmeyen seçim türü: ${choice.tur}`);
    }
    return out;
  }

  // "kosullu" alanı: ör. at yoksa farklı etki, kayıp eşya yoksa farklı etki
  #withConditionalAlternatives(result, player) {
    let effects = [...(result.etkiler ?? [])];
    for (const alt of result.kosullu ?? []) {
      const applies =
        (alt.kosul === 'at_yok' && !player.horse) ||
        (alt.kosul === 'yok' && player.lostItems.length === 0);
      if (!applies) continue;
      // Alternatif, koşula bağlı işlemin yerine geçer
      const replaced = alt.kosul === 'at_yok' ? 'aktif_at_kaybi' : 'kayip_esya_geri';
      effects = effects.filter((e) => e.islem !== replaced).concat(alt.etkiler ?? []);
    }
    return effects;
  }

  // "+1 Eşya: Şifa İksiri" gibi metinden eşyanın adını çıkarır
  static #itemNameFromText(text) {
    const match = /Eşya:\s*([^,(]+)/.exec(text ?? '');
    return match ? match[1].trim() : null;
  }

  #choice(tur, secenekler, extra = {}) {
    return { id: this.#nextChoiceId++, tur, secenekler, baglam: this.#context, ...extra };
  }

  #applyEffect(effect, player, out, itemName) {
    if (effect.kaynak) return this.#applyResource(effect, player, out, itemName);
    const handler = this.#handlers[effect.islem];
    if (handler) return handler(effect, player, out);
    if (MAP_OPERATIONS.has(effect.islem)) {
      // deste: Gizem Manevi Yükü bölge açmayı Bilinmeyenler dışındaki kartlarda ücretli yapar
      player.pendingMapEffects.push({ ...effect, deste: this.#context?.deckId ?? null });
      out.changes.push({ tur: 'bekleyen', islem: effect.islem, ...effect });
      return undefined;
    }
    out.changes.push({ tur: 'bilinmeyen', islem: effect.islem });
    return undefined;
  }

  #applyResource(effect, player, out, itemName) {
    const { kaynak } = effect;
    // Manevi Yükler kart kazanç/kayıplarını değiştirir (Pişmanlık, Şüphe, Suçluluk, Hırs, İhanet, Sorumluluk)
    const adjusted = BurdenEffects.adjustCardResource(player, kaynak, effect.delta, this.#context);
    const delta = adjusted.delta;
    if (adjusted.notes.length) out.changes.push({ tur: 'yuk_etkisi', ad: kaynak, yukler: adjusted.notes.join(', '), istenen: effect.delta, olan: delta });
    switch (kaynak) {
      case 'Alageyik':
      case 'Kurt': {
        // (KESIN) O tarafta 15+ iken kendi yönelim destesi (6 Alageyik, 7 Kurt) barı artık itmez; diğer kartlar ve seçimler iter
        const ownDeck = (kaynak === 'Alageyik' && this.#context?.deckId === 6) || (kaynak === 'Kurt' && this.#context?.deckId === 7);
        if (ownDeck && delta > 0 && player.alignment.get(kaynak) >= GameConfig.alignment.perks.deckPushCap) {
          out.changes.push({ tur: 'yonelim_tavan', ad: kaynak, istenen: delta, olan: 0 });
          return;
        }
        const actual = player.alignment.add(kaynak, delta);
        out.changes.push({ tur: 'kaynak', ad: kaynak, istenen: delta, olan: actual });
        return;
      }
      case 'Eşya':
        if (delta > 0) {
          if (itemName) this.#gainItems(player, delta, ItemCatalog.create(itemName), out);
          else for (let i = 0; i < delta; i++) this.#gainItems(player, 1, this.#foundItem(), out);
        }
        else this.#requestItemLoss(player, -delta, out);
        return;
      case 'Özel Eşya':
        this.#gainItems(player, delta, ItemCatalog.get('ozel_esya') ? ItemCatalog.create('ozel_esya') : SPECIAL_ITEM, out);
        return;
      case 'Hareket Puanı':
        player.movementPenalty -= delta; // -1 Hareket Puanı => sonraki zardan 1 düşülür
        out.changes.push({ tur: 'hareket_puani', delta });
        return;
      case 'Yük kapasitesi':
        player.bundle.changeExtraCapacity(delta);
        out.changes.push({ tur: 'kapasite', delta });
        return;
      default: {
        // Kart İtibar kaybı en çok GameConfig.cardItibarLossMax (VARSAYILAN). Mekân olayları ('mekan') hariç.
        const cap = GameConfig.cardItibarLossMax;
        if (kaynak === 'İtibar' && cap && delta < -cap && typeof this.#context?.deckId === 'number') {
          const actual = player.resources.add(kaynak, -cap);
          out.changes.push({ tur: 'kaynak', ad: kaynak, istenen: delta, olan: actual, hafifledi: true });
          return;
        }
        // Ustalık: 12 ve üstünde kazançlar yarım sayılır (tüccar takası hariç)
        if (delta > 0 && this.#context?.deckId !== 9 && !this.#context?.tuccar) {
          const g = Character.gain(player, kaynak, delta);
          out.changes.push({ tur: 'kaynak', ad: kaynak, istenen: delta, olan: g.olan, ustalik: g.yarim || g.olan < delta });
          return;
        }
        const actual = player.resources.add(kaynak, delta);
        out.changes.push({ tur: 'kaynak', ad: kaynak, istenen: delta, olan: actual });
      }
    }
  }

  #gainItems(player, count, item, out) {
    let added = 0;
    for (let i = 0; i < count; i++) if (player.bundle.addItem(item)) added++;
    out.changes.push({ tur: 'esya_eklendi', ad: item.name, adet: added, sigmadi: count - added });
  }

  // Eşya kaybı: tek tür eşya varsa doğrudan gider; birden çok türse oyuncu seçer; bohça boşsa kayıp olmaz
  #requestItemLoss(player, count, out) {
    for (let i = 0; i < count; i++) {
      const kinds = player.bundle.distinctItems();
      if (kinds.length === 0) {
        out.changes.push({ tur: 'esya_yok' });
      } else if (kinds.length === 1) {
        this.#loseItem(player, kinds[0].id, out);
      } else {
        out.choices.push(this.#choice('esya_ver', kinds.map((k) => ({ etiket: k.name, deger: k.id }))));
      }
    }
  }

  #loseItem(player, itemId, out) {
    const removed = player.bundle.removeItem(itemId);
    if (removed) {
      player.lostItems.push(removed);
      out.changes.push({ tur: 'esya_gitti', ad: removed.name });
    }
  }

  // İşlem adı -> uygulayıcı
  #handlers = {
    etki_yok: (_e, _p, out) => out.changes.push({ tur: 'etki_yok' }),

    // Ticaret (FAZ 6): katalogdaki eşyayı ekle / bohçadan çıkar, at satın al
    esya_ekle: (e, player, out) => {
      this.#gainItems(player, e.adet ?? 1, ItemCatalog.create(e.id), out);
    },
    // Tüccar Dostluğu (ör. Şile gezisinin ödülü: "ticaret gücü")
    tuccar_dostlugu: (e, player, out) => {
      const before = player.tradeFriendship ?? 0;
      player.tradeFriendship = Math.max(0, Math.min(GameConfig.merchant.friendshipMax, before + e.delta));
      out.changes.push({ tur: 'kaynak', ad: 'Tüccar Dostluğu', istenen: e.delta, olan: player.tradeFriendship - before });
    },
    // Kalıcı Hız (ör. Rıfat Bey'e yardım): hareket zarına +1 (en çok 8 kuralı geçerli)
    hiz: (e, player, out) => {
      player.story ??= {};
      player.story.hiz = (player.story.hiz ?? 0) + e.delta;
      out.changes.push({ tur: 'kaynak', ad: 'Hız', istenen: e.delta, olan: e.delta });
    },
    esya_sil: (e, player, out) => {
      for (let i = 0; i < (e.adet ?? 1); i++) {
        const removed = player.bundle.removeItem(e.id);
        if (removed) out.changes.push({ tur: 'esya_gitti', ad: removed.name });
      }
    },
    enerji: (e, player, out) => {
      const before = player.energy;
      player.energy = Math.max(0, Math.min(GameConfig.character.energy.max, before + e.delta));
      out.changes.push({ tur: 'enerji', delta: player.energy - before });
    },

    at_al: (e, player, out) => {
      player.setHorse(e.at);
      out.changes.push({ tur: 'at_alindi', at: e.at });
    },

    // Sandık gibi eşyaların içinden çıkan: rastgele N eşya (sandığın kendisi çıkmaz)
    esya_bul: (e, player, out) => {
      for (let i = 0; i < (e.adet ?? 1); i++) {
        const item = ItemCatalog.all().length ? ItemCatalog.randomFind(this.#rng, { exclude: ['kucuk_sandik'] }) : GENERIC_ITEM;
        this.#gainItems(player, 1, item, out);
      }
    },

    defter: (e, player, out) => {
      const iz = e.kayit.replace(/ İzi$/, '');
      if (!player.journal.includes(iz)) player.journal.push(iz);
      out.changes.push({ tur: 'defter', iz });
    },

    manevi_yuk: (e, player, out) => {
      player.bundle.addBurden(e.etiket);
      out.changes.push({ tur: 'manevi_yuk', ad: e.etiket });
    },

    manevi_yuk_secim: (e, _player, out) => {
      out.choices.push(this.#choice('manevi_yuk_ekle', e.secenekler.map((ad) => ({ etiket: ad, deger: ad }))));
    },

    manevi_yuk_sil: (e, player, out) => {
      if (e.tumu) {
        player.bundle.clearBurdens().forEach((ad) => out.changes.push({ tur: 'manevi_yuk_silindi', ad }));
        return;
      }
      const candidates = Array.isArray(e.liste)
        ? player.bundle.burdens.filter((b) => e.liste.includes(b))
        : player.bundle.burdens;
      if (candidates.length === 0) {
        out.changes.push({ tur: 'manevi_yuk_yok' });
      } else if (candidates.length === 1 || !e.secimli) {
        player.bundle.removeBurden(candidates[0]);
        out.changes.push({ tur: 'manevi_yuk_silindi', ad: candidates[0] });
      } else {
        out.choices.push(this.#choice('manevi_yuk_sil', candidates.map((ad) => ({ etiket: ad, deger: ad }))));
      }
    },

    secim: (e, _player, out) => {
      out.choices.push(this.#choice('etki_sec', e.secenekler.map((etki) => ({ etiket: CardEffectApplier.describeEffect(etki), etki }))));
    },

    hareket_zari_bonus: (e, player, out) => {
      player.rollModifiers.push({ delta: e.delta, turnsLeft: e.tur ?? 1 });
      out.changes.push({ tur: 'zar_bonus', delta: e.delta, turSayisi: e.tur ?? 1 });
    },

    sonraki_kader_zarini_sec: (e, player, out) => {
      player.chooseFateCount += e.adet ?? 1;
      out.changes.push({ tur: 'kader_sec', adet: e.adet ?? 1 });
    },

    sonraki_talihsizlik_yok_say: (_e, player, out) => {
      player.flags.skipNextMisfortune = true;
      out.changes.push({ tur: 'talihsizlik_kalkani' });
    },

    pasif_tur_etkisi: (e, player, out) => {
      player.passiveEffects.push({ kaynak: e.kaynak, delta: e.delta });
      out.changes.push({ tur: 'pasif', ad: e.kaynak, delta: e.delta });
    },

    bohca_kapasitesi: (e, player, out) => {
      player.bundle.changeExtraCapacity(e.delta);
      out.changes.push({ tur: 'kapasite', delta: e.delta });
    },

    gecici_yuk_kapasitesi: (e, player, out) => {
      player.bundle.setTempCapacity(e.delta);
      player.tempCapacityTurns = e.tur ?? 1;
      out.changes.push({ tur: 'gecici_kapasite', delta: e.delta, turSayisi: e.tur ?? 1 });
    },

    aktif_at_kaybi: (_e, player, out) => {
      if (player.horse) {
        out.changes.push({ tur: 'at_kaybi', at: player.horse });
        player.setHorse(null);
      }
    },

    kayip_esya_geri: (_e, player, out) => {
      const item = player.lostItems.pop();
      if (item && player.bundle.addItem(item)) out.changes.push({ tur: 'esya_geri', ad: item.name });
      else if (item) out.changes.push({ tur: 'esya_eklendi', ad: item.name, adet: 0, sigmadi: 1 });
    },

    gecici_olumsuz_durumlari_sil: (_e, player, out) => {
      player.rollModifiers = player.rollModifiers.filter((m) => m.delta > 0);
      if (player.movementPenalty > 0) player.movementPenalty = 0;
      player.passiveEffects = player.passiveEffects.filter((p) => p.delta > 0);
      out.changes.push({ tur: 'olumsuzlar_silindi' });
    }
  };

  // Seçim düğmeleri için kısa açıklama: "+1 Alageyik", "-1 Eşya"
  static describeEffect(effect) {
    if (effect.etiket) return effect.etiket;
    if (effect.kaynak) return `${effect.delta > 0 ? '+' : ''}${effect.delta} ${effect.kaynak}`;
    return effect.islem;
  }
}
