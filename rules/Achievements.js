// BUDALA — Başarımlar (FAZ 8; kullanıcı Claude'a bıraktı: "ör. barı tam Alageyik ya da tam Kurt ile yolculuğu bitirmek")
// Tanımlar: locations.json > basarimlar (koşullar Wishes.holds ile aynı dilde). (kullanıcı, 2026-12-05) Her oyunda sıfırdan
// toplanır: kazanılanlar yolcunun kaydında (player.story.basarimlar), oyunlar arası saklanmaz. Kazanılan geri alınmaz.

import { Wishes } from './Wishes.js';

export class Achievements {
  // Bu yolculukta kazanılanlar: [{ id, ad, aciklama }]
  static earned(player, list) {
    return (list ?? []).filter((a) => a.kosullar.every((k) => Wishes.holds(player, k)));
  }

  // Yeni kazanılanları kayda yazar; dönen: yeni olanlar [{ id, ad }]
  static collect(player, list) {
    player.story ??= {};
    const have = (player.story.basarimlar ??= []);
    const fresh = Achievements.earned(player, list).filter((a) => !have.includes(a.id));
    for (const a of fresh) have.push(a.id);
    return fresh;
  }

  // [{ id, ad, aciklama, kazanildi }]
  static status(player, list) {
    const got = new Set([...(player.story?.basarimlar ?? []), ...Achievements.earned(player, list).map((a) => a.id)]);
    // "son": true olan (Tüm Haritayı Dolaş) başarım eklense de hep en sonda durur (kullanıcı, 2026-12-06)
    const ordered = [...(list ?? [])].sort((a, b) => Number(Boolean(a.son)) - Number(Boolean(b.son)));
    return ordered.map((a) => ({ id: a.id, ad: a.ad, aciklama: a.aciklama, kazanildi: got.has(a.id) }));
  }
}
