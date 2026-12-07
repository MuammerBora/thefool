// BUDALA — Yolculuk sonu (FAZ 8; kullanıcı: "karaktere bağlı yollar ve sonlar kesin olacak", belge 10. bölüm: yolculuk sonu portresi)
// Yolcunun vardığı yer, yönelimi, yaptıkları (Defter izleri, bayraklar), tanıdıkları, dileği ve taşıdığı yüklerden bir son yazılır.
// Metin parçaları locations.json > sonlar. Kural uygulamaz, yalnız okur (kayda bir şey yazmaz).
// Dönen: { unvan, yon, seviye, paragraflar: [metin], dostlar: [ad], dusmanlar: [ad], dilek: { ad, sonuc } | null }

import { AlignmentPerks } from './AlignmentPerks.js';
import { Quests } from './Quests.js';
import { Wishes } from './Wishes.js';

const FRIEND = new Set(['dost', 'kurtarildi', 'affetti']);
const ENEMY = new Set(['dusman', 'kandirildi', 'kullanildi', 'terk']);

export class Endings {
  // characters: locations.json > karakterler (adlar için)
  static compose(player, data, characters = {}, nodeName = (id) => id) {
    const s = data ?? {};
    const side = AlignmentPerks.side(player);
    const yon = side.level >= 3 ? side.name : 'orta';
    const tier = side.level >= 16 ? 'yuksek' : side.level >= 6 ? 'orta' : 'dusuk';
    const story = player.story ?? {};
    const flags = story.flags ?? {};
    const npcs = Object.entries(story.npc ?? {});
    const name = (id) => characters[id]?.ad ?? id;
    const dostlar = npcs.filter(([, n]) => FRIEND.has(n.durum) || (n.guven ?? 0) >= 2).map(([id]) => name(id));
    const dusmanlar = npcs.filter(([, n]) => ENEMY.has(n.durum) || (n.guven ?? 0) <= -2).map(([id]) => name(id));
    const burdens = player.bundle.burdens;
    const wish = Wishes.of(player);
    const fill = (text, vars = {}) => text.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');

    // Unvan: önce lekeler, sonra yaptıkları, sonra yönelim
    const parts = [];
    if (player.banditCurse) parts.push(s.unvan?.haydut);
    else if (burdens.includes('İhanet')) parts.push(s.unvan?.ihanet);
    else if ((player.notoriety ?? 0) >= 2) parts.push(s.unvan?.sohret);
    else if (flags.hayat_kurtardi) parts.push(s.unvan?.can);
    else if (player.bundle.hasItem('muhur')) parts.push(s.unvan?.muhur);
    else if (dostlar.length >= 4) parts.push(s.unvan?.dostlu);
    else if (Quests.finishedCount(player) >= 3) parts.push(s.unvan?.gorevli);
    parts.push(s.unvan?.[`${yon}_${tier}`] ?? s.unvan?.[yon] ?? 'Yolcu');
    if (flags.eve_girdi && s.unvan?.donen) parts.unshift(s.unvan.donen); // (FAZ 11.5/11.9) eve dönen
    const unvan = parts.filter(Boolean).join(' ');

    const p = [];
    const end = player.endNodeId;
    if (end === 'START' && flags.donus_yeri && s.varis?.donus) p.push(fill(s.varis.donus, { ad: player.name, yer: nodeName(flags.donus_yeri) }));
    else p.push(fill(s.varis?.[end] ?? s.varis?.genel ?? '{ad} yolun sonuna vardı.', { ad: player.name, yer: nodeName(end) }));
    p.push(fill(s.yonelim?.[`${yon}_${tier}`] ?? s.yonelim?.[yon] ?? '', { ad: player.name }));
    // Yaptıkları: özel cümlesi olan izler (en çok 3), yoksa sayı
    const deeds = (player.journal ?? []).filter((iz) => s.izler?.[iz]).slice(0, 3).map((iz) => s.izler[iz]);
    if (deeds.length) p.push(deeds.join(' '));
    else if (player.journal?.length) p.push(fill(s.iz_sayisi ?? '', { n: player.journal.length }));
    if (dostlar.length) p.push(fill(s.dostlar ?? '', { liste: dostlar.slice(0, 4).join(', ') }));
    if (dusmanlar.length) p.push(fill(s.dusmanlar ?? '', { liste: dusmanlar.slice(0, 3).join(', ') }));
    if (wish) p.push(fill(wish.sonuc ? s.dilek_oldu ?? '' : s.dilek_olmadi ?? '', { dilek: wish.ad }));
    p.push(burdens.length ? fill(s.yuk_var ?? '', { liste: burdens.join(', ') }) : s.yuk_yok ?? '');
    p.push(fill(s.kapanis?.[yon] ?? s.kapanis?.orta ?? '', { ad: player.name }));

    return { unvan, yon, seviye: side.level, paragraflar: p.filter(Boolean), dostlar, dusmanlar,
      dilek: wish ? { ad: wish.ad, sonuc: wish.sonuc } : null };
  }
}
