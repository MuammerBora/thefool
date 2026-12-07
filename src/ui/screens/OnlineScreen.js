// BUDALA — Çevrimiçi oda ekranı (FAZ 10, 2. adım)
// Oda kur (Çift ya da Çok kişi 2–4) → davet bağlantısı → gelen istekleri onayla → herkes oturunca Başlat.
// Bağlantıyla gelen: adını yazar, Kız/Erkek ve görünümünü seçer, istek gönderir; onaylanınca bekler, oyun başlayınca açılır.
// Oyun sürerken gelen (başka cihazdan dönen): bağlantısı kopmuş koltuğunu ister, sahip onaylar.
// Depo context.getNetStore()'dan gelir: data/firebase.json doluysa Firebase, değilse aynı tarayıcının sekmeleri (LocalRoomStore).

import { Screen } from '../Screen.js';
import { el } from '../dom.js';
import { GameConfig } from '../../core/GameConfig.js';
import { GameSetup } from '../../core/GameSetup.js';
import { GameState } from '../../core/state/GameState.js';
import { Gender, spriteCanvas } from '../../render/CharacterSprites.js';
import { lookEditor } from '../components/LookEditor.js';
import { Room, RoomStatus } from '../../net/Room.js';
import { NetSession } from '../../net/NetSession.js';

export class OnlineScreen extends Screen {
  #root;
  #store;
  #clientId;
  #session = null;
  #draft = { name: '', gender: null, modeId: 'couple', count: 2 };
  #status = '';       // bekleme / hata yazısı
  #requested = false; // istek gönderildi
  #starting = false;
  #sig = null;        // son çizilen oda görünümü
  #reclaiming = false;

  mount(root, { code = null } = {}) {
    this.#root = root;
    this.#clientId = NetSession.clientId();
    root.append(el('p', 'muted', this.t('cevrimici.baglaniyor')));
    this.context.getNetStore().then((store) => {
      this.#store = store;
      if (!store) return root.replaceChildren(el('p', 'error', this.t('cevrimici.depo_yok')));
      if (code) this.#open(code.toUpperCase());
      else this.#renderStart();
    }).catch(() => {
      root.replaceChildren(el('p', 'error', this.t('cevrimici.baglanamadi')));
      const back = el('button', 'link-btn', this.t('genel.geri'));
      back.addEventListener('click', () => this.context.router.show('menu'));
      root.append(back);
    });
  }

