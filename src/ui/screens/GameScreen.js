// BUDALA — Oyun ekranı (FAZ 4: tam ekran harita)
// Harita bütün ekranı kaplar; zar, yön seçimi, yolcu çipleri ve kart penceresi haritanın üstünde durur.
// Tur: Boşluk = zar at → figür yürür (kavşakta 1-9 ile yön) → durulan kutunun kartı → kart zarı destesi → Enter = turu bitir.
// M = genel bakış, C = ortala, Esc = bilgi kartını kapat / ana menüye dönmek ister misin sorusu. Her adım otomatik kaydedilir.

import { MiniGamePanel } from '../components/MiniGamePanel.js';
import { QuestCompass } from '../../rules/QuestCompass.js';
import { Screen } from '../Screen.js';
import { el } from '../dom.js';
import { radioWidget } from '../components/RadioWidget.js';
import { spriteCanvas } from '../../render/CharacterSprites.js';
import { GameConfig } from '../../core/GameConfig.js';
import { GameEvents, GameEvent } from '../../core/GameEvents.js';
import { TurnManager } from '../../core/TurnManager.js';
import { GameState, TurnPhase } from '../../core/state/GameState.js';
import { AutoSaver } from '../../save/AutoSaver.js';
import { CardFlow } from '../../rules/CardFlow.js';
import { CardEffectApplier } from '../../rules/CardEffectApplier.js';
import { FogOfWar } from '../../rules/FogOfWar.js';
import { MovementEngine, MoveStatus, LockReason } from '../../rules/MovementEngine.js';
import { MapEffects } from '../../rules/MapEffects.js';
import { TurnFlow } from '../../rules/TurnFlow.js';
import { MapLayout } from '../../map/MapLayout.js';
import { MapRenderer } from '../../render/MapRenderer.js';
import { CardPanel } from '../components/CardPanel.js';
import { MapView } from '../components/MapView.js';
import { playerPanel, alignmentBar, energyBar, bagIcon, bundleGrid } from '../components/PlayerInfo.js';
import { InventoryPanel } from '../components/InventoryPanel.js';
import { ShopPanel } from '../components/ShopPanel.js';
import { MerchantTrade } from '../../rules/MerchantTrade.js';
import { TownShop } from '../../rules/TownShop.js';
import { PlayerTrade } from '../../rules/PlayerTrade.js';
import { Quests } from '../../rules/Quests.js';
import { Wishes } from '../../rules/Wishes.js';
import { Achievements } from '../../rules/Achievements.js';
import { JournalPanel } from '../components/JournalPanel.js';
import { Inventory } from '../../rules/Inventory.js';
import { ItemCatalog } from '../../items/ItemCatalog.js';
import { Character } from '../../rules/Character.js';
import { Energy } from '../../rules/Energy.js';
import { Errands } from '../../rules/Errands.js';
import { Terrain } from '../../audio/Terrain.js';
import { Atmosphere } from '../../rules/Atmosphere.js';
import { soundPanel } from '../components/SoundPanel.js';
import { AlignmentPerks } from '../../rules/AlignmentPerks.js';
import { BurdenEffects } from '../../rules/BurdenEffects.js';
import { LocationEvents } from '../../rules/LocationEvents.js';
import { LocationPanel } from '../components/LocationPanel.js';

const ROLL_DURATION_MS = Object.freeze({ yavas: 900, normal: 500, hizli: 150 });
const TOAST_MS = 4500;

export class GameScreen extends Screen {
  usesArrowKeys = true;
  #state;
  #turns;
  #cards;
  #flow;
  #movement;
  #cardPanel;
  #bundlePanel;
  #journal;
  #shopPanel;
  #map;
  #autoSaver;
  #rolling = false;
  #timer = null;
  #toastTimer = null;
  #infoIndex = null; // bilgi kartı açık olan yolcu
  #topObserver = null;
  #miniGame = null;
  #lastStats = null;  // uçan sayılar için son görülen değerler
  #lastPerks = null;  // yönelim eşiklerinden açık olanlar
  #bagOpen = false;   // bilgi kartında bohça kareleri açık mı
  #events = null;
  #devOpen = false;   // geliştirici hile paneli
  #devTarget = null;
  #devTurn = null;   // panelin en son kimin sırasında çizildiği
  #net = null;       // çevrimiçi oturum (FAZ 10); yoksa yerel oyun
  #wrap = null;
  #locPanel = null;   // mekân etkileşimi penceresi
  #offBurden = null;
  #confirmOpen = false; // "ana menüye dön?" sorusu açık mı
  #ui = {};

