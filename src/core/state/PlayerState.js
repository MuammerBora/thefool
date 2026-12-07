// BUDALA — Bir yolcunun bütün durumu
// Kimlik (ad, kız/erkek, renk), kaynaklar, yönelim, bohça, at, konum, defter izleri ve bekleyen etkiler.
// Kural uygulamaz; kurallar TurnManager ve ileride MovementEngine / kart sistemi tarafından uygulanır.

import { ResourcePool } from './ResourcePool.js';
import { AlignmentScore } from './AlignmentScore.js';
import { Bundle } from './Bundle.js';
import { GameConfig } from '../GameConfig.js';

export class PlayerState {
  constructor({
    index, name, gender, color, look = null,
    resources, alignment, bundle,
    horse = null,
    position = { nodeId: 'START', roadCode: null, fromNodeId: null, step: 0 },
    journal = [],
    movementPenalty = 0,
    finished = false,
    endNodeId = null,
    turnsPlayed = 0,
    seenVariants = {},
    recentCards = [],
    cardCounts = {},
    rollModifiers = [],
    chooseFateCount = 0,
    flags = {},
    passiveEffects = [],
    pendingMapEffects = [],
    lostItems = [],
    tempCapacityTurns = 0,
    fog = { roads: [], nodes: ['START'] },
    lastRoadCode = null,
    mapRights = {},
    notoriety = 0,
    merchantBan = 0,
    tradeFriendship = 0,
    promiseTarget = null,
    energy = GameConfig.character.energy.start,
    alignmentGifts = {},
    partnerThefts = 0,
    tradeBanTurns = 0,
    banditCurse = false,
    story = {}
  }) {
    this.index = index;
    this.name = name;
    this.gender = gender;
    this.color = color;
    this.look = look; // FAZ 11: karakter görünümü (saç, başlık, kıyafet, renk, aksesuar); yalnız görsel
    this.resources = resources ?? new ResourcePool();
    this.alignment = alignment ?? new AlignmentScore();
    this.bundle = bundle ?? new Bundle();
    this.horse = horse;                 // null | 'alaca' | 'isabel' | 'ahalTeke'
    // Konum: bir düğümdeyse nodeId dolu; yol üzerindeyse roadCode + fromNodeId + step (kaçıncı kutu)
    this.position = { ...position };
    this.journal = [...journal];        // Yolculuk Defteri izleri (kart izleri)
    this.movementPenalty = movementPenalty; // kartlardan gelen "-1 Hareket Puanı": sonraki zardan düşülür
    this.finished = finished;           // # noktasına vardı mı
    this.endNodeId = endNodeId;
    this.turnsPlayed = turnsPlayed;
    // Kartlardan gelen kalıcı/süreli durumlar
    this.recentCards = [...recentCards];
    this.cardCounts = { ...cardCounts };              // (FAZ 11.5) kart kimliği -> kaç kez çekildi (az görülen önce gelir)             // (FAZ 11.5) son çekilen kartlar: yakında tekrar gelmesin
    this.seenVariants = { ...seenVariants };        // kartId -> görülen varyant numaraları (3'ü görülmeden tekrar yok)
    this.rollModifiers = rollModifiers.map((m) => ({ ...m })); // [{ delta, turnsLeft }] sonraki zarlara +/-
    this.chooseFateCount = chooseFateCount;         // kaç kez kart zarını kendisi seçebilir
    this.flags = { ...flags };                      // { skipNextMisfortune: true, ... }
    this.passiveEffects = passiveEffects.map((e) => ({ ...e })); // her turunda uygulanan etkiler
    this.pendingMapEffects = pendingMapEffects.map((e) => ({ ...e })); // harita gelince (FAZ 4) uygulanacaklar
    this.lostItems = lostItems.map((i) => ({ ...i })); // kaybedilen eşyalar (geri getirme kartı için)
    this.tempCapacityTurns = tempCapacityTurns;      // geçici bohça kapasitesinin kalan tur sayısı
    // FAZ 4: harita
    this.fog = { roads: [...(fog.roads ?? [])], nodes: [...(fog.nodes ?? [])], partial: structuredClone(fog.partial ?? {}) }; // açılmış yollar, düğümler, yarım açık yollar
    this.lastRoadCode = lastRoadCode;   // bu düğüme gelinen yol (kavşakta geri dönülemez)
    // FAZ 6: tüccardan çalma -> Kötü Şöhret (1, 2, 3 = Lanetli) ve sonraki tüccar yasağı
    this.notoriety = notoriety;
    this.merchantBan = merchantBan;
    this.tradeFriendship = tradeFriendship; // Tüccar Dostluğu 0-10: her alışverişte artar, indirim verir, Kötü Şöhreti temizler
    this.promiseTarget = promiseTarget;     // Verilen Söz Manevi Yükünün hedef yerleşimi
    this.energy = energy;                   // Enerji 0-10 (FAZ 7)
    this.alignmentGifts = { ...alignmentGifts }; // yönelim 9'da verilen bir kerelik eşyalar { Kurt: true }
    this.partnerThefts = partnerThefts;       // yol arkadaşından kaç kez çaldı (en çok 3)
    this.tradeBanTurns = tradeBanTurns;       // çaldıktan sonra yol arkadaşıyla takas yasağı (tur)
    this.banditCurse = banditCurse;           // "Yol Haydudu" laneti: tüccar ve takas yok, hareket −1
    this.story = structuredClone(story ?? {}); // mekân etkileşimlerinin kalıcı izleri (LocationEvents)
    // Güçlü olan fazla taşır: Güç 8+ bohçaya +2 (kapasite her sorulduğunda güncel Güç'e bakar)
    const { carryAt, carryBonus } = GameConfig.character.strength;
    this.bundle.setCapacityProvider?.(() => (this.resources.get('Güç') >= carryAt ? carryBonus : 0));
    // Kartlardan gelen harita hakları
    this.mapRights = {
      returnOnce: false,     // bir kez geldiği yola dönebilir (komşu yola geçiş)
      bridgeFree: false,     // sonraki köprüde yük sınırı yok
      mountainBonus: 0,      // dağ geçidi sınırına ek
      mountainBonusTurns: 0, // ekin kalan tur sayısı
      ...mapRights
    };
  }

