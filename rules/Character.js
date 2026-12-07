// BUDALA — Kaynakların karakter üzerindeki ağırlığı (FAZ 7, VARSAYILAN sayılar)
// Bilgi: kavşakta sisli yolların ilk kutularını görür (5+ ilk 1, 10+ ilk 2). Pusula/Dürbün ile en büyüğü geçerli.
// Güç: 8+ olan bohçaya 2 fazla taşır (Bundle kapasitesine PlayerState bağlar).
// İtibar: yerleşimlere giriş (MovementEngine). İrade: dağ geçidi (MovementEngine).

import { GameConfig } from '../core/GameConfig.js';
import { ItemCatalog } from '../items/ItemCatalog.js';

export class Character {
  // (2026-12-06, kullanıcının hissi + ölçüm) Ustalık: bir kaynak GameConfig.resources.masteryAt (12) ve üstündeyken
  // kazanılan her artı yarım sayılır; iki yarım bir puan eder (yarımlar player.story.ustalik'te). Yalnız kart/olay/konuşma
  // kazançlarına uygulanır (CardEffectApplier); takas ve tüccar değil. Dönen: { olan, yarim } (olan: gerçekten artan puan)
  static gain(player, name, delta) {
    const at = GameConfig.resources.masteryAt;
    if (!at || delta <= 0) return { olan: player.resources.add(name, delta), yarim: false };
    player.story ??= {};
    const halves = (player.story.ustalik ??= {});
    let olan = 0, yarim = false;
    for (let i = 0; i < delta; i++) {
      if (player.resources.get(name) < at) { olan += player.resources.add(name, 1); continue; }
      if (halves[name]) { halves[name] = 0; olan += player.resources.add(name, 1); }
      else { halves[name] = 1; yarim = true; }
    }
    return { olan, yarim };
  }

  // Bilginin verdiği önizleme
  static knowledgePreview(player) {
    const bilgi = player.resources.get('Bilgi');
    return GameConfig.character.knowledge.find((k) => bilgi >= k.min)?.tiles ?? 0;
  }

  // Bohçada Harita: yolda pencere +1, kavşaklarda sisli yolların ilk +1 kutusu (VARSAYILAN, kullanıcı fikri)
  static mapBonus(player) {
    return ItemCatalog.passiveOf(player, 'sis_pencere');
  }

  // Kavşakta sisli yolların kaç kutusu görünür (Bilgi ya da Pusula/Dürbün, hangisi büyükse; Harita +1)
  static previewTiles(player) {
    return Math.max(Character.knowledgePreview(player), ItemCatalog.passiveOf(player, 'sis_onizleme')) + Character.mapBonus(player);
  }
}
