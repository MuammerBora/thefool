// BUDALA — Karakter görünümü seçici (FAZ 11; FAZ 12'de ortak bileşen oldu)
// Saç, saç rengi, başlık, kıyafet, renk, aksesuar + öne, yana, arkaya yürüyen önizleme.
// Yerel kurulum (PlayerSetupScreen) ve çevrimiçi oda (OnlineScreen) aynı seçiciyi kullanır.
// draft: { gender, look, customized, colorPicked } — seçimler doğrudan draft'a yazılır.

import { el } from '../dom.js';
import { Gender, characterCanvas } from '../../render/CharacterSprites.js';
import { CharacterLook, LOOK_OPTIONS } from '../../render/CharacterLook.js';

const KEYS = ['sac', 'sacRenk', 'baslik', 'kiyafet', 'renk', 'aksesuar'];

// Bir kutu döner; redraw() seçimler ya da cinsiyet değişince yeniden çizer. Kutu sayfadan çıkınca canlandırma durur.
export function lookEditor(t, draft, color) {
  const box = el('div', 'look-editor');
  let cv = null;
  let frame = 0;
  const redraw = () => {
    const g = draft.gender ?? Gender.FEMALE;
    draft.look = CharacterLook.normalize(draft.look ?? CharacterLook.defaults(g, color), g, draft.look?.renk ?? color);
    const look = draft.look;
    const preview = el('div', 'look-preview');
    cv = document.createElement('canvas');
    cv.width = 3 * 16 * 4 + 16; cv.height = 16 * 4;
    cv.className = 'pixel';
    preview.append(cv);
    const rows = [preview];
    for (const key of KEYS) {
      const row = el('div', 'look-row');
      row.append(el('span', 'look-label', t(`kurulum.gorunum.${key}`)));
      const group = el('div', 'look-choices');
      for (const value of LOOK_OPTIONS[key]) {
        const isColor = key === 'renk' || key === 'sacRenk';
        const b = el('button', `look-btn${look[key] === value ? ' selected' : ''}${isColor ? ' swatch' : ''}`, isColor ? '' : t(`kurulum.gorunum.secenek.${value}`));
        if (isColor) { b.style.background = value; b.title = value; }
        b.addEventListener('click', () => {
          draft.look = { ...draft.look, [key]: value };
          draft.customized = true;
          if (key === 'renk') draft.colorPicked = true;
          redraw();
        });
        group.append(b);
      }
      row.append(group);
      rows.push(row);
    }
    box.replaceChildren(...rows);
    paint();
  };
  const paint = () => {
    if (!cv) return;
    const c = cv.getContext('2d');
    c.clearRect(0, 0, cv.width, cv.height);
    const f = [0, 1, 0, 2][frame % 4];
    ['on', 'yan', 'arka'].forEach((dir, i) => c.drawImage(characterCanvas(draft.look, draft.gender ?? Gender.FEMALE, dir, f, 4), i * (16 * 4 + 8), 0));
  };
  let seen = false;
  const timer = setInterval(() => {
    if (box.isConnected) seen = true;
    else if (seen) { clearInterval(timer); return; }
    frame++;
    paint();
  }, 220);
  // Cinsiyet değişince: kişi henüz bir şey seçmediyse o cinsiyetin varsayılan görünümü
  const setGender = (gender) => {
    const changed = draft.gender !== gender;
    draft.gender = gender;
    if (changed && !draft.customized) draft.look = CharacterLook.defaults(gender, color);
    redraw();
  };
  redraw();
  return { element: box, redraw, setGender, stop: () => clearInterval(timer) };
}