  // Kart sistemi (src/cards) bu biçimde okur: koşullar, gizli seçenekler, tüccar indirimi
  cardView() {
    return {
      defter: { izler: [...this.journal] },
      maneviYukler: this.bundle.burdens,
      kaynaklar: { ...this.resources.toJSON(), Alageyik: this.alignment.stag, Kurt: this.alignment.wolf },
      // Tüccar indirimi ve çalma artık rules/MerchantTrade'de (FAZ 6); kart sisteminin kendi indirimi kapalı
      tuccarEsik: Number.POSITIVE_INFINITY
    };
  }

  // Oyun kurulumundaki bir yolcudan başlangıç durumu üretir
  static fromSetupPlayer(setupPlayer) {
    return new PlayerState({
      index: setupPlayer.index,
      name: setupPlayer.name,
      gender: setupPlayer.gender,
      color: setupPlayer.color,
      look: setupPlayer.look ?? null,
      resources: new ResourcePool(GameConfig.resources.start),
      alignment: new AlignmentScore(GameConfig.alignment.start),
      bundle: new Bundle()
    });
  }

  // At bilgisini bohça kapasitesine yansıtır (Alaca +3)
  setHorse(horse) {
    this.horse = horse;
    this.bundle.setBonusCapacity(horse === 'alaca' ? GameConfig.horses.alaca.capacityBonus : 0);
  }

  toJSON() {
    return {
      index: this.index,
      name: this.name,
      gender: this.gender,
      color: this.color,
      look: this.look ? { ...this.look } : null,
      resources: this.resources.toJSON(),
      alignment: this.alignment.toJSON(),
      bundle: this.bundle.toJSON(),
      horse: this.horse,
      position: { ...this.position },
      journal: [...this.journal],
      movementPenalty: this.movementPenalty,
      finished: this.finished,
      endNodeId: this.endNodeId,
      turnsPlayed: this.turnsPlayed,
      seenVariants: { ...this.seenVariants },
      recentCards: [...this.recentCards],
      cardCounts: { ...this.cardCounts },
      rollModifiers: this.rollModifiers.map((m) => ({ ...m })),
      chooseFateCount: this.chooseFateCount,
      flags: { ...this.flags },
      passiveEffects: this.passiveEffects.map((e) => ({ ...e })),
      pendingMapEffects: this.pendingMapEffects.map((e) => ({ ...e })),
      lostItems: this.lostItems.map((i) => ({ ...i })),
      tempCapacityTurns: this.tempCapacityTurns,
      fog: { roads: [...this.fog.roads], nodes: [...this.fog.nodes], partial: structuredClone(this.fog.partial ?? {}) },
      lastRoadCode: this.lastRoadCode,
      mapRights: { ...this.mapRights },
      notoriety: this.notoriety,
      merchantBan: this.merchantBan,
      tradeFriendship: this.tradeFriendship,
      promiseTarget: this.promiseTarget,
      energy: this.energy,
      alignmentGifts: { ...this.alignmentGifts },
      partnerThefts: this.partnerThefts,
      tradeBanTurns: this.tradeBanTurns,
      banditCurse: this.banditCurse,
      story: structuredClone(this.story)
    };
  }

  static fromJSON(data) {
    return new PlayerState({
      ...data,
      resources: ResourcePool.fromJSON(data.resources),
      alignment: AlignmentScore.fromJSON(data.alignment),
      bundle: Bundle.fromJSON(data.bundle)
    });
  }
}
