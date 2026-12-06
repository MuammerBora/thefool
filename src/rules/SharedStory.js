// BUDALA — Çift modunda ortak hikâye (kullanıcı, 2026-12-06)
// "Burası çift olduğu için görev ikisine de eşit düşmeli; yalnız temel Kurt/Alageyik farkları olur."
// Birlikte yürüyen yolcular (GameConfig.modes.<mod>.together) görevleri, hikâye bayraklarını, görülmüş konuşmaları
// ve ilk tanışmaları paylaşır. Ayrı kalanlar: yönelim, kaynaklar, eşyalar, dilek, başarım kaydı, yolculuk istatistikleri,
// ustalık; aynı kişiyle ikisinin de kaydı varsa güven ayrı kalır (biri dost, öbürü düşman olabilir).
// Çok kişi ve tek kişi modunda hiçbir şey yapmaz.

import { GameConfig } from '../core/GameConfig.js';
import { QuestStatus } from './Quests.js';

const RANK = { [QuestStatus.DONE]: 3, [QuestStatus.ACTIVE]: 2, [QuestStatus.DROPPED]: 1 };

export class SharedStory {
  static active(state) {
    return Boolean(GameConfig.modes[state?.modeId]?.together) && state.players.length > 1;
  }

  // Hangi kayıt geçerli: en son değiştirilen (Quests her değişiklikte "degisim" sayar; bırakılan görev geri gelmesin —
  // hata düzeltmesi 2026-12-06). Eşitse ileride olan: bitti > sürüyor (adımı büyük) > bırakıldı.
  static #score(rec) {
    if (!rec) return -1;
    return (rec.degisim ?? 0) * 1e6 + (RANK[rec.durum] ?? 0) * 1000 + (rec.adim ?? 0) * 10 + (rec.sohbetSirasi ?? 0);
  }

  // Ortak alanları birleştirip herkese yazar. Kayıt değişmezse dokunmaz.
  static sync(state) {
    if (!SharedStory.active(state)) return;
    const stories = state.players.map((p) => {
      p.story ??= {};
      const s = p.story;
      s.flags ??= {}; s.done ??= {}; s.used ??= {}; s.npc ??= {}; s.gorevler ??= {};
      return s;
    });
    const flags = Object.assign({}, ...stories.map((s) => s.flags));
    const done = Object.assign({}, ...stories.map((s) => s.done));
    const used = {};
    for (const s of stories) {
      for (const [k, v] of Object.entries(s.used)) used[k] = Array.isArray(v) ? [...new Set([...(used[k] ?? []), ...v])] : (used[k] ?? v);
    }
    const quests = {};
    for (const s of stories) {
      for (const [id, rec] of Object.entries(s.gorevler)) {
        if (SharedStory.#score(rec) > SharedStory.#score(quests[id])) quests[id] = rec;
      }
    }
    for (const s of stories) {
      Object.assign(s.flags, flags);
      Object.assign(s.done, done);
      Object.assign(s.used, used);
      for (const [id, rec] of Object.entries(quests)) {
        if (s.gorevler[id] !== rec) s.gorevler[id] = structuredClone(rec);
      }
      // Tanışma ortak: kaydı olmayan kişiyi öbüründen alır; ikisinde de varsa kendi tavrı kalır
      for (const other of stories) {
        if (other === s) continue;
        for (const [id, npc] of Object.entries(other.npc)) if (!s.npc[id]) s.npc[id] = structuredClone(npc);
      }
    }
  }
}
