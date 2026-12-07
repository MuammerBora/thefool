// BUDALA — Oyun Radyosu (FAZ 11.9.1, kullanıcı): ekranın solunda küçük çalar.
// Kullanıcının parçaları ve oyunun ürettiği müzikler tek listede; karışık ya da sırayla çalar, listeden de seçilir.
// Kural bilmez; yalnız AudioManager'ın radyosunu yönetir.

import { el } from '../dom.js';

export function radioWidget(t, audio, { compact = false } = {}) {
  const root = el('div', `radio-widget${compact ? ' compact' : ''}`);
  if (!audio) return root;
  let listOpen = false;
  // Oyunda dar ekranda (telefon) kapalı başlar: yalnız küçük bir "♪" düğmesi; dokununca açılır
  let collapsed = compact && ((globalThis.innerWidth ?? 1000) < 700 || (globalThis.innerHeight ?? 1000) < 520);
  const name = (tr) => (tr?.uret ? t(`ses.kanal.${tr.uret}`) : tr?.ad ?? '');
  const act = (fn) => () => { audio.unlock(); fn(); draw(); };

  const draw = () => {
    const cur = audio.currentTrack;
    const paused = audio.radioPaused;
    root.replaceChildren();
    root.classList.toggle('collapsed', collapsed);
    if (collapsed) {
      const b = el('button', 'choice radio-btn', paused ? '♪ ❚❚' : '♪');
      b.title = t('radyo.baslik');
      b.addEventListener('click', () => { collapsed = false; draw(); });
      root.append(b);
      return;
    }
    const head = el('div', 'radio-head');
    head.append(el('span', 'radio-title', t('radyo.baslik')));
    if (compact) {
      const min = el('button', 'choice radio-btn radio-min', '–');
      min.title = t('radyo.kucult');
      min.addEventListener('click', () => { collapsed = true; listOpen = false; draw(); });
      head.append(min);
    }
    const now = el('div', `radio-now${paused ? ' paused' : ''}`);
    now.append(el('span', 'radio-note', paused ? '❚❚' : '♪'), el('span', 'radio-name', name(cur)));
    const row = el('div', 'radio-buttons');
    const btn = (label, title, fn, on = false) => {
      const b = el('button', `choice radio-btn${on ? ' selected' : ''}`, label);
      b.title = title;
      b.addEventListener('click', act(fn));
      row.append(b);
    };
    btn('⏮', t('radyo.onceki'), () => audio.prevTrack());
    btn(paused ? '▶' : '❚❚', paused ? t('radyo.cal') : t('radyo.durdur'), () => audio.toggleRadio());
    btn('⏭', t('radyo.sonraki'), () => audio.nextTrack());
    btn('⤮', t('radyo.karisik'), () => audio.setShuffle(!audio.radioShuffle), audio.radioShuffle);
    btn('☰', t('radyo.liste'), () => { listOpen = !listOpen; }, listOpen);
    root.append(head, now, row);
    if (listOpen) {
      const list = el('div', 'radio-list');
      const tracks = audio.tracks;
      const group = (title, items) => {
        if (!items.length) return;
        list.append(el('p', 'radio-group', title));
        for (const tr of items) {
          const b = el('button', `radio-item${tr.id === cur?.id ? ' selected' : ''}`, `${tr.id === cur?.id && !paused ? '♪ ' : ''}${name(tr)}`);
          b.addEventListener('click', act(() => audio.playTrack(tr.id)));
          list.append(b);
        }
      };
      group(t('radyo.parcalar'), tracks.filter((x) => x.dosya));
      group(t('radyo.uretilen'), tracks.filter((x) => x.uret));
      root.append(list);
    }
  };
  // Ekrandan kalkınca dinlemeyi bırakır (sızıntı olmasın)
  let seen = false;
  const off = audio.onRadioChange(() => {
    if (root.isConnected) { seen = true; draw(); } else if (seen) off();
  });
  root.dispose = off;
  draw();
  return root;
}
