// BUDALA — Yolculuk dileği (FAZ 8 başlangıcı, 2026-12-05; Claude önerdi, kullanıcı onayladı: "dileklerini hemen yap")
// Her Budala oyuna bir dilekle başlar (locations.json > dilekler). Dilek bilgi kartında, koşulları ✓ ile görünür.
// Yolculuk bitince dilek gerçekleşti mi bakılır; sonuç kayda ve oyun sonu ekranına yazılır.
// Kayıt: player.story.dilek = { id, ad, aciklama, kosullar, sonuc: null | true | false } (tanım kopyalanır: eski kayıtlar da okunur)
// Koşul türleri: dost (en_az), kurtarilan (en_az), esya (id), varis (yer), bayrak (ad), gorev (en_az),
//                yonelim (yon, en_az), kaynak (ad, en_az), yuk_yok (ad?: yoksa hiç Manevi Yük), temiz (çalmadan, şöhretsiz)
// Başarımlar için ayrıca: bitti, dilek (gerçekleşti), ziyaret (en_az yerleşim), kutu (en_az yürünen), lanet (Yol Haydudu)

import { AlignmentPerks } from './AlignmentPerks.js';
import { Quests } from './Quests.js';

const FRIEND_STATES = new Set(['dost', 'kurtarildi', 'affetti']);

export class Wishes {
  static of(player) {
    return player.story?.dilek ?? null;
  }

  // Dileği olmayan yolculara dilek ver (yeni oyunda ilk zar, eski kayıtta açılış). Aynı oyunda iki kişiye aynı dilek düşmez.
  static assign(state, list, rng = Math.random) {
    if (!list?.length) return;
    const taken = new Set(state.players.map((p) => Wishes.of(p)?.id).filter(Boolean));
    for (const p of state.players) {
      if (Wishes.of(p)) continue;
      const pool = list.filter((w) => !taken.has(w.id));
      const pick = (pool.length ? pool : list)[Math.floor(rng() * (pool.length || list.length)) % (pool.length || list.length)];
      p.story ??= {};
      p.story.dilek = { id: pick.id, ad: pick.ad, aciklama: pick.aciklama, kosullar: structuredClone(pick.kosullar), sonuc: null };
      taken.add(pick.id);
    }
  }

  // [{ metin, ok }]
  static progress(player) {
    const wish = Wishes.of(player);
    if (!wish) return [];
    return wish.kosullar.map((k) => ({ metin: k.metin, ok: Wishes.holds(player, k) }));
  }

  static fulfilled(player) {
    const p = Wishes.progress(player);
    return p.length > 0 && p.every((x) => x.ok);
  }

  // Yolculuk bitince: sonucu yaz
  static finalize(player) {
    const wish = Wishes.of(player);
    if (!wish || wish.sonuc !== null) return null;
    wish.sonuc = Wishes.fulfilled(player);
    return wish.sonuc;
  }

  static holds(player, k) {
    const story = player.story ?? {};
    const npcs = Object.values(story.npc ?? {});
    switch (k.tur) {
      case 'dost': return npcs.filter((n) => FRIEND_STATES.has(n.durum) || (n.guven ?? 0) >= 2).length >= k.en_az;
      case 'kurtarilan': return npcs.filter((n) => n.durum === 'kurtarildi').length + (story.flags?.hayat_kurtardi ? 1 : 0) >= k.en_az;
      case 'esya': return player.bundle.hasItem(k.id);
      case 'varis': return player.endNodeId === k.yer || Boolean(story.flags?.[`varis_${k.yer}`]);
      case 'bayrak': return Boolean(story.flags?.[k.ad]);
      case 'bayrak_biri': return (k.adlar ?? []).some((ad) => Boolean(story.flags?.[ad])); // (FAZ 11.5) bayraklardan biri
      case 'gorev': return Quests.finishedCount(player) >= k.en_az;
      case 'yonelim': return AlignmentPerks.level(player, k.yon) >= k.en_az;
      case 'kaynak': return player.resources.get(k.ad) >= k.en_az;
      case 'yuk_yok': return k.ad ? !player.bundle.burdens.includes(k.ad) : player.bundle.burdens.length === 0;
      case 'temiz': return (player.notoriety ?? 0) === 0 && (player.partnerThefts ?? 0) === 0;
      case 'bitti': return Boolean(player.finished);
      case 'dilek': return story.dilek?.sonuc === true;
      case 'ziyaret': return (story.yol?.ziyaret?.length ?? 0) >= k.en_az;
      case 'tum_harita': return (story.yol?.toplamNokta ?? Infinity) <= (story.yol?.noktalar?.length ?? 0);
      case 'kutu': return (story.yol?.kutu ?? 0) >= k.en_az;
      case 'lanet': return Boolean(player.banditCurse);
      default: return false;
    }
  }
}