  unmount() {
    // Oyuna geçerken oturum oyun ekranına devredilir; geri dönülürse kapanır
    if (!this.#starting) this.#session?.stop();
  }

  // ---------- Başlangıç: oda kur ya da koda katıl ----------
  #renderStart() {
    const t = (k, v) => this.t(k, v);
    const wrap = el('div', 'menu wide');
    wrap.append(el('h2', 'screen-title', t('cevrimici.baslik')));
    if (!this.context.netOnline) wrap.append(el('p', 'muted small', t('cevrimici.yerel_not')));

    const create = el('section', 'player-card online-card');
    create.append(el('h3', null, t('cevrimici.kur')));
    create.append(this.#profileFields());
    const modes = el('div', 'choice-group');
    const count = el('div', 'choice-group');
    const drawModes = () => {
      modes.replaceChildren(...['couple', 'multi'].map((id) => {
        const b = el('button', `choice${this.#draft.modeId === id ? ' primary-choice' : ''}`, t(`mod.${id}`));
        b.addEventListener('click', () => { this.#draft.modeId = id; this.#draft.count = 2; drawModes(); });
        return b;
      }));
      const mode = GameConfig.modes[this.#draft.modeId];
      const max = mode.maxPlayers ?? mode.players;
      count.replaceChildren();
      if (max > mode.players) {
        const less = el('button', 'choice', '−');
        const more = el('button', 'choice', '+');
        less.disabled = this.#draft.count <= mode.players;
        more.disabled = this.#draft.count >= max;
        less.addEventListener('click', () => { this.#draft.count--; drawModes(); });
        more.addEventListener('click', () => { this.#draft.count++; drawModes(); });
        count.append(less, el('span', 'detail', t('kurulum.yolcu_sayisi', { n: this.#draft.count })), more);
      }
    };
    drawModes();
    create.append(modes, count);
    const go = el('button', 'menu-btn primary', t('cevrimici.kur_dugme'));
    go.addEventListener('click', () => this.#create());
    create.append(go);

    const join = el('section', 'player-card online-card');
    join.append(el('h3', null, t('cevrimici.katil')));
    const input = el('input', 'name-input');
    input.placeholder = t('cevrimici.kod');
    input.maxLength = 6;
    const enter = el('button', 'menu-btn', t('cevrimici.katil_dugme'));
    enter.addEventListener('click', () => { if (input.value.trim()) this.#open(input.value.trim().toUpperCase()); });
    join.append(input, enter);

    const cards = el('div', 'player-cards');
    cards.append(create, join);
    const error = el('p', 'error', this.#status);
    const back = el('button', 'link-btn', t('genel.geri'));
    back.addEventListener('click', () => this.context.router.show('menu'));
    wrap.append(cards, error, back);
    this.#root.replaceChildren(wrap);
  }

  // Ad + Kız/Erkek
  #profileFields() {
    const box = el('div');
    const label = el('label', 'field-label', this.t('kurulum.ad'));
    const input = el('input', 'name-input');
    input.maxLength = GameConfig.players.maxNameLength;
    input.value = this.#draft.name;
    input.addEventListener('input', () => { this.#draft.name = input.value; });
    label.append(input);
    // (FAZ 12, kullanıcı) çevrimiçide de görünüm seçilir: saç, başlık, kıyafet, renk, aksesuar
    const editor = lookEditor(this.t.bind(this), this.#draft, GameConfig.players.colors[0]);
    const choices = el('div', 'gender-choices');
    for (const [gender, text] of [[Gender.FEMALE, this.t('kurulum.kiz')], [Gender.MALE, this.t('kurulum.erkek')]]) {
      const b = el('button', `gender-btn${this.#draft.gender === gender ? ' selected' : ''}`);
      b.append(spriteCanvas(gender, GameConfig.players.colors[0], 4), el('span', null, text));
      b.addEventListener('click', () => {
        editor.setGender(gender);
        choices.querySelectorAll('.gender-btn').forEach((x) => x.classList.remove('selected'));
        b.classList.add('selected');
      });
      choices.append(b);
    }
    box.append(label, choices, editor.element);
    return box;
  }

  #profile() {
    if (!this.#draft.gender) throw new Error(this.t('kurulum.secim_eksik'));
    const name = this.#draft.name.trim() || this.t('cevrimici.adsiz');
    // Renk seçilmediyse koltuğun kendi rengi kullanılsın (iki yolcu aynı renge düşmesin)
    const look = this.#draft.look ? { ...this.#draft.look } : null;
    if (look && !this.#draft.colorPicked) delete look.renk;
    return { name, gender: this.#draft.gender, look };
  }

  async #create() {
    try {
      const { name, gender, look } = this.#profile();
      const { code, token } = await Room.create(this.#store, { clientId: this.#clientId, name, gender, look, modeId: this.#draft.modeId, count: this.#draft.count });
      NetSession.saveToken(code, 0, token);
      history.replaceState(null, '', `?oda=${code}`);
      this.#open(code);
    } catch (e) {
      this.#status = e.message;
      this.#renderStart();
    }
  }

  // Odayı aç: aynı tarayıcıdan dönüyorsak anahtarla otur; değilse lobi/istek görünümü
  async #open(code) {
    this.#session?.stop();
    const meta = await this.#store.read(Room.path(code, 'meta'));
    if (!meta) { this.#status = this.t('cevrimici.oda_yok', { kod: code }); return this.#renderStart(); }
    const token = NetSession.token(code);
    if (token) await Room.request(this.#store, code, { clientId: this.#clientId, name: '', gender: Gender.FEMALE, token });
    this.#session = new NetSession(this.#store, code, this.#clientId).start();
    this.#session.onChange(() => this.#renderRoom());
    history.replaceState(null, '', `?oda=${code}`);
  }

  // ---------- Oda görünümü ----------
  #renderRoom() {
    const s = this.#session;
    const meta = s?.meta;
    if (!meta) return;
    // Yalnız görünen bir şey değişince yeniden çiz (nabızlar yazılan adı ve tıklamaları bozmasın)
    const sig = JSON.stringify([meta, meta.koltuklar.map((_, i) => s.connected(i)), this.#status, this.#requested]);
    if (sig === this.#sig) return;
    this.#sig = sig;
    const t = (k, v) => this.t(k, v);
    const seated = s.seats.length > 0;
    if (meta.durum === RoomStatus.PLAYING && seated) return this.#enterGame();
    // Aynı tarayıcıdan dönen: koltuğun eski bağlantısı kopmuş sayılınca (15 sn) anahtarla kendiliğinden oturur
    const token = NetSession.token(meta.kod);
    const mine = token ? meta.koltuklar.findIndex((x) => x?.anahtar === token) : -1;
    if (!seated && mine >= 0 && !s.connected(mine) && !this.#reclaiming) {
      this.#reclaiming = true;
      Room.request(this.#store, meta.kod, { clientId: this.#clientId, name: '', gender: Gender.FEMALE, token })
        .finally(() => { this.#reclaiming = false; });
    }

    const wrap = el('div', 'menu wide');
    wrap.append(el('h2', 'screen-title', t('cevrimici.oda', { kod: meta.kod })));
    wrap.append(el('p', 'muted small', `${t(`mod.${meta.mod}`)} · ${t('kurulum.yolcu_sayisi', { n: meta.koltuklar.length })}`));

    // Davet bağlantısı
    const link = `${location.origin}${location.pathname}?oda=${meta.kod}`;
    const linkRow = el('div', 'choice-group');
    const linkBox = el('input', 'name-input invite-link');
    linkBox.readOnly = true;
    linkBox.value = link;
    const copy = el('button', 'choice', t('cevrimici.kopyala'));
    copy.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(link); copy.textContent = t('cevrimici.kopyalandi'); } catch { linkBox.select(); }
    });
    linkRow.append(linkBox, copy);
    wrap.append(el('p', 'detail', t('cevrimici.davet')), linkRow);

    // Koltuklar
    const seats = el('div', 'online-seats');
    meta.koltuklar.forEach((seat, i) => {
      const row = el('div', 'npc-row');
      row.style.borderLeft = `6px solid ${GameConfig.players.colors[i]}`;
      if (!seat) row.append(el('span', 'muted', t('cevrimici.bos_koltuk', { n: i + 1 })));
      else {
        const online = s.connected(i);
        row.append(el('strong', null, seat.ad + (seat.istemci === s.clientId ? ` (${t('cevrimici.sen')})` : '')),
          el('span', `small ${online ? 'pos' : 'neg'}`, online ? t('cevrimici.bagli') : t('cevrimici.koptu')));
        if (i === 0) row.append(el('span', 'small muted', t('cevrimici.sahip')));
        // Oyun sürerken: kopmuş koltuğu iste (başka cihazdan dönen)
        if (meta.durum === RoomStatus.PLAYING && !seated && !online && !this.#requested) {
          const take = el('button', 'choice', t('cevrimici.bu_benim'));
          take.addEventListener('click', () => this.#request(i));
          row.append(take);
        }
      }
      seats.append(row);
    });
    wrap.append(seats);

    // Sahip: gelen istekler
    if (s.isOwner) {
      const reqs = Object.entries(meta.istekler ?? {});
      if (reqs.length) wrap.append(el('p', 'prompt-title', t('cevrimici.istekler')));
      for (const [id, r] of reqs) {
        const row = el('div', 'npc-row');
        const what = r.koltuk !== null && r.koltuk !== undefined ? t('cevrimici.koltuk_istiyor', { n: r.koltuk + 1 }) : t('cevrimici.katilmak_istiyor');
        row.append(el('strong', null, r.ad), el('span', 'small muted', `${t(`kurulum.${r.cinsiyet === Gender.FEMALE ? 'kiz' : 'erkek'}`)} · ${what}`));
        const yes = el('button', 'choice primary-choice', t('cevrimici.onayla'));
        yes.addEventListener('click', () => Room.approve(this.#store, meta.kod, s.clientId, id, s.presence).catch((e) => this.#flash(e.message)));
        const no = el('button', 'choice', t('cevrimici.reddet'));
        no.addEventListener('click', () => Room.reject(this.#store, meta.kod, s.clientId, id));
        row.append(yes, no);
        wrap.append(row);
      }
      if (meta.durum === RoomStatus.LOBBY) {
        const start = el('button', 'menu-btn primary', t('cevrimici.baslat'));
        start.disabled = !Room.full(meta);
        start.addEventListener('click', () => this.#start());
        wrap.append(start);
        if (!Room.full(meta)) wrap.append(el('p', 'muted small', t('cevrimici.dolmadi')));
      }
    } else if (!seated) {
      // Misafir: henüz oturmadı
      if (meta.reddedilen?.[s.clientId]) wrap.append(el('p', 'error', t('cevrimici.reddedildi')));
      else if (meta.istekler?.[s.clientId] || this.#requested) wrap.append(el('p', 'detail', t('cevrimici.onay_bekleniyor')));
      else if (meta.durum === RoomStatus.LOBBY) {
        wrap.append(this.#profileFields());
        const send = el('button', 'menu-btn primary', t('cevrimici.istek_gonder'));
        send.addEventListener('click', () => this.#request(null));
        wrap.append(send);
      } else wrap.append(el('p', 'detail', t(mine >= 0 ? 'cevrimici.donuyorsun' : 'cevrimici.basladi_koltuk_sec')));
    } else {
      wrap.append(el('p', 'detail', t('cevrimici.baslamasi_bekleniyor')));
    }
    wrap.append(el('p', 'error', this.#status));
    const back = el('button', 'link-btn', t('cevrimici.ayril'));
    back.addEventListener('click', async () => {
      await Room.leave(this.#store, meta.kod, s.clientId).catch(() => {});
      history.replaceState(null, '', location.pathname);
      this.context.router.show('menu');
    });
    wrap.append(back);
    this.#root.replaceChildren(wrap);
  }

  async #request(seat) {
    const meta = this.#session.meta;
    try {
      const profile = seat === null ? this.#profile() : { name: meta.koltuklar[seat].ad, gender: meta.koltuklar[seat].cinsiyet, look: meta.koltuklar[seat].gorunum ?? null };
      const r = await Room.request(this.#store, meta.kod, { clientId: this.#clientId, ...profile, seat });
      if (r.durum === 'dolu') this.#flash(this.t('cevrimici.dolu'));
      else this.#requested = true;
    } catch (e) {
      this.#flash(e.message);
    }
    this.#renderRoom();
  }

  async #start() {
    const s = this.#session;
    const meta = s.meta;
    try {
      const setup = new GameSetup(meta.mod, Room.players(meta));
      const state = GameState.create(setup, { id: `oda-${meta.kod}`, now: new Date().toISOString() });
      await Room.start(this.#store, meta.kod, s.clientId, state.toJSON());
    } catch (e) {
      this.#flash(e.message);
    }
  }

  async #enterGame() {
    if (this.#starting) return;
    this.#starting = true;
    let game = await this.#session.load();
    for (let i = 0; !game && i < 20; i++) { await new Promise((r) => setTimeout(r, 250)); game = await this.#session.load(); }
    if (!game) { this.#starting = false; this.#flash(this.t('cevrimici.oyun_gelmedi')); return; }
    const state = GameState.fromJSON(game.json);
    this.context.router.show('game', { state, online: this.#session });
  }

  #flash(text) {
    this.#status = text;
    this.#renderRoom();
  }

  onKey(event) {
    if (event.key === 'Escape') this.context.router.show('menu');
  }
}
