// BUDALA — Giriş noktası
// Parçaları birbirine bağlar (bileşim kökü). Kural yazmaz; sadece "kim kimi kullanacak" burada belirlenir.

import { AlignmentOptions } from './cards/AlignmentOptions.js';
import { DataLoader } from './data/DataLoader.js';
import { Texts } from './core/Texts.js';
import { GameConfig } from './core/GameConfig.js';
import { SettingsStore } from './core/SettingsStore.js';
import { DiceService } from './core/DiceService.js';
import { DevTools, DevDice } from './dev/DevTools.js';
import { MapGraph } from './map/MapGraph.js';
import { MapValidator } from './map/MapValidator.js';
import { createCardSystem } from './cards/index.js';
import { ScreenManager } from './ui/ScreenManager.js';
import { SplashScreen } from './ui/screens/SplashScreen.js';
import { PhotoScreen } from './ui/screens/PhotoScreen.js';
import { MainMenuScreen } from './ui/screens/MainMenuScreen.js';
import { ModeSelectScreen } from './ui/screens/ModeSelectScreen.js';
import { SettingsScreen } from './ui/screens/SettingsScreen.js';
import { PlayerSetupScreen } from './ui/screens/PlayerSetupScreen.js';
import { GameScreen } from './ui/screens/GameScreen.js';
import { DiagnosticScreen } from './ui/DiagnosticScreen.js';
import { SavedGamesScreen } from './ui/screens/SavedGamesScreen.js';
import { OnlineScreen } from './ui/screens/OnlineScreen.js';
import { LocalRoomStore } from './net/RoomStore.js';
import { FirebaseRoomStore } from './net/FirebaseRoomStore.js';
import { AudioManager } from './audio/AudioManager.js';
import { SaveRepository } from './save/SaveRepository.js';
import { CardRequirements } from './rules/CardRequirements.js';
import { ItemCatalog } from './items/ItemCatalog.js';
import { registerPwa } from './core/Pwa.js';

async function start() {
  const root = document.getElementById('app');
  try {
    const { map, cards, texts, requirements, items, alignmentOptions, locations } = await DataLoader.forBrowser('./data/').loadAll();
    ItemCatalog.install(items);
    AlignmentOptions.install(alignmentOptions);

    const graph = new MapGraph(map);
    const report = MapValidator.validate(graph, map);
    if (!report.ok) console.warn('Harita hataları:', report.errors);
    const { deckManager, effectProcessor } = createCardSystem(cards);

    const router = new ScreenManager(root);
    // Ses (FAZ 11): tarayıcı ilk dokunuş/tuştan önce ses çalmaz; ilk etkileşimde açılır
    const settings = SettingsStore.forBrowser(GameConfig.defaultSettings);
    let soundFiles = {};
    try { soundFiles = await (await fetch('./data/sesler.json')).json(); } catch { soundFiles = {}; }
    const audio = new AudioManager(settings, soundFiles);
    const unlock = () => audio.unlock();
    document.addEventListener('pointerdown', unlock, { once: false, passive: true });
    document.addEventListener('keydown', unlock, { once: false });

    // Bütün ekranların paylaştığı bağımlılıklar
    const devTools = DevTools.forBrowser(); // geliştirici hileleri (kodla açılır)
    const context = {
      texts: new Texts(texts, { stripKeys: Boolean(globalThis.matchMedia?.('(hover: none) and (pointer: coarse)').matches) }),
      settings,
      audio,
      dev: devTools,
      dice: new DevDice(new DiceService(), devTools),
      saves: SaveRepository.forBrowser(),
      newId: () => (crypto.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`),
      graph,
      report,
      deckManager,
      effectProcessor,
      requirements: new CardRequirements(requirements),
      horses: items.atlar ?? [],
      locations,
      // Çevrimiçi oda deposu (FAZ 10): data/firebase.json doluysa Firebase (gerçek internet), boşsa aynı tarayıcının
      // sekmeleri arası deneme. Firebase yalnız Çevrimiçi Oda açılınca yüklenir; tek kişilik oyun internete bağlanmaz.
      netStore: null,
      netOnline: false,
      async getNetStore() {
        if (this.netStore) return this.netStore;
        let config = null;
        try { config = await (await fetch('./data/firebase.json', { cache: 'no-store' })).json(); } catch { config = null; }
        if (config?.databaseURL && config?.apiKey) {
          this.netStore = await FirebaseRoomStore.connect(config);
          this.netOnline = true;
        } else if (typeof BroadcastChannel !== 'undefined') {
          this.netStore = new LocalRoomStore();
        }
        return this.netStore;
      },
      router
    };

    router
      .register('splash', () => new SplashScreen(context))
      .register('photo', () => new PhotoScreen(context))
      .register('menu', () => new MainMenuScreen(context))
      .register('mode', () => new ModeSelectScreen(context))
      .register('settings', () => new SettingsScreen(context))
      .register('setup', () => new PlayerSetupScreen(context))
      .register('game', () => new GameScreen(context))
      .register('saves', () => new SavedGamesScreen(context))
      .register('diagnostic', () => new DiagnosticScreen(context))
      .register('online', () => new OnlineScreen(context));

    // Davet bağlantısıyla gelindiyse (…?oda=KOD) doğrudan odaya
    const invite = new URLSearchParams(location.search).get('oda');
    if (invite) router.show('online', { code: invite });
    else router.show('splash');
  } catch (error) {
    console.error(error);
    const p = document.createElement('p');
    p.className = 'error';
    p.textContent = `Oyun açılamadı: ${error.message}`;
    root.replaceChildren(p);
  }
}

start().finally(() => registerPwa()); // FAZ 12: telefona kurulabilir, internetsiz açılır
