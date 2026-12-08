// BUDALA — Görevler (FAZ 8 başlangıcı, 2026-12-05; kullanıcı: "detaylar ve çeşitlilik katan işler/görevler")
// Tanımlar: locations.json > gorevler. Her görev birkaç adımdan oluşur; her adımın bir hedef yeri ve orada açılan bir konuşması var.
// Hedefe varınca (geçerken de) yürüyüş durur, konuşma açılır (ricalar gibi). Seçenekte:
//   "gorev": { "id": "kayip_anne", "islem": "baslat" | "ilerle" | "bitir" | "birak" }
// Kayıt: player.story.gorevler[id] = { durum: 'aktif'|'bitti'|'birakildi', adim, hedef, hedefAd, etkilesim, ad, ipucu, refakatci }
// Hedef tanımı: { "yer": düğüm } | { "sec": [düğümler] } | { "sehir": "Mibo" } (+ "burasiHaric": true)

export const QuestStatus = Object.freeze({ ACTIVE: 'aktif', DONE: 'bitti', DROPPED: 'birakildi' });

export class Quests {
  static all(player) {
    player.story ??= {};
    return (player.story.gorevler ??= {});
  }

  static active(player) {
    return Object.entries(Quests.all(player))
      .filter(([, q]) => q.durum === QuestStatus.ACTIVE)
      .map(([id, q]) => ({ id, ...q }));
  }

  static finishedCount(player) {
    return Object.values(Quests.all(player)).filter((q) => q.durum === QuestStatus.DONE).length;
  }

  // Yürüyüşü durduran yerler
  static stopNodes(player) {
    return Quests.active(player).map((q) => q.hedef).filter(Boolean);
  }

  // Yanında yürüyen biri var mı (ör. kayıp çocuk): haritada figürün yanında çizilir
  static companion(player) {
    return Quests.active(player).find((q) => q.refakatci)?.refakatci ?? null;
  }

  // Yol arkadaşıyla yolda sohbet (ör. Bora): yürüyüş bitince, sıradaki sohbet; iki sohbet arasında en az bir tur
  static nextChat(player, round) {
    for (const q of Quests.active(player)) {
      if (!q.sohbetler?.length || q.sohbetSirasi >= q.sohbetler.length) continue;
      if (q.sonSohbet !== null && round - q.sonSohbet < 2) continue;
      const rec = Quests.all(player)[q.id];
      // (FAZ 11.9.2) Adımı geçmiş sohbet (yolda vakit olmadı) atlanır, sıradakini bekletmesin
      while (rec.sohbetSirasi < rec.sohbetler.length) {
        const e = rec.sohbetler[rec.sohbetSirasi];
        if (e && typeof e === 'object' && e.adim !== undefined && rec.adim > e.adim) rec.sohbetSirasi += 1;
        else break;
      }
      if (rec.sohbetSirasi >= rec.sohbetler.length) continue;
      // Sohbet bir adıma bağlı olabilir: { id, adim } (ör. "Yolda Üçünüz" ancak Miray katılınca)
      const entry = rec.sohbetler[rec.sohbetSirasi];
      if (entry && typeof entry === 'object' && entry.adim !== undefined && rec.adim !== entry.adim) continue;
      rec.sohbetSirasi += 1;
      rec.sonSohbet = round;
      rec.degisim = (rec.degisim ?? 0) + 1;
      return typeof entry === 'object' ? entry.id : entry;
    }
    return null;
  }

  // Hedefe varıldı mı: { playerIndex, interactionId, gorev } | null
  static onArrive(graph, state, party) {
    for (const member of party) {
      const here = graph.canonicalId(member.position.nodeId);
      if (!here) continue;
      const q = Quests.active(member).find((x) => x.hedef === here);
      if (q) return { playerIndex: member.index, interactionId: q.etkilesim, gorev: q.id, nodeId: here };
    }
    return null;
  }

  // Seçenekteki görev işlemi. defs: locations.json > gorevler. Dönen: ekranda gösterilecek değişiklik
  static apply(args) {
    const change = Quests.#apply(args);
    const rec = Quests.all(args.player)[args.gorev.id];
    if (change && rec) rec.degisim = (rec.degisim ?? 0) + 1; // SharedStory: çiftte en son değişen kayıt geçerli
    return change;
  }

  static #apply({ graph, defs, player, gorev, here, rng = Math.random, fog = null }) {
    const def = defs?.[gorev.id];
    if (!def) return null;
    const all = Quests.all(player);
    const q = all[gorev.id];
    switch (gorev.islem) {
      case 'baslat': {
        if (q) return null; // bir görev bir kez
        all[gorev.id] = { durum: QuestStatus.ACTIVE, adim: -1, ad: def.ad, refakatci: def.refakatci ?? null,
          sohbetler: [...(def.sohbetler ?? [])], sohbetSirasi: 0, sonSohbet: null };
        return Quests.#toStep(graph, def, all[gorev.id], 0, here, rng, player, fog, 'baslat');
      }
      case 'ilerle': {
        if (q?.durum !== QuestStatus.ACTIVE) return null;
        if (gorev.refakatci !== undefined) q.refakatci = gorev.refakatci; // yol arkadaşı değişir (ör. Miray da katılır)
        if (q.adim + 1 >= def.adimlar.length) return Quests.#finish(q);
        return Quests.#toStep(graph, def, q, q.adim + 1, here, rng, player, fog, 'ilerle');
      }
      case 'bitir':
        if (q?.durum !== QuestStatus.ACTIVE) return null;
        return Quests.#finish(q);
      case 'birak':
        if (q?.durum !== QuestStatus.ACTIVE) return null;
        Object.assign(q, { durum: QuestStatus.DROPPED, hedef: null, refakatci: null });
        return { tur: 'gorev', durum: 'birakildi', ad: q.ad };
      default:
        return null;
    }
  }

  static #finish(q) {
    Object.assign(q, { durum: QuestStatus.DONE, hedef: null, hedefAd: null, etkilesim: null, refakatci: null });
    return { tur: 'gorev', durum: 'bitti', ad: q.ad };
  }

  static #toStep(graph, def, q, index, here, rng, player, fog, durum) {
    const step = def.adimlar[index];
    const hedef = Quests.#pick(graph, step.hedef, here, rng);
    Object.assign(q, { adim: index, hedef, hedefAd: graph.getNode(hedef)?.name ?? hedef, etkilesim: step.etkilesim, ipucu: step.ipucu ?? '' });
    // Hedef sisli olsa bile yeri haritada belirir (yolu değil), emanet gibi
    if (fog && hedef) fog.revealNode(player, hedef);
    else if (hedef && player.fog && !player.fog.nodes.includes(hedef)) player.fog.nodes.push(hedef);
    return { tur: 'gorev', durum, ad: q.ad, hedef: q.hedefAd };
  }

  static #pick(graph, spec, here, rng) {
    if (spec.yer) return spec.yer;
    let list = spec.sec ?? [];
    if (spec.sehir) list = graph.allNodeIds().filter((id) => graph.getNode(id).sehir === spec.sehir && graph.getNode(id).kind === 'bigtown'); // mahalleler (kavşaklar değil)
    if (spec.burasiHaric !== false) list = list.filter((id) => id !== here);
    if (!list.length) return here;
    return list[Math.floor(rng() * list.length) % list.length];
  }
}
