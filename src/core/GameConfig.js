// BUDALA — Oyun ayarları
// Oyunun sayısal kuralları tek yerde durur; başka dosyalar sayı uydurmaz, buradan okur.
// "KESIN" = sen karar verdin. "VARSAYILAN" = Claude önerdi, sen onaylayınca/değiştirince güncellenir.
// Tüm kararların açıklaması: docs/kararlar.md

export const GameConfig = Object.freeze({
  // Zarlar: ikisi de 0-5 arası, 6 yerine 0 yüzü var (KESIN)
  dice: Object.freeze({
    // Hareket zarı 1-6 (KESIN, 2026-12-05; önce 0-5). Bonuslarla en çok 8 kutu.
    movement: Object.freeze({ faces: [1, 2, 3, 4, 5, 6], max: 8, color: '#9b3f7a', label: 'Hareket' }), // erguvan
    // Kart zarı olasılıkları (KESIN, 2026-12-05): 0 %40, 1-5 her biri %12
    fate: Object.freeze({ faces: [0, 1, 2, 3, 4, 5], weights: [40, 12, 12, 12, 12, 12], color: '#1f2f5c', label: 'Kart' }) // lacivert
  }),

  // Kart zarı -> deste numarası (0 = kart yok) (KESIN)
  fateDieDecks: Object.freeze({ 0: null, 1: 1, 2: 2, 3: 3, 4: 4, 5: 5 }),

  // Karakter kaynakları: eşya bunlardan ayrıdır, bohçada durur (KESIN: ayrım + 15 sınırı)
  resources: Object.freeze({
    names: ['Bilgi', 'İtibar', 'İrade', 'Güç'],
    min: 0,
    max: 20, // (KESIN, 2026-12-05: 15'ten 20'ye)
    masteryAt: 12, // (VARSAYILAN, 2026-12-06) ustalık: bu değer ve üstünde kart/olay kazançları yarım sayılır (Character.gain)
    // Budala deneyimsiz başlar: az bilgi, az tanınırlık, ama yola çıkacak iradesi ve gücü var (VARSAYILAN)
    start: Object.freeze({ 'Bilgi': 1, 'İtibar': 3, 'İrade': 3, 'Güç': 3 }) // İtibar 3: köy kapısı başta açık (tempo analizi, 2026-12-05)
  }),

  // Yönelim puanları: takas edilmez, devredilmez, üst sınırı yok (belge kuralı)
  alignment: Object.freeze({
    names: ['Alageyik', 'Kurt'],
    start: Object.freeze({ deger: 0 }),
    max: 25, // bar: her yöne 25 (KESIN, 2026-12-05: 20'den 25'e)
    dominantAt: 3, // 1-2 birimde baskınlık yok (KESIN, 2026-12-05)
    perks: Object.freeze({
      stealAt: 6, discountAt: 6, restBonusAt: 12, // KESIN (2026-12-05; kullanıcı 7/13'ü 1 aşağı çekti)
      cardOptionAt: 6,                            // yönelime özel kart seçeneği (Claude, kullanıcı onayladı)
      giftAt: 9, masteryAt: 16,                   // Claude önerdi, kullanıcı onayladı ve 1 aşağı çekti
      deckPushCap: 15, // (KESIN) o tarafta 15+ iken Alageyik/Kurt destesi kartları barı kendi yönüne itmez
      fullAt: 25,      // (KESIN) "tam" Alageyik / Kurt: çift ve çok kişide yol arkadaşına özel güçler
      highAt: 16,      // yol arkadaşı hırsızlığında "yüksek seviye" (engelleyebilir / çalınamaz)
      restResource: Object.freeze({ Kurt: 'Güç', Alageyik: 'İrade' }),
      giftItem: Object.freeze({ Kurt: 'kurt_disi_kolye', Alageyik: 'eski_yolcu_yadigari' })
    }),
    // Yönelim kutusu: bar hangi taraftaysa o destenin kartı; tam ortadaysa kart yok (KESIN)
  }),

  // Tüccarlar (FAZ 6). Seviye = haritadaki katman: iki harfli yollar ve köyler 3, üç harfli 4, dört harfli ve Büyük Kasaba 5.
  // Oyuncu seviyeyi görmez. (KESIN: seviye arttıkça pahalı ve nadir; Alageyik indirimi; Kurt çalma + Kötü Şöhret)
  merchant: Object.freeze({
    baseLevel: 3,
    surchargePerLevel: 1,                   // VARSAYILAN: seviye 4'te en büyük bedel +1, 5'te +2
    // İndirim (KESIN, 2026-12-05 kullanıcı): Tüccar Dostluğu 0-3 -> 0, 4-8 -> 1, 9-10 -> 2; Alageyik tarafındaysan +1
    friendshipTiers: Object.freeze([{ min: 9, discount: 2 }, { min: 4, discount: 1 }, { min: 0, discount: 0 }]),
    stagBonus: 1,
    friendshipMax: 12, // (KESIN, 2026-12-05: 10'dan 12'ye)
    friendshipPerTrade: 1,   // VARSAYILAN: her alışveriş (al ya da sat) +1
    friendshipTheftLoss: 3,  // VARSAYILAN: çalınca -3
    redeemCost: 5,           // KESIN: 5 Tüccar Dostluğu karşılığı Kötü Şöhret bir kademe iner (Lanetli inmez)
    debtCost: 2,             // Borç Manevi Yükü: tüccara 2 kaynak kefaret ödeyince silinir (kart verisi)
    minCost: 1,
    banEncountersAfterSteal: 1,             // KESIN: çaldıktan sonraki 1 tüccar karşılaşmasında alışveriş yok
    curseAt: 3,                             // KESIN: 3. çalışta Lanetli Kötü Şöhret: bir daha tüccardan alışveriş yok
    shopSize: 4                             // VARSAYILAN: kasaba tezgâhında aynı anda duran eşya sayısı
  }),

  // Bohça (KESIN: boş başlar, 12 yük)
  bundle: Object.freeze({
    capacity: 12,
    heavyAt: 10, // (kullanıcı, 2026-12-06) bohçada 10 ve üstü yük: hareket zarı −1 (ağırlık hissi)
    startsEmpty: true,
    spiritualBurdenWeight: 1, // her Manevi Yük 1 yük kaplar (kart verisi kuralı)
    maxDropPerJunction: 1,    // kavşakta en fazla 1 eşya bırak
    maxPickPerJunction: 1     // kavşakta en fazla 1 eşya al
  }),

  // Atlar (aynı anda tek aktif at: VARSAYILAN)
  horses: Object.freeze({
    maxActive: 1,
    alaca: Object.freeze({ capacityBonus: 3 }),        // 12 -> 15 (KESIN)
    isabel: Object.freeze({ movementBonus: 1 }),       // 0 gelirse 1 ilerler
    ahalTeke: Object.freeze({ ignoresRoadLimits: true })
  }),

  // Yol yük sınırları (Manevi Yük dahil) (belge kuralı)
  roadLimits: Object.freeze({
    mountainPass: 5,
    bridge: 7
  }),

  // Sis (KESIN: yalnız gidilen yön açılır. VARSAYILAN: kavşakta yolların yönü/adı görünür, kutuları sisli)
  // Ricalar (emanet götürme; Claude önerdi, kullanıcı onayladı)
  errands: Object.freeze({
    offerChance: 0.6, // köy/kasabada yürüyüşü bitirince rica gelme olasılığı
    reward: Object.freeze({ itibar: 2, alageyik: 1, gift: true }),
    // Kurt yolu: emaneti açıp içindekini almak (VARSAYILAN; İrade −3 kullanıcı isteği, 2026-12-05)
    open: Object.freeze({ kurtAt: 6, kurt: 1, itibar: -1, irade: -3 }),
    traitorAt: 3, // (FAZ 11.9.2, kullanıcı) bu kadar emanet açan "Emanet Hırsızı" olur
    // (kullanıcı, 2026-12-05) Emaneti bekleyen kişiler: hedefe varınca (geçerken de) yürüyüş durur, onunla konuşulur.
    // Diyaloglar locations.json > etkilesimler > rica_<alıcı>_1 (teslim) ve rica_<alıcı>_yuz (açılmış emanet).
    recipients: Object.freeze(['demirci', 'ebe', 'asik', 'hanci', 'anne']),
    // (kullanıcı, 2026-12-05) Açılmış emaneti itiraf edip karşılığını vermemekte diretince sürtüşme: Güç sınaması.
    // Köy ve diğer yerler 3/5/7 (katmana göre), kasaba 7, Mibo 10, Çarşı ve Meydan 13 (hangi mahallenin zor olduğu VARSAYILAN).
    fight: Object.freeze({ village: Object.freeze({ 3: 3, 4: 5, 5: 7 }), town: 7, city: 10, cityHard: 13,
      hardDistricts: Object.freeze(['SS20', 'MEYDAN']) })
  }),
  // Mibo (kullanıcı, 2026-12-05): iç sokakta o tur −1 hareket. İç sokakta durunca şehir olayı (VARSAYILAN olasılık).
  // homeRest: Mimar Selim Bey'le yapılan evde (Mibo) dinlenince ek enerji (VARSAYILAN)
  // firstQuests: Mibo'ya ilk girişte bunlardan biri mutlaka çıkar (kullanıcı, 2026-12-06)
  city: Object.freeze({ innerSlow: 1, innerEventChance: 0.55, homeRest: 3,
    firstQuests: Object.freeze(['sehir_kayip_cocuk', 'sehir_galeri', 'sehir_hekim', 'sehir_mafya']) }),
  // Köy/kasaba karşılaşmaları (VARSAYILAN, 2026-12-05): yerleşimde yürüyüşü bitirince bu olasılıkla bir olay (her olay bir kez)
  encounters: Object.freeze({ settlementChance: 0.35 }),
  // Kartlardaki İtibar kayıpları hafifler (VARSAYILAN, 2026-12-05): bir kart en çok bu kadar İtibar götürür.
  // Mekân ve yol olayları bundan etkilenmez.
  cardItibarLossMax: 1,
  // Üzerinden geçilen özel kutular (kullanıcı onayladı, 2026-12-05; sayılar VARSAYILAN): kart açılmaz, küçük bir olay olabilir.
  // Yürüyüş başına en çok 1 olay; her geçilen özel kutu için bu olasılıkla.
  passing: Object.freeze({ chance: 0.25, maxPerWalk: 1 }),
  // Yolda karşılaşılan gezgin kişiler (VARSAYILAN): düz yol kutusunda yürüyüşü bitirince olasılık her kişi için ayrı (locations.json yolcular)
  // Yolcular arası takas (KESIN, 2026-12-05): aynı bölge, en çok 3 kutu; teklif verilir, karşı taraf kabul eder
  trade: Object.freeze({
    maxDistance: 3,
    // Tam Kurt yol arkadaşından eşya çalar (KESIN): her çalış 7 tur takası yasaklar, en çok 3 kez;
    // 3. çalıştan sonra "Yol Haydudu" laneti (VARSAYILAN: tüccar ve takas yok, hareket zarı −1, kalıcı)
    theft: Object.freeze({ banTurns: 7, maxThefts: 3, curseMovePenalty: 1 }),
    resources: Object.freeze(['Bilgi', 'İtibar', 'İrade', 'Güç']) // takaslanabilen kaynaklar (yönelim ve Tüccar Dostluğu değil)
  }),
  fog: Object.freeze({
    previewTiles: 0, // map.json'daki FOG_PREVIEW_TILES; 0 = önizleme yok
    // (kullanıcı, 2026-12-05, üçüncü düzeltme) Yol yürüdükçe açılır: tam önündeki 1 kutu net, sonraki 2 kutu
    // (kavşağı geçse de) yarı saydam (yalnız çizim, sis kaydı değişmez). Harita +1, Mum +1, Gaz Lambası +2 net kutu;
    // El Feneri girdiğin yolu sonuna kadar açar.
    roadWindow: 1,
    ghostTiles: 2,
    sharedAlignment: 'Alageyik' // iki yolcunun da baskın yönelimi buysa açılan sis ortaktır (map.json)
  }),

  // Harita çizimi (FAZ 4): map.json koordinatları bu ölçekle büyütülür; yollar hafif kavisle çizilir
  map: Object.freeze({
    backAllowed: true, // (kullanıcı, 2026-12-05) kavşakta geldiğin yola dönmek ve yolda geri dönmek serbest
    worldScale: 2.4,   // 1650x2240 -> 3960x5376 dünya birimi: kutular arasında yürünecek mesafe olsun
    margin: 160,
    tileSize: 14,
    curve: 0.12,       // yol kavisi (yol uzunluğuna oran)
    wiggle: 0.07,      // yol boyunca kıvrımların genliği (yol uzunluğuna oran, en çok wiggleMax)
    wiggleMax: 150,
    zigzag: 0.32,      // zikzaklı yolların (Uçurum Tepeleri) U genliği, yol uzunluğuna oran
    zoom: Object.freeze({ min: 0.15, max: 3, follow: 1.3 })
  }),

  // Yürüyüş animasyonu: bir kutu kaç ms sürer (ayardaki animasyon hızına göre)
  movement: Object.freeze({
    stepMs: Object.freeze({ yavas: 650, normal: 420, hizli: 200 })
  }),

  // Karakter gelişimi (FAZ 7). Kaynakların ağırlığı: yerleşimlere İtibar, dağa İrade gerekir (kullanıcı fikri, sayılar VARSAYILAN)
  character: Object.freeze({
    entryReputation: Object.freeze({ village: 3, town: 5, bigtown: 5 }), // köy / kasaba / Mibo (şehre dışarıdan giriş; sokaklarda kapı yok)
    mountainWill: 4,                                                     // dağ geçidine girmek için en az İrade
    // Enerji (KESIN, kullanıcı 2026-12-05: 10'dan başlar, yürünen her tur -1, zar 0 ise düşmez, 0'da zorunlu dinlenme,
    // dinlenmek +3; yerleşime girmek -1). VARSAYILAN: dağ yolunda yürünen tur ek -1, enerji 2 ve altı "yorgun": hareket -1.
    energy: Object.freeze({
      // Enerji 20 (KESIN: kullanıcı 10'dan yükseltti, sayıyı Claude seçti). Dinlenme +5, 4 ve altı yorgun
      start: 20, max: 20, perMoveTurn: 1, settlementEntry: 1, mountainExtra: 1, restGain: 5, tiredAt: 4, tiredPenalty: 1
    }),
    // VARSAYILAN: kaynakların ağırlığı — Güç 8+ bohçaya +2 taşır; Bilgi 5+ kavşakta sisli yolların ilk 1, 10+ ilk 2 kutusunu görür
    strength: Object.freeze({ carryAt: 8, carryBonus: 2 }),
    knowledge: Object.freeze([{ min: 10, tiles: 2 }, { min: 5, tiles: 1 }])
  }),

  // Gözetlenme ve Gizem Manevi Yükleri (VARSAYILAN, kullanıcı onayı 2026-12-05)
  //   Gözetlenme: Karşılaşma (1) ve Tüccar (9) kartlarında gizli seçenek +1 bedel (bedeli Eşya ise +1 Eşya, yoksa 1 İrade).
  //               Zar atmadan "iz kaybettir": sonraki harekete −1, yük kalkar. 5.6 Fısıldayan Kuyu / 5.7 Sis Perdesi kaldırır.
  //   Gizem: Bilinmeyenler (5) dışındaki kartlarda "bölge görünür olur" etkisi 1 Bilgi ister (yoksa açılmaz).
  //          Bilinmeyenler kartında "Z: sırrı çöz" (1 Bilgi) yükü kaldırır.
  burdens: Object.freeze({
    watchedDecks: Object.freeze([1, 9]),
    watchedTrailCost: 1,
    watchedClearCards: Object.freeze(['5.6', '5.7']),
    mysteryFreeDeck: 5,
    mysteryRevealCost: 1,
    mysterySolveCost: 1
  }),

  // Durulan kutunun kartı (KESIN: şans/tüccar/yönelim). Yönelimde baskın olanın destesi; eşitse oyuncu seçer.
  boxDecks: Object.freeze({ sans: 8, tuccar: 9, Alageyik: 6, Kurt: 7 }),

  // Oyun modları (KESIN, 2026-12-05): tek cihazda sırayla oynanır.
  //   Tek: bir Budala. Çift: iki Budala hep yan yana yürür (together); her tur biri önden gider:
  //   zarı o atar, yönü o seçer, kartlara o cevap verir. Kaynak, yönelim, bohça herkesin kendinin.
  //   Çok: yolcular ayrı yollara gidebilir; şimdilik 2 kişi (online ile 4'e çıkacak).
  modes: Object.freeze({
    single: Object.freeze({ id: 'single', players: 1, enabled: true, together: false }),
    couple: Object.freeze({ id: 'couple', players: 2, enabled: true, together: true }),
    multi: Object.freeze({ id: 'multi', players: 2, maxPlayers: 4, enabled: true, together: false }) // 2–4 yolcu (FAZ 10, kullanıcı)
  }),

  // FAZ 11 görsel ödüller (Claude önerisi, kullanıcı "önerilerini uygula" dedi): yönelim 16'da (Korkulan/Arınmış)
  // Alageyik ya da Kurt uzaktan eşlik eder, 25'te (tam) yanında yürür. Yalnız görsel: kaynak vermez, kural değiştirmez.
  // (kullanıcı, 2026-12-06) Yüksek Geçit'te her zaman bir garnizon: geldiğin yol dışındaki çıkışlar için belge ister.
  // Belge: Geçit Belgesi ya da Kasaba Mührü (Claude önerisi; kullanıcı "önerilerini uygula" dedi). Kaçış bir kerelik.
  // (FAZ 11.5, kullanıcı onayı) Kart hafızası: yolcunun son çektiği bu kadar kart yeniden çekilmez
  cards: Object.freeze({ memory: 8 }),
  // (FAZ 11.9) Gazinin tüfeği: bu çete konuşmaları ve kartları tüfeği görünce yolu kesmez
  bandits: Object.freeze({ interactions: Object.freeze(['kapkac', 'kasaba_cete']), cards: Object.freeze(['3.10']), scared: 'tufek_korku' }),
  homeRoad: 'D', // (FAZ 11.9) eve dönen yolcu için iki yönlü olan ev yolu (belgede START -> D15 tek yönlü)
  // (FAZ 11.5) Yol olayları: düz kutuda yürüyüşü bitirince bu olasılıkla yolun (görülmemiş) bir konuşması açılır (VARSAYILAN)
  roads: Object.freeze({ eventChance: 0.35 }),
  // (FAZ 11.5) Kart bölge etiketleri için özel yerler (A2)
  cardPlaces: Object.freeze({
    kanyon: Object.freeze({ roads: ['RRSU'], nodes: ['RRSS12'] }),
    deniz: Object.freeze({ roads: ['LLLL', 'LLL'], nodes: ['LLL20', 'LLLL25#', 'L10'] })
  }),
  garrison: Object.freeze({ node: 'RRSD12', documents: Object.freeze(['gecit_belgesi', 'muhur']), escapeFlag: 'garnizon_kacis' }),
  visual: Object.freeze({ spiritFar: 16, spiritNear: 25, sparkleMs: 900 }),

  // Oyuncu görünümü: sıraya göre giysi rengi; ad boş bırakılırsa "Budala 1" gibi
  players: Object.freeze({
    maxNameLength: 16,
    colors: ['#c8553d', '#3d7cc8', '#5f9e4a', '#b08a2e']
  }),

  // Açılış: BUDALA ekranı, sonra varsa özel fotoğraf (assets/acilis.jpg). Dosya yoksa atlanır.
  // (FAZ 11.9.1) Kullanıcının kapak resmi (assets/kapak.jpg, "Budala: Bitmeyen Yolculuk") özel fotoğraf yoksa gösterilir;
  // ana menünün arka planı da odur. Özel fotoğraf (acilis.*) yayına konmaz, kapak konur.
  // (FAZ 11.9.2, kullanıcı) Mini oyunlar: kazanana küçük keyif (VARSAYILAN); görevini bitirdiğin tanıdıklar (Ozan'dan öğrenince)
  miniGames: Object.freeze({
    winReward: Object.freeze([{ kaynak: 'İrade', delta: 1 }]),
    npcs: Object.freeze([
      { yer: 'LLL20', bayrak: 'sile_tamam' }, { yer: 'RRR12', bayrak: 'yigit_tamam' }, { yer: 'KÖPRÜ_NODE', bayrak: 'rifat_kavustu' },
      { yer: 'L10', bayrak: 'fener_yandi' }, { yer: 'LLLL25#', konustu: 'liman_varis' }, { yer: 'RRRR25#', konustu: 'zirve_varis' }
    ])
  }),
  // (FAZ 12, kullanıcı) Künye: ana menünün altında ve Ayarlar > Hakkında'da
  credits: Object.freeze({ designer: 'M. Bora Dalçık', github: 'https://github.com/muammerbora' }),
  // Geliştirici kontrolü yalnız bilgisayarda görünür (yayındaki sitede gizli; adrese ?gelistirici eklenirse açılır)
  isDevHost(loc = globalThis.location) {
    if (!loc) return true;
    return loc.protocol === 'file:' || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(loc.hostname) || /[?&]gelistirici\b/.test(loc.search ?? '');
  },
  splash: Object.freeze({
    photoPath: 'assets/acilis.jpg',
    coverPath: 'assets/kapak.jpg'
  }),

  // Ayarların varsayılanları (oyuncu değiştirince tarayıcıda saklanır)
  defaultSettings: Object.freeze({
    sound: true,
    musicVolume: 64,   // FAZ 11: Yolculuk Radyosu
    natureVolume: 45,  // Doğa sesleri
    sfxVolume: 80,     // Oyun efektleri
    radio: 'orman',    // 'orman' | 'han' | 'sessiz'
    radioTrack: '',     // (FAZ 11.9.1) Oyun Radyosu: çalan parça ('' = listenin ilki)
    radioShuffle: true, // karışık çal
    radioPaused: false,
    animationSpeed: 'normal', // 'yavas' | 'normal' | 'hizli'
    showSplashPhoto: true,
    graphics: 'oto'   // (FAZ 12) harita çözünürlüğü: 'dusuk' | 'oto' | 'yuksek'
  }),
  // (FAZ 12) Haritanın çizildiği ekran ölçeği üst sınırı. Zayıf telefonda 'dusuk' akıcılığı artırır.
  graphics: Object.freeze({ dusuk: 1, oto: 2, yuksek: 4 })
});