  mount(root, { state, online = null }) {
    this.#state = state;
    this.#net = online;
    const graph = this.context.graph;
    const events = new GameEvents();
    this.#events = events;
    const fog = new FogOfWar(graph);
    this.#turns = new TurnManager(this.context.dice, events);
    this.#movement = new MovementEngine(graph, fog);
    const applier = new CardEffectApplier();
    const mapEffects = new MapEffects(graph, fog);
    const merchant = new MerchantTrade(graph);
    const locations = new LocationEvents(graph, this.context.locations, Math.random, applier);
    this.#cards = new CardFlow({
      story: locations,
      deckManager: this.context.deckManager,
      graph,
      applier,
      requirements: this.context.requirements,
      events,
      merchant
    });
    this.#flow = new TurnFlow({
      locations,
      turns: this.#turns,
      movement: this.#movement,
      cards: this.#cards,
      mapEffects,
      graph,
      events,
      inventory: new Inventory({ graph, applier, mapEffects, movement: this.#movement }),
      shop: new TownShop(graph, merchant, this.context.horses ?? []),
      trade: new PlayerTrade(graph)
    });
    this.#autoSaver = new AutoSaver(events, this.context.saves, (result) => this.#showSaveResult(result));
    // Manevi Yük işleyince figürün üstünde yazsın ("Huzursuzluk: dinlenme −1")
    this.#offBurden = BurdenEffects.onTrigger((index, name, text) => this.#map?.float(index, `${name}: ${text}`, '#c9a0dc'));
    events.on(GameEvent.TURN_ENDED, () => {
      this.#map.recenter();
      this.#render();
    });

    const wrap = el('div', 'game-full');
    this.#wrap = wrap;

    // Harita
    const mapLayer = el('div', 'map-layer');
    this.context.mapLayout ??= new MapLayout(graph);
    const layout = this.context.mapLayout;
    this.#map = new MapView(mapLayer, {
      graph,
      layout,
      renderer: new MapRenderer(graph, layout),
      pixelRatio: () => GameConfig.graphics[this.context.settings.get('graphics')] ?? GameConfig.graphics.oto,
      stepMs: () => GameConfig.movement.stepMs[this.context.settings.get('animationSpeed')] ?? GameConfig.movement.stepMs.normal,
      onFigureClick: (index) => this.#openInfo(index),
      onExitClick: (code) => this.#chooseExit(code),
      onIdle: () => this.#render(),
      onStep: (index, pointId) => {
        // Adım sesi: yalnız sırası gelenin figürü (çiftte iki kez çalmasın), zemine göre
        if (index === this.#state.currentPlayerIndex) this.context.audio?.play('adim', { zemin: Terrain.ground(graph, pointId) });
      }
    });
    // Efektler (FAZ 11)
    const audio = this.context.audio;
    events.on(GameEvent.DICE_ROLLED, () => audio?.play('zar'));
    events.on(GameEvent.CARD_DRAWN, () => audio?.play('kart'));
    events.on(GameEvent.CARD_RESOLVED, () => audio?.play('sonuc'));   // kart seçildikten sonra küçük ses
    events.on(GameEvent.CARD_FINISHED, () => audio?.play('sayfa'));

    // Üst çubuk
    const top = el('header', 'hud hud-top');
    this.#ui.turn = el('span', 'turn');
    this.#ui.place = el('span', 'place muted');
    this.#ui.saved = el('span', 'saved muted');
    const tools = el('div', 'hud-tools');
    this.#ui.overviewBtn = this.#smallButton(this.t('harita.genel_bakis'), () => this.#toggleOverview());
    this.#ui.shopBtn = this.#smallButton(this.t('dukkan.ac'), () => this.#toggleShop());
    // (FAZ 11.9, kullanıcı) Yolculuk bir yere varınca kendiliğinden bitmez; buradan bitirilir (tur sonunda)
    this.#ui.journeyBtn = this.#smallButton(this.t('bitis.dugme'), () => this.#toggleEndJourney());
    this.#ui.journeyBtn.classList.add('end-journey-btn');
    tools.append(
      this.#ui.journeyBtn,
      this.#smallButton(this.t('ses.dugme'), () => this.#toggleSound()),
      this.#ui.shopBtn,
      this.#smallButton(this.t('bohca.ac'), () => this.#toggleBundle()),
      // (FAZ 11.9.2, kullanıcı) Eşinle mini oyun: çift/çok kişide aynı cihazda (çevrimiçide şimdilik yok)
      ...(this.#state.players.length > 1 && !this.#net ? [this.#smallButton(this.t('minioyun.dugme'), () => this.#miniGame.show(this.#state, this.context.graph))] : []),
      this.#smallButton(this.t('defter.ac'), () => this.#toggleJournal()),
      this.#ui.overviewBtn,
      this.#smallButton(this.t('harita.ortala'), () => this.#map.recenter()),
      ...(this.context.dev?.enabled ? [this.#smallButton(this.t('hile.dugme'), () => this.#toggleDev())] : []),
      this.#smallButton(this.t('oyun.ana_menu'), () => this.#askMenu())
    );
    // (FAZ 12, telefon) Dar ekranda araç düğmeleri "☰" menüsünün içinde; bir düğmeye basınca menü kapanır
    const menuToggle = el('button', 'choice hud-menu-toggle', '☰');
    menuToggle.title = this.t('oyun.menu_dugme');
    menuToggle.addEventListener('click', () => top.classList.toggle('tools-open'));
    tools.addEventListener('click', (e) => { if (e.target.closest('button')) top.classList.remove('tools-open'); });
    const titles = el('div', 'hud-titles');
    this.#ui.cityBadge = el('span', 'city-badge');
    this.#ui.cityBadge.hidden = true;
    this.#ui.heavyBadge = el('span', 'city-badge heavy-badge');
    this.#ui.heavyBadge.hidden = true;
    const badges = el('div', 'badge-row');
    badges.append(this.#ui.cityBadge, this.#ui.heavyBadge);
    this.#ui.netBar = el('span', 'net-bar small');
    this.#ui.netBar.hidden = !this.#net;
    this.#ui.effects = el('div', 'effects-row');
    this.#ui.effects.hidden = true;
    titles.append(this.#ui.turn, this.#ui.place, this.#ui.netBar, badges, this.#ui.effects);
    top.append(titles, this.#ui.saved, menuToggle, tools);
    // (FAZ 11.9.2) Üst çubuk (etkiler satırıyla) uzayınca yolcu kartı ve radyo altına insin, üst üste binmesin
    this.#topObserver = new ResizeObserver(() => document.documentElement.style.setProperty('--top-h', `${top.offsetTop + top.offsetHeight}px`));
    this.#topObserver.observe(top);

    // Zar paneli
    const action = el('section', 'hud hud-dice act-layer');
    const dice = el('div', 'dice-row');
    this.#ui.moveDie = el('div', 'die', '–');
    this.#ui.fateDie = el('div', 'die', '–');
    this.#ui.moveDie.style.background = GameConfig.dice.movement.color;
    this.#ui.fateDie.style.background = GameConfig.dice.fate.color;
    dice.append(this.#ui.moveDie, this.#ui.fateDie);
    const labels = el('div', 'dice-labels');
    labels.append(el('span', null, this.t('faz0.hareket')), el('span', null, this.t('faz0.kart_zari')));
    this.#ui.result = el('div', 'roll-result');
    this.#ui.fatePicker = el('div', 'fate-picker');
    const buttons = el('div', 'action-buttons');
    this.#ui.rollBtn = el('button', 'menu-btn primary', this.t('oyun.zar_at'));
    this.#ui.rollBtn.addEventListener('click', () => this.#roll());
    this.#ui.endBtn = el('button', 'menu-btn primary', this.t('oyun.turu_bitir'));
    this.#ui.endBtn.addEventListener('click', () => this.#endTurn());
    buttons.append(this.#ui.rollBtn, this.#ui.endBtn);
    // Dinlen: zar atmadan yerinde kal (+3 Enerji). Enerji bitince zorunlu.
    this.#ui.restRow = el('div', 'rest-row');
    this.#ui.restNote = el('span', 'small muted', this.t('dinlen.baslik'));
    this.#ui.restBtn = el('button', 'choice', this.t('dinlen.dugme', { n: GameConfig.character.energy.restGain }));
    this.#ui.restBtn.title = this.t('dinlen.aciklama');
    this.#ui.restBtn.addEventListener('click', () => this.#rest());
    // Gözetlenme Manevi Yükü: zar atmadan iz kaybettir
    const trailCost = GameConfig.burdens.watchedTrailCost;
    this.#ui.trailBtn = el('button', 'choice', this.t('dinlen.iz_kaybettir', { n: trailCost }));
    this.#ui.trailBtn.title = this.t('dinlen.iz_aciklama', { n: trailCost });
    this.#ui.trailBtn.addEventListener('click', () => this.#loseTrail());
    // Yolun ortasında geri dön (zar atmadan önce)
    this.#ui.backBtn = el('button', 'choice', this.t('harita.geri_don'));
    this.#ui.backBtn.title = this.t('harita.geri_don_aciklama');
    this.#ui.backBtn.addEventListener('click', () => this.#turnAround());
    this.#ui.restRow.append(this.#ui.restNote, this.#ui.restBtn, this.#ui.trailBtn, this.#ui.backBtn);
    const diceCol = el('div', 'dice-col');
    diceCol.append(dice, labels);
    const infoCol = el('div', 'info-col');
    infoCol.append(this.#ui.result, this.#ui.fatePicker, buttons, this.#ui.restRow);
    action.append(diceCol, infoCol);

    // Yön / eşya / deste soruları
    this.#ui.prompt = el('section', 'hud hud-prompt act-layer');

    // Yolcu çipleri (tıklayınca bilgi kartı)
    this.#ui.players = el('aside', 'hud hud-players');

    // Kısa bildirim (ışınlanma, bölge açıldı, yolculuk bitti...)
    this.#ui.toast = el('div', 'hud-toast');
    this.#ui.toast.hidden = true;

    // Kart penceresi ve bilgi kartı
    this.#ui.cardLayer = el('div', 'card-overlay act-layer');
    this.#ui.cardLayer.hidden = true;
    this.#cardPanel = new CardPanel(this.#ui.cardLayer, this.#cards, this.context.texts,
      () => this.#render(), () => this.#cardFinished());
    this.#ui.locLayer = el('div', 'card-overlay act-layer scene-layer');
    this.#ui.locLayer.hidden = true;
    this.#locPanel = new LocationPanel(this.#ui.locLayer, this.#flow, (k, v) => this.t(k, v), ({ moved, bitti }) => {
      if (moved) { for (const p of this.#state.players) this.#map.snap(p.index); this.#map.recenter(); }
      // (FAZ 11.5) Bitiş sahnesinde ya da evde yolculuk bitti: konuşma kapanınca son ve portre gösterilir
      if (bitti !== undefined && bitti !== null) this.#pendingFinish = bitti;
      if (this.#pendingFinish !== null && !this.#state.locationVisit) { const i = this.#pendingFinish; this.#pendingFinish = null; this.#announceFinish(i); }
      this.#render();
    }, { audio: this.context.audio, speed: () => this.context.settings.get('animationSpeed') });
    this.#ui.infoLayer = el('div', 'card-overlay info-overlay');
    this.#ui.infoLayer.hidden = true;
    this.#ui.infoLayer.addEventListener('click', (e) => {
      if (e.target === this.#ui.infoLayer) this.#closeInfo();
    });

    // Bohça penceresi
    this.#ui.bundleLayer = el('div', 'card-overlay bundle-overlay act-layer');
    this.#ui.bundleLayer.hidden = true;
    this.#ui.bundleLayer.addEventListener('click', (e) => {
      if (e.target === this.#ui.bundleLayer) this.#toggleBundle();
    });
    this.#bundlePanel = new InventoryPanel(this.#ui.bundleLayer, this.#flow, (k, v) => this.t(k, v), {
      onChange: () => this.#render(),
      onToast: (text, effects) => {
        this.#toast(text);
        if (effects?.length) this.#showEffects(effects, text);
      }
    });

    // Yolculuk Defteri (FAZ 8)
    this.#ui.journalLayer = el('div', 'card-overlay bundle-overlay');
    this.#ui.journalLayer.hidden = true;
    this.#ui.journalLayer.addEventListener('click', (e) => {
      if (e.target === this.#ui.journalLayer) { this.#journal.hide(); this.#render(); }
    });
    this.#journal = new JournalPanel(this.#ui.journalLayer, (k, v) => this.t(k, v),
      { graph: this.context.graph, data: this.context.locations });

    // Kasaba tüccarı penceresi
    this.#ui.shopLayer = el('div', 'card-overlay bundle-overlay act-layer');
    this.#ui.shopLayer.hidden = true;
    this.#ui.shopLayer.addEventListener('click', (e) => {
      if (e.target === this.#ui.shopLayer) this.#toggleShop();
    });
    this.#shopPanel = new ShopPanel(this.#ui.shopLayer, this.#flow, graph, (k, v) => this.t(k, v), {
      onChange: () => this.#render(),
      onToast: (text) => this.#toast(text),
      audio: this.context.audio
    });

    // Ana menüye dönüş sorusu
    this.#ui.confirmLayer = el('div', 'card-overlay confirm-overlay');
    this.#ui.confirmLayer.hidden = true;
    const confirmBox = el('div', 'confirm-box');
    const yes = el('button', 'menu-btn primary', this.t('oyun.menu_evet'));
    yes.addEventListener('click', () => this.context.router.show('menu'));
    const no = el('button', 'menu-btn', this.t('oyun.menu_hayir'));
    no.addEventListener('click', () => this.#closeMenuQuestion());
    const row = el('div', 'action-buttons');
    row.append(yes, no);
    confirmBox.append(el('p', 'prompt-title', this.t('oyun.menu_soru')), el('p', 'muted small', this.t('oyun.menu_kayit')), row);
    this.#ui.confirmLayer.append(confirmBox);
    this.#ui.confirmYes = yes;

    this.#ui.soundLayer = el('div', 'card-overlay bundle-overlay');
    this.#ui.soundLayer.hidden = true;
    this.#ui.endLayer = el('div', 'card-overlay bundle-overlay');
    this.#ui.endLayer.hidden = true;
    this.#ui.miniLayer = el('div', 'card-overlay bundle-overlay');
    this.#miniGame = new MiniGamePanel(this.#ui.miniLayer, (k, v) => this.t(k, v), { audio: this.context.audio });
    this.#ui.endLayer.addEventListener('click', (e) => { if (e.target === this.#ui.endLayer) this.#toggleEndJourney(); });
    this.#ui.devLayer = el('div', 'dev-panel');
    this.#ui.devLayer.hidden = true;
    wrap.append(mapLayer, top, action, this.#ui.prompt, this.#ui.players, this.#ui.toast, this.#ui.cardLayer, this.#ui.locLayer, this.#ui.infoLayer, this.#ui.bundleLayer, this.#ui.journalLayer, this.#ui.shopLayer, this.#ui.confirmLayer, this.#ui.soundLayer, this.#ui.endLayer, this.#ui.miniLayer, this.#ui.devLayer);
    // (FAZ 11.9.1) Solda Oyun Radyosu
    const radio = radioWidget((k, v) => this.t(k, v), this.context.audio, { compact: true });
    radio.classList.add('hud', 'game-radio');
    wrap.append(radio);
    root.append(wrap);

    // Çevrimiçi: sırası gelenin hamlesi odaya yazılır, başkasının hamlesi buraya gelir
    if (this.#net) {
      this.#net.attachGame({ events, getState: () => this.#state, apply: (json) => this.#applyRemote(json) });
      this.#net.onChange(() => this.#renderNetBar());
    }
    // Kayıttan açıldıysa yarım kalan adımları tamamla (çevrimiçide yalnız sırası gelen tamamlar; ötekiler değiştirmez)
    if (!this.#net || this.#net.canAct(this.#state)) {
      const { effects } = this.#flow.resume(this.#state);
      this.#showEffects(effects);
    }
    this.#map.setState(this.#state, []);
    this.#render();
  }

  unmount() {
    this.#topObserver?.disconnect();
    this.#net?.stop();
    this.#offBurden?.();
    clearInterval(this.#timer);
    clearTimeout(this.#toastTimer);
    this.#autoSaver?.stop();
    this.#map?.destroy();
  }

  onKey(event) {
    if (this.#confirmOpen) {
      if (event.key === 'Enter') {
        event.preventDefault();
        this.context.router.show('menu');
      } else if (event.key === 'Escape') {
        event.preventDefault();
        this.#closeMenuQuestion();
      }
      return;
    }
    if (!this.#ui.soundLayer.hidden) {
      if (event.key === 'Escape' || event.key === 'Enter') { event.preventDefault(); this.#toggleSound(); }
      return;
    }
    if (this.#infoIndex !== null) {
      if (event.key === 'Escape' || event.key === 'Enter') {
        event.preventDefault();
        this.#closeInfo();
      }
      return;
    }
    if (this.#shopPanel.open) {
      if (event.key === 'Escape' || event.key.toLowerCase() === 't') {
        event.preventDefault();
        this.#toggleShop();
      }
      return;
    }
    if (this.#journal.open) {
      if (event.key === 'Escape' || event.key.toLowerCase() === 'y' || event.key === 'Enter') {
        event.preventDefault();
        this.#toggleJournal();
      }
      return;
    }
    if (this.#bundlePanel.open) {
      if (event.key === 'Escape' || event.key.toLowerCase() === 'b') {
        event.preventDefault();
        this.#toggleBundle();
      }
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      this.#askMenu();
      return;
    }
    if (!this.#myTurn()) {
      const k = event.key.toLowerCase();
      if (k === 'y') this.#toggleJournal();
      else if (k === 'm') this.#toggleOverview();
      else if (k === 'c') this.#map.recenter();
      else if (k === 'b') this.#toggleBundle();
      return;
    }
    // (hata, kullanıcı 2026-12-06) Kart ya da konuşma açıkken harf tuşları seçenek içindir: B bohçayı, T tezgâhı açmasın
    const dialogOpen = Boolean(this.#state.activeCard || this.#state.locationVisit);
    if (event.key.toLowerCase() === 't' && this.#flow.shop.available(this.#state) && !dialogOpen && !this.#map.busy) {
      this.#toggleShop();
      return;
    }
    if (event.key.toLowerCase() === 'b' && !dialogOpen) {
      this.#toggleBundle();
      return;
    }
    if (this.#state.activeCard && !this.#map.busy) {
      if (this.#cardPanel.handleKey(this.#state, event)) event.preventDefault();
      return;
    }
    if (this.#state.locationVisit && !this.#map.busy) {
      if (this.#locPanel.handleKey(this.#state, event)) event.preventDefault();
      return;
    }
    const key = event.key.toLowerCase();
    if (key === 'y') return this.#toggleJournal();
    if (key === 'h' && this.context.dev?.enabled) return this.#toggleDev();
    if (key === 'm') return this.#toggleOverview();
    if (key === 'c') return this.#map.recenter();
    if (this.#map.busy) return;

    const move = this.#state.move;
    if (key === 'r' && this.#turns.canRoll(this.#state) && !this.#rolling) {
      this.#rest();
      return;
    }
    if (key === 'g' && this.#flow.canTurnAround(this.#state)) {
      this.#turnAround(); // G: yolun ortasında geri dön
      return;
    }
    if (move?.status === MoveStatus.CHOOSE_EXIT && key === 'd') {
      this.#stopHere();
      return;
    }
    if (move?.status === MoveStatus.CHOOSE_EXIT && /^[1-9]$/.test(event.key)) {
      const option = this.#movement.exitOptions(this.#state)[Number(event.key) - 1];
      if (option) this.#chooseExit(option.code);
      return;
    }
    if (this.#turns.awaitingFateChoice(this.#state) && /^[0-5]$/.test(event.key)) {
      this.#chooseFate(Number(event.key));
      return;
    }
    if (event.key === ' ' || event.code === 'Space') {
      event.preventDefault();
      if (this.#flow.mustRest(this.#state)) this.#rest(); // enerji bitti: Boşluk dinlendirir
      else this.#roll();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      this.#endTurn();
    } else if (event.key === 'Escape') {
      this.#askMenu();
    }
  }

  // Esc ya da "Ana menü": önce sorulur (Enter = evet, Esc = hayır). Oyun zaten kayıtlı.
  #askMenu() {
    this.#confirmOpen = true;
    this.#ui.confirmLayer.hidden = false;
    this.#ui.confirmYes.focus();
  }

  #closeMenuQuestion() {
    this.#confirmOpen = false;
    this.#ui.confirmLayer.hidden = true;
  }

  // ---------- eylemler ----------

  #roll() {
    if (!this.#myTurn()) return;
    if (this.#rolling || this.#map.busy || !this.#turns.canRoll(this.#state) || this.#flow.mustRest(this.#state)) return;
    this.#rolling = true;
    this.#render();
    const duration = ROLL_DURATION_MS[this.context.settings.get('animationSpeed')] ?? ROLL_DURATION_MS.normal;
    const faces = GameConfig.dice.movement.faces;
    const started = Date.now();
    this.#timer = setInterval(() => {
      this.#ui.moveDie.textContent = faces[Math.floor(Math.random() * faces.length)];
      this.#ui.fateDie.textContent = faces[Math.floor(Math.random() * faces.length)];
      if (Date.now() - started >= duration) {
        clearInterval(this.#timer);
        this.#rolling = false;
        const index = this.#state.currentPlayerIndex;
        const { walked } = this.#flow.roll(this.#state); // gerçek sonuç ve yürüyüş burada; hemen kaydedilir
        this.#animateParty(walked);
        this.#announceFinish(index);
        this.#render();
      }
    }, 70);
  }

  #chooseExit(code) {
    if (!this.#myTurn()) return;
    if (this.#map.busy || this.#state.move?.status !== MoveStatus.CHOOSE_EXIT) return;
    const option = this.#movement.exitOptions(this.#state).find((o) => o.code === code);
    if (!option || option.lock) return;
    const index = this.#state.currentPlayerIndex;
    const { walked } = this.#flow.chooseExit(this.#state, code);
    this.#animateParty(walked);
    this.#announceFinish(index);
    this.#render();
  }

  // Çift modda yanındaki de aynı yoldan yürür
  #animateParty(walked) {
    if (!this.#state.move) return;
    for (const member of this.#movement.party(this.#state)) this.#map.animate(member.index, walked);
  }

  #rest() {
    if (!this.#myTurn()) return;
    if (this.#rolling || this.#map.busy || !this.#turns.canRoll(this.#state)) return;
    this.#flow.rest(this.#state);
    this.#render();
  }

  #turnAround() {
    if (this.#rolling || this.#map.busy || !this.#flow.canTurnAround(this.#state)) return;
    this.#flow.turnAround(this.#state);
    this.#toast(this.t('harita.geri_dondu'));
    this.#render();
  }

  // Gözetlenme: sırası gelen (çiftte yanındaki de olabilir) izini kaybettirir
  #trailPlayer(state) {
    return state.players.find((p) => this.#flow.canLoseTrail(state, p.index)) ?? null;
  }

  #loseTrail() {
    if (this.#rolling || this.#map.busy) return;
    const player = this.#trailPlayer(this.#state);
    if (!player) return;
    this.#flow.loseTrail(this.#state, player.index);
    this.#toast(this.t('dinlen.iz_kalkti', { ad: player.name, n: GameConfig.burdens.watchedTrailCost }));
    this.#render();
  }

  // Kavşakta hareketi bitir (kalan adımlar kullanılmaz)
  #stopHere() {
    if (this.#map.busy || this.#state.move?.status !== MoveStatus.CHOOSE_EXIT) return;
    this.#flow.stopHere(this.#state);
    this.#render();
  }

  #dropAtNode(itemId, ownerIndex) {
    const { item, removed } = this.#flow.dropAtNode(this.#state, itemId, ownerIndex);
    this.#toast(this.t('harita.birakildi', { ad: item.name }) + (removed.length ? ` ${this.t('yuk.kalkti', { yuk: removed.join(', ') })}` : ''));
    this.#render();
  }

  #dropAtBridge(itemId) {
    const index = this.#state.currentPlayerIndex;
    const { item, walked } = this.#flow.dropAtBridge(this.#state, itemId);
    this.#toast(this.t('harita.kopruye_birakildi', { ad: item.name }));
    this.#animateParty(walked);
    this.#render();
  }

  #chooseFate(value) {
    this.#flow.chooseFate(this.#state, value);
    this.#render();
  }

  #endTurn() {
    if (!this.#myTurn()) return;
    if (this.#rolling || this.#map.busy || !this.#flow.canEndTurn(this.#state)) return;
    this.#flow.endTurn(this.#state);
  }

  #cardFinished() {
    const effects = this.#flow.cardFinished(this.#state);
    this.#showEffects(effects);
  }

  #toggleShop() {
    if (this.#shopPanel.open) this.#shopPanel.hide();
    else if (this.#flow.shop.available(this.#state)) this.#shopPanel.show(this.#state);
    this.#render();
  }

  // ---- Geliştirici hile paneli (yalnız kodla açılır) ----
  // Durum değişince çalan sesler: bölge ortamı, konuşma açıldı, görev değişti
  #cue = { visit: null, quests: null };
  #soundCues(state) {
    const audio = this.context.audio;
    if (!audio) return;
    audio.setBiome(Terrain.biome(this.context.graph, state.currentPlayer.position));
    const atmos = Atmosphere.of(this.context.graph, state.round, state.currentPlayer.position);
    this.#map.setAtmosphere(atmos);
    audio.setWeather?.(atmos.hava, atmos.siddet);
    const visit = state.locationVisit?.interactionId ?? null;
    if (visit && visit !== this.#cue.visit) audio.play('sayfa');
    this.#cue.visit = visit;
    // (FAZ 12, kullanıcı) görev başlayınca ve bitince ayrı ses; ara adımda eski kısa nağme
    const quests = state.players.map((p) => Object.entries(p.story?.gorevler ?? {}).map(([id, q]) => `${id}:${q.durum}:${q.adim}`).join(',')).join('|');
    if (this.#cue.quests !== null && quests !== this.#cue.quests) {
      const before = new Map(this.#cue.quests.split(/[|,]/).filter(Boolean).map((s) => { const [id, d] = s.split(':'); return [id, d]; }));
      const now = quests.split(/[|,]/).filter(Boolean).map((s) => s.split(':'));
      if (now.some(([id, d]) => d === 'bitti' && before.get(id) !== 'bitti')) audio.play('gorev_bitti');
      else if (now.some(([id, d]) => d === 'aktif' && before.get(id) !== 'aktif')) audio.play('gorev_basladi');
      else audio.play('gorev');
    }
    this.#cue.quests = quests;
  }

  // (kullanıcı, 2026-12-06) Sol üstte "Etkiler": o an hareketi ve görüşü etkileyen her şey; kalkınca listeden gider.
  // Şehir ve ağır bohça rozetleri de bu listenin parçası. Kural uygulamaz; yalnız gösterir.
  #renderEffects(player, { inCity, heavy }) {
    const box = this.#ui.effects;
    const list = [];
    const add = (text, kind) => list.push({ text, kind });
    if (player.story?.hiz) add(this.t('etki.hiz', { n: player.story.hiz }), 'pos');
    if (player.story?.flags?.emanet_hain) add(this.t('etki.emanet_hain'), 'neg');
    if (player.horse === 'isabel') add(this.t('etki.at_hiz', { n: GameConfig.horses.isabel.movementBonus }), 'pos');
    else if (player.horse) add(this.t(`etki.at_${player.horse}`), 'pos');
    const light = ItemCatalog.passiveOf(player, 'isik');
    if (light) add(this.t('etki.isik', { n: light }), 'pos');
    if (ItemCatalog.passiveOf(player, 'sis_tam')) add(this.t('etki.fener'), 'pos');
    // (FAZ 11.9, kullanıcı: "bazı eşyalar sırf var olmak için var gibi") bohçadaki eşyaların sürekli etkileri de görünsün
    const pas = (k) => ItemCatalog.passiveOf(player, k);
    if (pas('guc_sarti')) add(this.t('etki.guc_esya', { n: pas('guc_sarti') }), 'pos');
    if (pas('irade_sarti')) add(this.t('etki.irade_esya', { n: pas('irade_sarti') }), 'pos');
    if (pas('dusuk_zar')) add(this.t('etki.degnek'), 'pos');
    if (pas('ceza_azalt')) add(this.t('etki.carik'), 'pos');
    if (pas('dag_siniri')) add(this.t('etki.halat', { n: pas('dag_siniri') }), 'pos');
    if (pas('kasaba_itibar')) add(this.t('etki.kaval'), 'pos');
    if (pas('dinlenme_bilgi')) add(this.t('etki.nesne'), 'pos');
    if (player.bundle.hasItem('tufek')) add(this.t('etki.tufek'), 'pos');
    if (inCity) add(this.t('harita.sehir_ici_etiket', { n: GameConfig.city.innerSlow }), 'neg');
    if (heavy) add(this.t('bohca.agir_uyari', { yuk: player.bundle.load, kap: player.bundle.capacity }), 'neg');
    if (Energy.tired(player)) add(this.t('etki.yorgun'), 'neg');
    if (player.banditCurse) add(this.t('etki.lanet'), 'neg');
    if (player.movementPenalty) add(this.t('etki.ceza', { n: player.movementPenalty }), 'neg');
    box.replaceChildren();
    box.hidden = list.length === 0;
    if (!list.length) return;
    box.append(el('span', 'effects-title', this.t('etki.baslik')));
    for (const e of list) box.append(el('span', `effect-chip ${e.kind}`, e.text));
    this.#ui.cityBadge.hidden = true;  // eski rozetler artık listede
    this.#ui.heavyBadge.hidden = true;
  }

  // (FAZ 11.9) Yolculuğu Bitir: burada bitir ya da eve yürüyüp evde bitir
  #toggleEndJourney() {
    const layer = this.#ui.endLayer;
    if (!layer.hidden) { layer.hidden = true; layer.replaceChildren(); return; }
    if (!this.#myTurn() || !this.#flow.canEndJourney(this.#state)) return;
    const p = this.#state.currentPlayer;
    const box = el('div', 'bundle-card end-card');
    const here = this.context.graph.getNode(p.position.nodeId ?? p.position.fromNodeId)?.name ?? '';
    box.append(el('h3', 'bundle-title', this.t('bitis.baslik')), el('p', 'small', this.t('bitis.metin', { yer: here })));
    const row = el('div', 'choice-group wrap');
    const close = () => { layer.hidden = true; layer.replaceChildren(); };
    const here_ = el('button', 'choice', this.t('bitis.burada', { yer: here }));
    here_.addEventListener('click', () => { const i = p.index; this.#flow.endJourney(this.#state, 'burada'); close(); this.#announceFinish(i); this.#render(); });
    const home = el('button', 'choice primary-choice', this.t('bitis.eve'));
    home.addEventListener('click', () => { this.#flow.endJourney(this.#state, 'eve'); close(); this.#toast(this.t('bitis.eve_toast')); this.#render(); });
    const cancel = el('button', 'choice', this.t('bitis.vazgec'));
    cancel.addEventListener('click', close);
    if (p.position.nodeId === 'START') row.append(here_, cancel); else row.append(here_, home, cancel);
    box.append(row);
    layer.replaceChildren(box);
    layer.hidden = false;
  }

  // Ses paneli (üst çubuktaki "Ses" düğmesi): müzik, doğa, efekt düzeyleri ve radyo
  #toggleSound() {
    const layer = this.#ui.soundLayer;
    if (!layer.hidden) { layer.hidden = true; layer.replaceChildren(); return; }
    this.context.audio?.unlock();
    const box = el('div', 'bundle-card');
    box.append(el('h3', 'bundle-title', this.t('ses.baslik')), soundPanel((k, v) => this.t(k, v), this.context.settings, this.context.audio));
    const close = el('button', 'card-continue', this.t('defter.kapat'));
    close.addEventListener('click', () => this.#toggleSound());
    box.append(close);
    layer.replaceChildren(box);
    layer.hidden = false;
  }

  // Çevrimiçi: bu cihaz şu an oynayabilir mi (yerel oyunda hep evet)
  #myTurn() {
    return !this.#net || this.#net.canAct(this.#state);
  }

  // Odadan gelen yeni durum: figürler yürüdükleri kutulardan geçerek yeni yerlerine gider
  #applyRemote(json) {
    const graph = this.context.graph;
    const before = this.#state.players.map((p) => MovementEngine.pointIdOf(graph, p.position));
    const next = GameState.fromJSON(json);
    this.#state = next;
    this.#map.setState(next, []);
    const trail = next.move?.trail ?? [];
    next.players.forEach((p, i) => {
      const now = MovementEngine.pointIdOf(graph, p.position);
      if (now === before[i]) return;
      const end = trail.lastIndexOf(now);
      if (end >= 0) {
        const from = trail.lastIndexOf(before[i], end);
        this.#map.animate(i, trail.slice(from + 1, end + 1));
      } else this.#map.snap(i);
    });
    try { this.context.saves.save(next); } catch { /* yerel yedek olmasa da oyun sürer */ }
    if (this.#devOpen && !this.#myTurn()) { this.#devOpen = false; this.#renderDev(); }
    this.#render();
  }

  // Üst çubukta oda: kod, sıra kimde, bağlantısı kopan
  #renderNetBar() {
    if (!this.#net) return;
    const s = this.#net;
    const cur = this.#state.currentPlayerIndex;
    const who = this.#state.players[cur]?.name ?? '?';
    let text = this.t('cevrimici.cubuk', { kod: s.code });
    if (this.#myTurn()) text += ` · ${this.t('cevrimici.sira_sende')}`;
    else text += ` · ${this.t(s.connected(cur) ? 'cevrimici.sira_onda' : 'cevrimici.sira_koptu', { ad: who })}`;
    this.#ui.netBar.textContent = text;
    this.#ui.netBar.classList.toggle('neg', !this.#myTurn() && !s.connected(cur));
    this.#wrap?.classList.toggle('net-wait', !this.#myTurn());
  }

  #toggleDev() {
    if (!this.#devOpen && !this.#myTurn()) return; // çevrimiçi: hile yalnız kendi sıranda
    this.#devOpen = !this.#devOpen;
    // (Hata düzeltmesi 2026-12-06) Panel her açılışta sırası gelen yolcuyla başlar; önceki turda seçilen yolcu takılı kalmaz
    if (this.#devOpen) { this.#devTarget = this.#state.currentPlayerIndex; this.#devTurn = this.#state.currentPlayerIndex; }
    this.#renderDev();
  }

  #renderDev() {
    const layer = this.#ui.devLayer;
    layer.hidden = !this.#devOpen;
    if (!this.#devOpen) return layer.replaceChildren();
    const dev = this.context.dev;
    const state = this.#state;
    const t = (k, v) => this.t(k, v);
    const box = el('div', 'dev-box');
    box.append(el('p', 'prompt-title', t('hile.baslik')));
    const select = (label, key, values) => {
      const row = el('label', 'dev-row');
      const s = el('select', 'trade-select');
      s.append(new Option(t('hile.rastgele'), ''));
      for (const v of values) s.append(new Option(String(v), String(v)));
      s.value = dev.get(key) === null || dev.get(key) === undefined ? '' : String(dev.get(key));
      s.addEventListener('change', () => dev.set(key, s.value === '' ? null : Number(s.value)));
      row.append(el('span', null, label), s);
      return row;
    };
    const check = (label, key, after) => {
      const row = el('label', 'dev-row');
      const c = el('input');
      c.type = 'checkbox'; c.checked = Boolean(dev.get(key));
      c.addEventListener('change', () => { dev.set(key, c.checked); after?.(); this.#render(); });
      row.append(c, el('span', null, label));
      return row;
    };
    box.append(select(t('hile.hareket'), 'move', [1, 2, 3, 4, 5, 6, 8, 12, 20]));
    box.append(select(t('hile.kart'), 'fate', [0, 1, 2, 3, 4, 5]));
    box.append(check(t('hile.harita'), 'reveal'));
    box.append(check(t('hile.enerji'), 'infiniteEnergy'));
    const act = (label, fn) => {
      const b = el('button', 'choice', label);
      b.addEventListener('click', () => { fn(); this.#events.emit(GameEvent.ITEM_CHANGED, { state }); this.#render(); this.#renderDev(); });
      return b;
    };
    // Değer hileleri yalnız seçilen yolcuya (çiftte de); ışınlanma birlikte yürüyenlerin hepsine
    const party = () => (GameConfig.modes[state.modeId]?.together ? state.players : [state.currentPlayer]);
    if (this.#devTurn !== state.currentPlayerIndex) { this.#devTarget = state.currentPlayerIndex; this.#devTurn = state.currentPlayerIndex; } // sıra değişti
    this.#devTarget = Math.min(this.#devTarget ?? state.currentPlayerIndex, state.players.length - 1);
    const who = el('label', 'dev-row');
    const whoSel = el('select', 'trade-select');
    state.players.forEach((p) => whoSel.append(new Option(p.name, String(p.index))));
    whoSel.value = String(this.#devTarget);
    whoSel.addEventListener('change', () => { this.#devTarget = Number(whoSel.value); this.#renderDev(); });
    who.append(el('span', null, t('hile.kime')), whoSel);
    if (state.players.length > 1) box.append(who);
    const target = () => [state.players[this.#devTarget] ?? state.currentPlayer];
    const row1 = el('div', 'choice-group wrap');
    row1.append(
      act(t('hile.alageyik'), () => target().forEach((p) => p.alignment.add('Alageyik', 5))),
      act(t('hile.kurt'), () => target().forEach((p) => p.alignment.add('Kurt', 5))),
      act(t('hile.kaynak'), () => target().forEach((p) => ['Bilgi', 'İtibar', 'İrade', 'Güç'].forEach((k) => p.resources.add(k, 5)))),
      act(t('hile.dostluk'), () => target().forEach((p) => { p.tradeFriendship = Math.min(GameConfig.merchant.friendshipMax, p.tradeFriendship + 4); })),
      act(t('hile.esya'), () => target().forEach((p) => { const it = ItemCatalog.randomFind(); if (it) p.bundle.addItem(it); }))
    );
    box.append(row1);
    // Işınlan: yalnız zar atmadan önce
    const tp = el('div', 'dev-row');
    const where = el('select', 'trade-select');
    for (const id of this.context.graph.allNodeIds()) where.append(new Option(this.context.graph.getNode(id).name, id));
    const go = act(t('hile.isinlan'), () => {
      if (!this.#turns.canRoll(state)) return this.#toast(t('hile.isinlan_once'));
      for (const p of party()) {
        p.position = { nodeId: where.value };
        p.lastRoadCode = null;
        if (!p.fog.nodes.includes(where.value)) p.fog.nodes.push(where.value);
      }
      for (const p of party()) this.#map.snap(p.index);
      this.#map.recenter();
    });
    tp.append(where, go);
    box.append(tp);
    box.append(el('p', 'muted small', t('hile.not')));
    const close = el('button', 'card-continue', t('hile.kapat'));
    close.addEventListener('click', () => this.#toggleDev());
    box.append(close);
    layer.replaceChildren(box);
  }

  #toggleJournal(playerIndex = this.#state.currentPlayerIndex, tab = 'yolculuk') {
    if (this.#journal.open) this.#journal.hide();
    else this.#journal.show(this.#state, playerIndex, tab);
    this.#render();
  }

  // Başarımlar: kazanılanları kaydet, yenileri duyur
  #recordAchievements(player) {
    for (const a of Achievements.collect(player, this.context.locations?.basarimlar)) {
      this.context.audio?.play('basarim');
      this.#map.float(player.index, this.t('defter.yeni_basarim', { ad: a.ad }), '#f0d070');
    }
  }

  #toggleBundle() {
    if (this.#bundlePanel.open) this.#bundlePanel.hide();
    else this.#bundlePanel.show(this.#state);
    this.#render();
  }

  // Yürüyüş bitince: Kaval bildirimi (bir kez)
  #afterMove() {
    const move = this.#state.move;
    if (move?.promise?.length && !move.promiseToasted) {
      move.promiseToasted = true;
      this.#toast(move.promise.map((p) => {
        const name = this.#state.players[p.playerIndex].name;
        return p.ihanet ? this.t('yuk.ihanet', { ad: name }) : this.t('yuk.soz_tutuldu', { ad: name, yer: this.context.graph.getNode(p.hedef).name });
      }).join(' · '));
      return;
    }
    if (move?.townBonus?.length && !move.townToasted) {
      move.townToasted = true;
      const n = move.townBonus.reduce((s, b) => s + b.olan, 0);
      if (n > 0) this.#toast(this.t('bohca.kaval', { n }));
    }
  }

  #toggleOverview() {
    this.#map.toggleOverview();
    this.#ui.overviewBtn.classList.toggle('selected', this.#map.overview);
  }

  // Kartın harita etkilerini haritaya yansıt ve kısaca bildir
  #showEffects(effects, prefix = '') {
    if (!effects?.length) return;
    const lines = [];
    for (const e of effects) {
      const name = this.#state.players[e.playerIndex].name;
      if (e.hedef !== undefined) this.#state.players.forEach((p) => this.#map.snap(p.index));
      if (e.gizem === 'yetmedi') { lines.push(this.t('harita.gizem.yetmedi', { ad: name })); continue; }
      lines.push(this.t(`harita.etki.${e.islem}`, {
        ad: name,
        delta: e.delta > 0 ? `+${e.delta}` : e.delta,
        adet: e.acilan?.length ?? 0,
        yer: e.ad ?? '—'
      }) + (e.gizem === 'odendi' ? ` ${this.t('harita.gizem.odendi')}` : ''));
    }
    this.#toast([prefix, ...lines].filter(Boolean).join(' · '));
  }

  // Oyun sonu: herkesin vardığı yer, dileği ve tamamladığı görevler
  #endSummary(state) {
    const out = [el('p', 'prompt-title', this.t('oyun.bitti'))];
    for (const p of state.players) {
      const wish = Wishes.of(p);
      const where = p.endNodeId ? this.context.graph.getNode(p.endNodeId)?.name : '?';
      out.push(el('p', null, this.t('dilek.ozet', { ad: p.name, yer: where, n: Quests.finishedCount(p) })));
      if (wish) out.push(el('p', wish.sonuc ? 'pos' : 'neg', this.t(wish.sonuc ? 'dilek.ozet_oldu' : 'dilek.ozet_olmadi', { dilek: wish.ad })));
      const open = el('button', 'choice', this.t('defter.oku', { ad: p.name }));
      open.addEventListener('click', () => { if (!this.#journal.open) this.#toggleJournal(p.index, 'yolculuk'); });
      out.push(open);
    }
    if (state.players.length > 1) {
      const both = el('button', 'choice primary-choice', this.t('defter.kars.ac'));
      both.addEventListener('click', () => { if (!this.#journal.open) this.#toggleJournal(state.currentPlayerIndex, 'yanyana'); });
      out.push(both);
    }
    return out;
  }

  #pendingFinish = null;
  #announceFinish(index) {
    const player = this.#state.players[index];
    if (player.finished && (!this.#state.move || this.#state.move.status === MoveStatus.DONE)) {
      this.#toast(this.t('harita.bitti', { ad: player.name, yer: this.context.graph.getNode(player.endNodeId).name }));
      this.#recordAchievements(player);
      if (!this.#journal.open) this.#journal.show(this.#state, player.index, 'yolculuk'); // yolculuk sonu: portre ve son
    }
  }

  #toast(text) {
    this.#ui.toast.textContent = text;
    this.#ui.toast.hidden = false;
    clearTimeout(this.#toastTimer);
    this.#toastTimer = setTimeout(() => { this.#ui.toast.hidden = true; }, TOAST_MS);
  }

  #openInfo(index) {
    this.#infoIndex = index;
    this.#renderInfo();
  }

  #closeInfo() {
    this.#infoIndex = null;
    this.#ui.infoLayer.hidden = true;
    this.#ui.infoLayer.replaceChildren();
  }

  #showSaveResult({ ok, error }) {
    this.#ui.saved.textContent = ok ? this.t('oyun.kaydedildi') : `${this.t('oyun.kayit_hatasi')}: ${error.message}`;
    this.#ui.saved.className = ok ? 'saved ok' : 'saved error';
  }

  // ---------- çizim ----------

  #render() {
    const state = this.#state;
    this.#renderNetBar();
    this.#soundCues(state);
    // Hile: sınırsız enerji, tam açık harita
    const dev = this.context.dev;
    if (dev?.enabled && dev.get('infiniteEnergy')) for (const p of state.players) p.energy = GameConfig.character.energy.max;
    this.#map.setRevealAll?.(Boolean(dev?.enabled && dev.get('reveal')));
    const player = state.currentPlayer;
    const over = state.phase === TurnPhase.GAME_OVER;
    const busy = this.#map.busy;

    const together = GameConfig.modes[state.modeId]?.together;
    this.#ui.turn.textContent = over
      ? this.t('oyun.bitti')
      : this.t(together ? 'oyun.tur_onde' : 'oyun.tur_sira', { tur: state.round, ad: player.name });
    this.#ui.place.textContent = this.#placeText(player);
    // (kullanıcı, 2026-12-06) Şehre (Mibo) girince üstte görünür, çıkana kadar durur: iç sokaklarda her tur −1 hareket
    const pos = player.position;
    const graph = this.context.graph;
    const inCity = pos.nodeId ? Boolean(graph.getNode(pos.nodeId)?.sehir) : Boolean(graph.getRoad(pos.roadCode)?.street);
    this.#ui.cityBadge.hidden = !inCity;
    // Ağır bohça: 10+ yük −1 hareket
    const heavy = player.bundle.load >= GameConfig.bundle.heavyAt;
    this.#ui.heavyBadge.hidden = !heavy;
    if (heavy) this.#ui.heavyBadge.textContent = this.t('bohca.agir_uyari', { yuk: player.bundle.load, kap: player.bundle.capacity });
    this.#ui.cityBadge.textContent = this.t('harita.sehir_ici_etiket', { n: GameConfig.city.innerSlow });
    this.#renderEffects(player, { inCity, heavy });

    const roll = state.lastRoll;
    const showRoll = roll && state.phase === TurnPhase.ACTING;
    if (!this.#rolling) {
      this.#ui.moveDie.textContent = showRoll ? roll.movement : '–';
      // Kart zarını seçme hakkı kullanılıyorsa atılan sayı geçersiz: "?" (seçince seçilen sayı görünür)
      this.#ui.fateDie.textContent = showRoll ? (roll.fateChoosable ? '?' : roll.fate) : '–';
    }
    this.#ui.result.replaceChildren(...(showRoll
      ? this.#rollLines(roll)
      : over ? this.#endSummary(state) : [el('p', 'muted', this.t('oyun.zar_bekleniyor', { ad: player.name }))]));
    this.#renderFatePicker();

    // Yürürken kart ve sorular bekler
    if (busy) {
      this.#ui.cardLayer.hidden = true;
    } else {
      this.#cardPanel.render(state);
    }
    this.#locPanel.render(state, { visible: !busy });
    this.#renderPrompt(busy);
    this.#bundlePanel.render(state);
    this.#shopPanel.render(state);
    const shopReady = !busy && this.#flow.shop.available(state) && !state.activeCard;
    this.#ui.shopBtn.hidden = !shopReady;
    {
      const cur = this.#state.currentPlayer;
      const homeward = Boolean(cur.story?.flags?.eve_donuyor);
      this.#ui.journeyBtn.hidden = !this.#myTurn() || cur.finished;
      this.#ui.journeyBtn.textContent = homeward ? this.t('bitis.eve_gidiyor') : this.t('bitis.dugme');
      this.#ui.journeyBtn.disabled = homeward || !this.#flow.canEndJourney(this.#state);
      this.#ui.journeyBtn.title = this.#ui.journeyBtn.disabled && !homeward ? this.t('bitis.ipucu') : '';
    }
    if (!shopReady && this.#shopPanel.open) this.#shopPanel.hide();
    if (!busy) this.#afterMove();

    const exits = !busy && state.move?.status === MoveStatus.CHOOSE_EXIT
      ? (() => { const qw = this.#questExits(player); return this.#movement.exitOptions(state).map((o, i) => ({ code: o.code, node: player.position.nodeId, number: i + 1, lock: o.lock, quest: qw.has(o.code) })); })()
      : [];
    const preview = player.position.nodeId && !busy ? Character.previewTiles(player) : 0; // Bilgi ya da Pusula/Dürbün
    this.#map.setState(state, exits, preview, busy ? 0 : Character.mapBonus(player), FogOfWar.windowFor(player)); // Harita: önündeki kavşaktan +1

    const mustRest = this.#flow.mustRest(state);
    this.#ui.rollBtn.disabled = this.#rolling || busy || !this.#turns.canRoll(state) || mustRest;
    this.#ui.restRow.hidden = this.#rolling || busy || !this.#turns.canRoll(state);
    this.#ui.restNote.textContent = mustRest ? this.t('dinlen.zorunlu') : this.t('dinlen.baslik');
    this.#ui.restNote.className = mustRest ? 'small warn' : 'small muted';
    this.#ui.restBtn.classList.toggle('primary-choice', mustRest);
    this.#ui.backBtn.hidden = !this.#flow.canTurnAround(state);
    const trailer = this.#trailPlayer(state);
    this.#ui.trailBtn.hidden = !trailer;
    if (trailer && state.players.length > 1) this.#ui.trailBtn.textContent = `${this.t('dinlen.iz_kaybettir', { n: GameConfig.burdens.watchedTrailCost })} · ${trailer.name}`;
    this.#spawnFloats();
    this.#ui.endBtn.disabled = this.#rolling || busy || !this.#flow.canEndTurn(state);
    this.#renderPlayers();
    if (this.#infoIndex !== null) this.#renderInfo();
  }

  #placeText(player) {
    const graph = this.context.graph;
    if (player.position.nodeId) return graph.getNode(player.position.nodeId)?.name ?? '';
    const road = graph.getRoad(player.position.roadCode);
    const tile = this.#movement.currentTile(player);
    return this.t('harita.konum_yol', {
      yol: this.t(`yol_ad.${road.code}`),
      kod: road.code,
      adim: player.position.step,
      toplam: road.steps,
      kutu: this.t(`harita.kutu.${tile?.type ?? 'plain'}`)
    });
  }

  #rollLines(roll) {
    const lines = [];
    if (roll.rested) {
      for (const r of roll.rest ?? []) {
        const name = this.#state.players[r.playerIndex].name;
        let text = this.t('dinlen.sonuc', { ad: name, n: r.olan });
        const why = (r.notes ?? []).map((n) => this.t('dinlen.yuk_eksi', { yuk: n }));
        if (r.tavan) why.push(this.t('dinlen.tavan'));
        if (why.length) text += ` (${why.join(', ')})`;
        if (r.bonus?.olan) text += ` · ${this.t('dinlen.yonelim_bonus', { n: r.bonus.olan, kaynak: r.bonus.kaynak })}`;
        const gone = [...(r.removed ?? []), ...(r.cleansed ? [r.cleansed] : [])];
        if (gone.length) text += ` · ${this.t('dinlen.kalkti', { yuk: gone.join(', ') })}`;
        lines.push(el('p', null, text));
      }
      return lines;
    }
    let movement = this.t('oyun.hareket_sonuc', { n: roll.effectiveMovement });
    if (roll.tired) movement += ` ${this.t('enerji.yorgun_ceza', { n: roll.tired })}`;
    if (roll.curse) movement += ` ${this.t('calma.lanet_ceza', { n: roll.curse })}`;
    if (roll.heavy) movement += ` ${this.t('bohca.agir_ceza', { n: roll.heavy })}`;
    if (roll.speed) movement += ` ${this.t('oyun.hiz_bonus', { n: roll.speed })}`;
    if (roll.horseBonus) movement += ` ${this.t('oyun.at_bonus', { n: roll.horseBonus })}`;
    if (roll.itemBonus) movement += ` ${this.t('oyun.esya_bonus', { n: roll.itemBonus })}`;
    if (roll.cardBonus) movement += ` ${this.t('oyun.kart_bonus', { n: roll.cardBonus > 0 ? `+${roll.cardBonus}` : roll.cardBonus })}`;
    if (roll.penalty > 0) movement += ` ${this.t('oyun.ceza', { n: roll.penalty })}`;
    if (roll.penalty < 0) movement += ` ${this.t('oyun.kart_bonus', { n: `+${-roll.penalty}` })}`;
    lines.push(el('p', null, movement));
    const move = this.#state.move;
    for (const e of move?.energy ?? []) {
      if (!e.delta) continue;
      const why = e.parts.map((x) => this.t(`enerji.sebep.${x.sebep}`)).join(', ');
      lines.push(el('p', 'small', this.t('enerji.dustu', { ad: this.#state.players[e.playerIndex].name, n: e.delta, sebep: why })));
    }
    if (move && move.remaining > 0 && move.status !== MoveStatus.DONE) {
      lines.push(el('p', 'small warn', this.t('harita.kalan', { n: move.remaining })));
    }
    for (const p of roll.passives ?? []) {
      lines.push(el('p', 'small', this.t('oyun.her_tur', { ad: p.kaynak, n: p.olan > 0 ? `+${p.olan}` : p.olan })));
    }
    if (!roll.fateChoosable) {
      const fateText = roll.deckId === null
        ? this.t('faz0.kart_yok')
        : this.t('faz0.deste_ac', { n: roll.fate, ad: this.context.deckManager.getDeck(roll.deckId).ad });
      lines.push(el('p', null, roll.fateChosenByPlayer ? `${fateText} ${this.t('oyun.sen_sectin')}` : fateText));
    }
    return lines;
  }

  #renderFatePicker() {
    if (!this.#turns.awaitingFateChoice(this.#state)) {
      this.#ui.fatePicker.replaceChildren();
      return;
    }
    const row = el('div', 'choice-group');
    for (const face of GameConfig.dice.fate.faces) {
      const button = el('button', 'choice', String(face));
      button.addEventListener('click', () => this.#chooseFate(face));
      row.append(button);
    }
    this.#ui.fatePicker.replaceChildren(el('p', 'warn', this.t('oyun.kader_sec')), row);
  }

  // (FAZ 11.9.2, kullanıcı) Görev hedefine en kısa giden çıkış(lar): ★ (yolcunun ve birlikte yürüdüğü eşin görevleri)
  #questExits(player) {
    const nodeId = player.position?.nodeId;
    if (!nodeId) return new Set();
    const party = this.#state.players.filter((p) => p === player || p.position?.nodeId === nodeId);
    return QuestCompass.exitsToward(this.context.graph, nodeId, QuestCompass.targets(party));
  }

  // Sağ alttaki soru paneli: yön seçimi, köprü başı, yönelim destesi, kavşakta eşya bırakma
  #renderPrompt(busy) {
    const box = this.#ui.prompt;
    const state = this.#state;
    const move = state.move;
    const player = state.currentPlayer;
    const parts = [];

    if (busy) {
      parts.push(el('p', 'muted', this.t('harita.yuruyor')));
    } else if (move?.status === MoveStatus.CHOOSE_EXIT) {
      parts.push(el('p', 'prompt-title', this.t('harita.yon_sec', { ad: player.name, n: move.remaining })));
      const list = el('div', 'exit-list');
      const questWay = this.#questExits(player);
      this.#movement.exitOptions(state).forEach((o, i) => {
        const quest = questWay.has(o.code);
        const button = el('button', `exit-btn${o.lock ? ' locked' : ''}${quest ? ' quest-exit' : ''}`);
        button.append(el('span', 'opt-key', String(i + 1)), el('span', 'exit-name', `${quest ? '★ ' : '→ '}${o.towardName}`));
        if (quest) button.title = this.t('harita.gorev_yonu');
        const notes = [this.t(`yol_ad.${o.code}`), this.t('harita.adim', { n: o.steps })];
        if (o.kind === 'mountain') notes.push(this.t('harita.dag'));
        if (o.hasBridge) notes.push(this.t('harita.kopru'));
        if (o.limit !== null) notes.push(this.t('harita.sinir', { n: o.limit }));
        if (o.waiver) notes.push(this.t('harita.hak.kopru'));
        if (o.forced) notes.push(this.t('harita.zorla'));
        if (o.back) notes.push(this.t('harita.geri_yol'));
        if (o.inner) notes.push(this.t('harita.sehir_ici'));
        if (o.lock?.sebep === LockReason.CAME_FROM) notes.push(this.t('harita.kilit_geri'));
        if (o.lock?.sebep === LockReason.LOAD) notes.push(this.t('harita.kilit_yuk', o.lock));
        if (o.lock?.sebep === LockReason.WILL) notes.push(this.t('harita.kilit_irade', o.lock));
        if (o.lock?.sebep === LockReason.REPUTATION) notes.push(this.t('harita.kilit_itibar', o.lock));
        if (o.lock?.sebep === LockReason.GARRISON) notes.push(this.t('harita.kilit_garnizon'));
        button.append(el('span', 'exit-note', notes.join(' · ')));
        if (o.lock) button.disabled = true;
        else button.addEventListener('click', () => this.#chooseExit(o.code));
        list.append(button);
      });
      // Belge: kavşakta hareketini bitirebilirsin
      const stop = el('button', 'exit-btn stop-btn');
      stop.append(el('span', 'opt-key', 'D'), el('span', 'exit-name', this.t('harita.dur', { yer: this.context.graph.getNode(player.position.nodeId)?.name ?? '' })),
        el('span', 'exit-note', this.t('harita.dur_not', { n: move.remaining })));
      stop.addEventListener('click', () => this.#stopHere());
      list.append(stop);
      parts.push(list);
    } else if (move?.status === MoveStatus.END_CHOICE) {
      // Son nokta: yolculuğu bitir ya da devam et
      const place = this.context.graph.getNode(player.position.nodeId)?.name ?? '';
      const box2 = el('div', 'offer-box');
      box2.append(el('p', 'prompt-title', this.t('son.baslik', { yer: place })), el('p', 'small', this.t('son.metin')));
      const row = el('div', 'choice-group');
      const end = el('button', 'choice', this.t('son.bitir'));
      end.addEventListener('click', () => { this.#flow.finishJourney(this.#state, true); this.#announceFinish(player.index); this.#render(); });
      const go = el('button', 'choice primary-choice', this.t('son.devam'));
      go.addEventListener('click', () => { this.#flow.finishJourney(this.#state, false); this.#render(); });
      row.append(go, end);
      box2.append(row);
      parts.push(box2);
    } else if (move?.status === MoveStatus.BRIDGE_DROP) {
      const owner = state.players[move.bridge.playerIndex ?? move.playerIndex];
      parts.push(el('p', 'prompt-title warn', this.t('harita.kopru_birak', { ad: owner.name, limit: move.bridge.limit, load: owner.bundle.load })));
      parts.push(this.#itemButtons(owner, (id) => this.#dropAtBridge(id)));
    }

    // Takas teklifi: gelen (cevapla) ya da giden (bekliyor)
    if (!busy) parts.push(...this.#offerParts(), ...this.#errandParts());

    // Fazla yük ve yerdeki eşyalar: bohçaya yönlendir
    if (!busy) {
      for (const p of this.#flow.inventory.overloaded(state)) {
        const warn = el('button', 'choice danger', this.t('bohca.fazla_uyari', { ad: p.name }));
        warn.addEventListener('click', () => this.#toggleBundle());
        parts.push(warn);
      }
      if (this.#flow.shop.available(state) && !state.activeCard && !this.#shopPanel.open) {
        const node = this.context.graph.getNode(state.move.shop.nodeId);
        const go = el('button', 'choice primary-choice', this.t('dukkan.uyari', { tuccar: node.merchant }));
        go.addEventListener('click', () => this.#toggleShop());
        parts.push(go);
      }
      if (this.#flow.inventory.canPickUp(state)) {
        const hint = el('button', 'choice', this.t('bohca.yerde_uyari', { n: this.#flow.inventory.groundAt(state).length }));
        hint.addEventListener('click', () => this.#toggleBundle());
        parts.push(hint);
      }
    }

    // Kavşakta 1 eşya bırakma (yön seçerken ya da kavşakta durunca)
    if (!busy && move && this.#movement.canDropAtNode(state) && !state.activeCard) {
      const details = el('details', 'drop-box');
      details.append(el('summary', null, this.t('harita.esya_birak')));
      const party = this.#movement.party(state).filter((m) => m.bundle.items.length);
      for (const member of party) {
        if (party.length > 1) details.append(el('p', 'small muted', member.name));
        details.append(this.#itemButtons(member, (id) => this.#dropAtNode(id, member.index)));
      }
      parts.push(details);
    }

    box.replaceChildren(...parts);
    box.hidden = parts.length === 0;
  }

  // Teklifin bir tarafını yazıya çevirir: "Mum, 1 Güç"
  #sideText(side) {
    const parts = [];
    if (side.item) parts.push(ItemCatalog.get(side.item)?.ad ?? side.item);
    for (const [k, n] of Object.entries(side.res)) parts.push(`${n} ${k}`);
    return parts.length ? parts.join(', ') : this.t('takas.hicbir_sey');
  }

  // Rica: köy/kasabada biri emanet götürmeni ister
  #errandParts() {
    const state = this.#state;
    const o = this.#flow.errands?.offer(state);
    if (!o && !state.activeCard) return this.#openErrandParts(state);
    if (!o || state.activeCard) return [];
    const box = el('div', 'offer-box errand-box');
    box.append(el('p', 'prompt-title', this.t('rica.baslik', { yer: o.fromName })));
    box.append(el('p', 'small', this.t('rica.metin', { hedef: o.toName, n: o.distance })));
    box.append(el('p', 'small muted', this.t('rica.odul', GameConfig.errands.reward)));
    const problem = this.#flow.errands.acceptProblem(state);
    if (problem) box.append(el('p', 'small warn', this.t(`rica.neden.${problem}`)));
    const row = el('div', 'choice-group');
    const yes = el('button', 'choice primary-choice', this.t('rica.kabul'));
    yes.disabled = Boolean(problem);
    yes.addEventListener('click', () => { this.#flow.acceptErrand(state); this.#toast(this.t('rica.alindi', { hedef: o.toName })); this.#render(); });
    const no = el('button', 'choice', this.t('rica.gec'));
    no.addEventListener('click', () => { this.#flow.declineErrand(state); this.#render(); });
    row.append(yes, no);
    box.append(row);
    return [box];
  }

  // Kurt yolu: taşınan emaneti aç (Kurt 6+)
  #openErrandParts(state) {
    const p = state.currentPlayer;
    if (state.locationVisit || !Errands.canOpen(p)) return [];
    const errand = Errands.carried(p);
    const box = el('div', 'offer-box errand-box');
    box.append(el('p', 'small', this.t('rica.tasiyor', { hedef: this.context.graph.getNode(errand.hedef)?.name ?? errand.hedef })));
    const b = el('button', 'choice wolf-choice', this.t('rica.ac', GameConfig.errands.open));
    b.addEventListener('click', () => {
      const r = this.#flow.openErrand(state);
      this.#toast(this.t('rica.acildi', { esya: r.item?.name ?? '-' }));
      this.#render();
    });
    box.append(b);
    return [box];
  }

  #offerParts() {
    const state = this.#state;
    const trade = this.#flow.trade;
    const parts = [];
    // Yüksek Kurt hedef: çalma girişimini engelle ya da bırak
    const theft = trade?.incomingTheft(state);
    if (theft) {
      const box = el('div', 'offer-box theft-box');
      box.append(el('p', 'prompt-title warn', this.t('calma.girisim', { a: state.players[theft.from].name, esya: theft.itemName })));
      const row = el('div', 'choice-group');
      const block = el('button', 'choice primary-choice', this.t('calma.engelle'));
      block.addEventListener('click', () => { this.#flow.answerTheft(state, true); this.#toast(this.t('calma.engellendi')); this.#render(); });
      const let_ = el('button', 'choice', this.t('calma.birak'));
      let_.addEventListener('click', () => { this.#flow.answerTheft(state, false); this.#render(); });
      row.append(block, let_);
      box.append(row);
      parts.push(box);
    }
    return [...parts, ...this.#offerBox(state, trade)];
  }

  #offerBox(state, trade) {
    const o = trade?.offer(state);
    if (!o) return [];
    const from = state.players[o.from];
    const to = state.players[o.to];
    const box = el('div', 'offer-box');
    if (o.to === state.currentPlayerIndex) {
      box.append(el('p', 'prompt-title', this.t('takas.gelen', { a: from.name })));
      box.append(el('p', 'small', this.t('takas.verir', { a: from.name, ne: this.#sideText(o.give) })));
      box.append(el('p', 'small', this.t('takas.ister', { ne: this.#sideText(o.want) })));
      const problem = trade.acceptProblem(state);
      if (problem) box.append(el('p', 'small warn', this.t(`takas.neden.${problem}`)));
      const row = el('div', 'choice-group');
      const yes = el('button', 'choice primary-choice', this.t('takas.kabul'));
      yes.disabled = Boolean(problem);
      yes.addEventListener('click', () => {
        try {
          const r = this.#flow.acceptTrade(state);
          let text = r.gift ? this.t('takas.hediye_alindi', { a: from.name, b: to.name }) : this.t('takas.yapildi', { a: from.name, b: to.name });
          if (r.removed.length) text += ` ${this.t('yuk.kalkti', { yuk: r.removed.join(', ') })}`;
          this.#toast(text);
        } catch (error) { this.#toast(error.message); }
        this.#render();
      });
      const no = el('button', 'choice', this.t('takas.ret'));
      no.addEventListener('click', () => { this.#flow.rejectTrade(state); this.#toast(this.t('takas.reddedildi', { b: to.name })); this.#render(); });
      row.append(yes, no);
      box.append(row);
      box.append(el('p', 'muted small', this.t('takas.cevapsiz')));
    } else if (o.from === state.currentPlayerIndex) {
      box.append(el('p', 'small', this.t('takas.giden', { b: to.name, ver: this.#sideText(o.give), al: this.#sideText(o.want) })));
      const cancel = el('button', 'choice', this.t('takas.geri_al'));
      cancel.addEventListener('click', () => { this.#flow.cancelTrade(state); this.#render(); });
      box.append(cancel);
    } else return [];
    return [box];
  }

  #itemButtons(player, onPick) {
    const row = el('div', 'choice-group wrap');
    for (const item of player.bundle.distinctItems()) {
      if (!Errands.droppable(player, item.id)) continue; // emanet bırakılmaz (başka eşya varken)
      const count = player.bundle.items.filter((i) => i.id === item.id).length;
      const button = el('button', 'choice', `${item.name}${count > 1 ? ` ×${count}` : ''} (${item.weight})`);
      button.addEventListener('click', () => onPick(item.id));
      row.append(button);
    }
    return row;
  }

  // Görünür geri bildirim: yolcunun değerleri değişince figürünün üstünde "+1 Güç", "-1 Enerji" gibi yazılar yükselir
  #spawnFloats() {
    for (const n of TurnFlow.takeNotices(this.#state)) {
      if (n.key === 'gecis.olay') { this.#toast(this.t(n.key, n.vars)); continue; } // uzun yazı: kutucuk olarak
      this.#map.float(n.playerIndex, this.t(n.key, n.vars), '#f0d070');
    }
    // Başarımlar oyun sırasında da toplanır (yıldız)
    if (!this.#map.busy) for (const p of this.#state.players) this.#recordAchievements(p);
    this.#lastPerks ??= new Map();
    for (const p of this.#state.players) {
      const now = AlignmentPerks.active(p);
      const before = this.#lastPerks.get(p.index);
      this.#lastPerks.set(p.index, now);
      if (!before) continue;
      for (const k of now.filter((x) => !before.includes(x))) this.#map.float(p.index, this.t('yonelim.acildi', { ne: this.t(`yonelim.ozellik.${k}`) }), '#f0d070');
      for (const k of before.filter((x) => !now.includes(x))) this.#map.float(p.index, this.t('yonelim.kapandi', { ne: this.t(`yonelim.ozellik.${k}`) }), '#b0a090');
    }
    this.#lastStats ??= new Map();
    for (const p of this.#state.players) {
      const now = {
        Bilgi: p.resources.get('Bilgi'), 'İtibar': p.resources.get('İtibar'), 'İrade': p.resources.get('İrade'), 'Güç': p.resources.get('Güç'),
        Enerji: p.energy, Alageyik: p.alignment.value, Bohça: p.bundle.load, 'Tüccar Dostluğu': p.tradeFriendship
      };
      const before = this.#lastStats.get(p.index);
      this.#lastStats.set(p.index, now);
      if (!before) continue;
      for (const [key, value] of Object.entries(now)) {
        const d = value - before[key];
        if (!d) continue;
        if (key === 'Alageyik') this.#map.float(p.index, `${d > 0 ? '+' : '+'}${Math.abs(d)} ${d > 0 ? 'Alageyik' : 'Kurt'}`, d > 0 ? '#e8d9a8' : '#9a9aa8');
        else if (key === 'Bohça') this.#map.float(p.index, `${this.t('oyun.bohca')} ${d > 0 ? '+' : ''}${d}`, '#d9b77a');
        else this.#map.float(p.index, `${d > 0 ? '+' : ''}${d} ${key}`, d > 0 ? '#8cc06b' : '#e0644a');
      }
    }
  }

  #renderPlayers() {
    this.#ui.players.replaceChildren(...this.#state.players.map((p) => {
      const chip = el('button', 'player-chip-btn');
      chip.style.borderColor = p.color;
      if (p.index === this.#state.currentPlayerIndex) chip.classList.add('active');
      const text = el('span', 'chip-text');
      text.append(
        el('strong', null, p.name),
        el('span', 'small muted', p.finished
          ? this.t('harita.vardi', { yer: this.context.graph.getNode(p.endNodeId)?.name ?? '' })
          : `B${p.resources.get('Bilgi')} İ${p.resources.get('İtibar')} İr${p.resources.get('İrade')} G${p.resources.get('Güç')} · ${this.t('oyun.bohca')} ${p.bundle.load}/${p.bundle.capacity}`)
      );
      text.append(alignmentBar(p, (k, v) => this.t(k, v), { compact: true }));
      text.append(energyBar(p, (k, v) => this.t(k, v), { compact: true }));
      chip.append(spriteCanvas(p.gender, p.color, 2, p.look), text);
      chip.title = this.t('harita.tikla');
      chip.addEventListener('click', () => this.#openInfo(p.index));
      return chip;
    }));
  }

  #renderInfo() {
    const p = this.#state.players[this.#infoIndex];
    if (!p) return this.#closeInfo();
    const card = el('div', 'info-card');
    // (FAZ 11.9.2) Telefonda uzun kart: üstte hep görünen ✕, kart kendi içinde kayar
    const x = el('button', 'info-x', '✕');
    x.title = this.t('harita.bilgi_kapat');
    x.addEventListener('click', () => this.#closeInfo());
    card.append(x);
    card.append(playerPanel(p, (k, v) => this.t(k, v), {
      active: true,
      place: this.#placeText(p),
      promiseName: p.promiseTarget ? this.context.graph.getNode(p.promiseTarget)?.name : null
    }));
    // Torba: basınca bohçanın kareleri açılır
    const bag = el('button', 'bag-btn');
    bag.append(bagIcon(3), el('span', null, this.t('bohca.torba', { n: p.bundle.load, max: p.bundle.capacity })));
    const gridWrap = el('div', 'bag-wrap');
    gridWrap.hidden = !this.#bagOpen;
    gridWrap.append(bundleGrid(p, (k, v) => this.t(k, v)));
    bag.addEventListener('click', () => { this.#bagOpen = !this.#bagOpen; gridWrap.hidden = !this.#bagOpen; });
    card.append(bag, gridWrap);
    const close = el('button', 'card-continue', this.t('harita.bilgi_kapat'));
    close.addEventListener('click', () => this.#closeInfo());
    card.append(close);
    this.#ui.infoLayer.replaceChildren(card);
    this.#ui.infoLayer.hidden = false;
  }

  #smallButton(label, onClick) {
    const button = el('button', 'choice', label);
    button.addEventListener('click', onClick);
    return button;
  }
}
