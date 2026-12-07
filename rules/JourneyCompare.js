// BUDALA — Yolculukları yan yana karşılaştırma (FAZ 9, 2026-12-06).
// Kullanıcı kararı: iki kişilik modlarda kazanan yok; sonda iki yolculuğun yıldızları, unvanı, defteri yan yana.
// Kural uygulamaz, puan vermez, sıralamaz: yalnız okur. Ekran: JournalPanel "Yan Yana" sekmesi.

import { Endings } from './Endings.js';
import { Achievements } from './Achievements.js';
import { Quests } from './Quests.js';
import { Wishes } from './Wishes.js';
import { AlignmentPerks } from './AlignmentPerks.js';

const RESOURCES = ['Güç', 'İrade', 'Bilgi', 'İtibar'];

export class JourneyCompare {
  // Dönen: her yolcu için bir sütun { index, name, unvan, yon, bitti, varis, kutu, yer, yol, gorev, yildiz, toplamYildiz,
  //   dilek: { ad, sonuc } | null, alageyik, kurt, kaynaklar: { ad: değer }, dost, iz, yuk }
  static columns(players, { sonlar, karakterler, basarimlar, nodeName = (id) => id } = {}) {
    return players.map((p) => {
      const yol = p.story?.yol ?? { kutu: 0, ziyaret: [] };
      const ending = Endings.compose(p, sonlar, karakterler, nodeName);
      const stars = Achievements.status(p, basarimlar ?? []);
      const wish = Wishes.of(p);
      const npcs = Object.values(p.story?.npc ?? {});
      return {
        index: p.index,
        name: p.name,
        unvan: ending.unvan,
        yon: ending.yon,
        bitti: Boolean(p.finished),
        varis: p.endNodeId ? nodeName(p.endNodeId) : null,
        kutu: yol.kutu ?? 0,
        yer: yol.ziyaret?.length ?? 0,
        yol: p.fog?.roads?.length ?? 0,
        gorev: Quests.finishedCount(p),
        yildiz: stars.filter((s) => s.kazanildi).length,
        toplamYildiz: stars.length,
        dilek: wish ? { ad: wish.ad, sonuc: wish.sonuc ?? null } : null,
        alageyik: AlignmentPerks.level(p, 'Alageyik'),
        kurt: AlignmentPerks.level(p, 'Kurt'),
        kaynaklar: Object.fromEntries(RESOURCES.map((r) => [r, p.resources.get(r)])),
        dost: npcs.filter((n) => (n.guven ?? 0) >= 2 || ['dost', 'kurtarildi'].includes(n.durum)).length,
        iz: p.journal?.length ?? 0,
        yuk: p.bundle.burdens.length
      };
    });
  }

  // İkisinde de olan yıldızlar ve yalnız birinde olanlar (yan yana okumak için; kim "kazandı" demez)
  static sharedStars(players, basarimlar) {
    const sets = players.map((p) => new Set(Achievements.status(p, basarimlar ?? []).filter((s) => s.kazanildi).map((s) => s.id)));
    const all = new Set(sets.flatMap((s) => [...s]));
    const ad = (id) => (basarimlar ?? []).find((b) => b.id === id)?.ad ?? id;
    const ortak = [...all].filter((id) => sets.every((s) => s.has(id))).map(ad);
    const yalniz = players.map((p, i) => ({ name: p.name, yildizlar: [...sets[i]].filter((id) => !sets.every((s) => s.has(id))).map(ad) }));
    return { ortak, yalniz };
  }
}
