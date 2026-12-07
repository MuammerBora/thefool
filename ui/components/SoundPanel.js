// BUDALA — Ses paneli (FAZ 11): Müzik / Doğa sesleri / Oyun efektleri düzeyleri ve radyo kanalı.
// Hem Ayarlar ekranında hem oyunda (üst çubuktaki "Ses" düğmesi) kullanılır. Değişiklik anında kaydedilir ve duyulur.

import { el } from '../dom.js';
import { radioWidget } from './RadioWidget.js';

export function soundPanel(t, settings, audio, onChange = () => {}) {
  const box = el('div', 'sound-panel');
  const draw = () => {
    box.replaceChildren();
    const on = settings.get('sound') !== false;
    const master = el('div', 'choice-group');
    for (const [value, text] of [[true, t('genel.acik')], [false, t('genel.kapali')]]) {
      const b = el('button', `choice${on === value ? ' selected' : ''}`, text);
      b.addEventListener('click', () => { settings.set('sound', value); audio?.unlock(); audio?.applySettings(); draw(); onChange(); });
      master.append(b);
    }
    const head = el('div', 'setting-row');
    head.append(el('span', 'setting-label', t('ses.hepsi')), master);
    box.append(head);
    for (const [key, label, hint, def] of [
      ['musicVolume', t('ses.muzik'), t('ses.muzik_not'), 64],
      ['natureVolume', t('ses.doga'), t('ses.doga_not'), 45],
      ['sfxVolume', t('ses.efekt'), t('ses.efekt_not'), 80]
    ]) {
      const row = el('div', 'sound-row');
      const value = Number(settings.get(key) ?? def);
      const top = el('div', 'sound-row-top');
      const num = el('span', 'muted', `${value}%`);
      top.append(el('strong', null, label), num);
      const range = el('input', 'sound-range');
      range.type = 'range'; range.min = '0'; range.max = '100'; range.step = '1'; range.value = String(value);
      range.disabled = !on;
      range.addEventListener('input', () => {
        settings.set(key, Number(range.value));
        num.textContent = `${range.value}%`;
        audio?.unlock(); audio?.applySettings();
        if (key === 'sfxVolume') audio?.play('secim');
      });
      row.append(top, el('p', 'muted small', hint), range);
      box.append(row);
    }
    const radio = el('div', 'sound-row');
    radio.append(el('strong', null, t('ses.radyo')), radioWidget(t, audio), el('p', 'muted small', t('ses.uretilen_not')));
    box.append(radio);
  };
  draw();
  return box;
}
