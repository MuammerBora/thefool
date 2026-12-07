// BUDALA — Yolcu bilgi kartı
// Kaynaklar, yönelim, bohça, Manevi Yük, Defter ve bekleyen durumlar. Figüre ya da yolcu çipine tıklayınca açılır.

import { el } from '../dom.js';
import { spriteCanvas } from '../../render/CharacterSprites.js';
import { GameConfig } from '../../core/GameConfig.js';
import { AlignmentPerks } from '../../rules/AlignmentPerks.js';
import { Quests } from '../../rules/Quests.js';
import { Wishes } from '../../rules/Wishes.js';

export function playerPanel(p, t, { active = false, place = '', promiseName = null } = {}) {
  const max = GameConfig.resources.max;
  const panel = el('section', 'player-panel');
  panel.style.borderColor = p.color;
  if (active) panel.classList.add('active');

  const head = el('div', 'panel-head');
  head.append(spriteCanvas(p.gender, p.color, 4, p.look), el('strong', null, p.name));
  panel.append(head);
  if (place) panel.append(el('p', 'detail muted', place));

  for (const name of GameConfig.resources.names) {
    const row = el('div', 'stat-row');
    const bar = el('div', 'bar');
    const fill = el('div', 'fill');
    fill.style.width = `${(p.resources.get(name) / max) * 100}%`;
    bar.append(fill);
    row.append(el('span', 'stat-name', name), bar, el('span', 'stat-val', `${p.resources.get(name)}/${max}`));
    panel.append(row);
  }

  panel.append(energyBar(p, t));
  panel.append(alignmentBar(p, t));

  // Tüccar Dostluğu (0-10): ilk alışverişten sonra görünür
  if (p.tradeFriendship > 0) {
    const row = el('div', 'stat-row');
    const bar = el('div', 'bar');
    const fill = el('div', 'fill trade');
    fill.style.width = `${(p.tradeFriendship / GameConfig.merchant.friendshipMax) * 100}%`;
    bar.append(fill);
    row.title = t('ticaret.dostluk_not');
    row.append(el('span', 'stat-name', t('ticaret.dostluk_kisa')), bar, el('span', 'stat-val', `${p.tradeFriendship}/${GameConfig.merchant.friendshipMax}`));
    panel.append(row);
  }

  const extra = el('div', 'stat-extra');
  extra.append(el('span', null, `${t('oyun.bohca')} ${p.bundle.load}/${p.bundle.capacity}`));
  extra.append(el('span', 'muted', bundleBreakdown(p, t)));
  if (p.notoriety > 0) extra.append(el('span', 'error', t(`ticaret.sohret.${Math.min(p.notoriety, 3)}`)));
  if (p.horse) extra.append(el('span', null, t(`harita.at.${p.horse}`)));
  panel.append(extra);
  panel.append(...detailLines(p, t, promiseName));
  return panel;
}

// Enerji barı (0-10): yürüdükçe azalır, dinlenince dolar
export function energyBar(p, t, { compact = false } = {}) {
  const max = GameConfig.character.energy.max;
  const row = el('div', compact ? 'stat-row energy compact' : 'stat-row energy');
  const bar = el('div', 'bar');
  const fill = el('div', 'fill energy');
  fill.style.width = `${(p.energy / max) * 100}%`;
  if (p.energy <= GameConfig.character.energy.tiredAt) fill.classList.add('low');
  bar.append(fill);
  const label = p.energy <= 0 ? t('enerji.bitkin') : (p.energy <= GameConfig.character.energy.tiredAt ? t('enerji.yorgun') : t('enerji.ad'));
  row.append(el('span', 'stat-name', compact ? '⚡' : label), bar, el('span', 'stat-val', `${p.energy}/${max}`));
  row.title = t('enerji.aciklama');
  return row;
}

// Yönelim barı: solda Alageyik, sağda Kurt, ortada çizgi; işaret barın değerinde
export function alignmentBar(p, t, { compact = false } = {}) {
  const max = GameConfig.alignment.max;
  const value = p.alignment.value;
  const wrap = el('div', compact ? 'align-bar compact' : 'align-bar');
  if (!compact) {
    const labels = el('div', 'align-labels');
    labels.append(el('span', 'stag', 'Alageyik'), el('span', 'muted', value === 0 ? t('yonelim.orta') : `${Math.abs(value)}`), el('span', 'wolf', 'Kurt'));
    wrap.append(labels);
  }
  const track = el('div', 'align-track');
  const fill = el('div', `align-fill ${value > 0 ? 'stag' : 'wolf'}`);
  const half = (Math.abs(value) / max) * 50;
  fill.style.width = `${half}%`;
  fill.style.left = value > 0 ? `${50 - half}%` : '50%';
  const mark = el('div', 'align-mark');
  mark.style.left = `${50 - (value / max) * 50}%`;
  track.append(el('div', 'align-mid'), fill, mark);
  wrap.append(track);
  wrap.title = value === 0 ? t('yonelim.orta') : `${value > 0 ? 'Alageyik' : 'Kurt'} ${Math.abs(value)}/${max}`;
  if (!compact) {
    // Açık özellikler ve sıradaki eşik
    const active = AlignmentPerks.active(p);
    wrap.append(el('p', 'small', active.length ? active.map((k) => t(`yonelim.ozellik.${k}`)).join(' · ') : t('yonelim.ozet_yok')));
    const next = AlignmentPerks.nextStep(p);
    if (next) wrap.append(el('p', 'small muted', t('yonelim.sonraki', { n: next.at, ne: next.key === 'hediye' ? next.text : t(`yonelim.ozellik.${next.key}`) })));
  }
  return wrap;
}

// Bohça, Manevi Yük, Defter ve bekleyen etkiler (varsa)
function detailLines(p, t, promiseName) {
  const lines = [];
  const items = p.bundle.items;
  if (items.length) {
    const counts = new Map();
    items.forEach((i) => {
      const name = i.used ? `${i.name} (${t('bohca.kullanildi')})` : i.name;
      counts.set(name, (counts.get(name) ?? 0) + 1);
    });
    const text = [...counts].map(([name, n]) => (n > 1 ? `${name} ×${n}` : name)).join(', ');
    lines.push(el('p', 'detail', `${t('oyun.bohcada')}: ${text}`));
  }
  if (p.bundle.burdens.length) {
    const b = el('p', 'detail neg', `${t('oyun.manevi')}: ${p.bundle.burdens.join(', ')}`);
    b.title = p.bundle.burdens.map((x) => `${x}: ${t(`yuk.aciklama.${x}`)}`).join('\n');
    lines.push(b);
  }
  if (p.promiseTarget) lines.push(el('p', 'detail warn', t('yuk.soz_hedef', { yer: promiseName ?? p.promiseTarget })));
  // Yolculuk dileği: koşullar ✓ ile
  const wish = Wishes.of(p);
  if (wish) {
    const box = el('div', 'detail wish');
    const state = wish.sonuc === null ? '' : wish.sonuc ? ` — ${t('dilek.oldu_kisa')}` : ` — ${t('dilek.olmadi_kisa')}`;
    box.append(el('p', 'detail', `${t('dilek.baslik')}: ${wish.ad}${state}`));
    box.title = wish.aciklama;
    for (const c of Wishes.progress(p)) box.append(el('p', `detail small ${c.ok ? 'pos' : 'muted'}`, `${c.ok ? '✓' : '·'} ${c.metin}`));
    lines.push(box);
  }
  // Görevler: ad, sıradaki yer, ipucu
  for (const q of Quests.active(p)) {
    const line = el('p', 'detail quest', t('gorev.satir', { ad: q.ad, yer: q.hedefAd ?? '?' }));
    line.title = q.ipucu ?? '';
    lines.push(line);
    if (q.ipucu) lines.push(el('p', 'detail small muted', q.ipucu));
  }
  const done = Quests.finishedCount(p);
  if (done) lines.push(el('p', 'detail small muted', t('gorev.biten', { n: done })));
  if (p.journal.length) {
    const journal = el('p', 'detail', `${t('oyun.defter')}: ${p.journal.length} ${t('oyun.iz')}`);
    journal.title = p.journal.join(', ');
    lines.push(journal);
    lines.push(el('p', 'detail muted small', p.journal.join(' · ')));
  }
  const waiting = [];
  if (p.movementPenalty > 0) waiting.push(t('oyun.durum.ceza', { n: p.movementPenalty }));
  if (p.movementPenalty < 0) waiting.push(t('oyun.durum.bonus', { n: -p.movementPenalty }));
  p.rollModifiers.forEach((m) => waiting.push(t('oyun.durum.zar', { n: m.delta > 0 ? `+${m.delta}` : m.delta, tur: m.turnsLeft })));
  if (p.chooseFateCount) waiting.push(t('oyun.durum.kader', { n: p.chooseFateCount }));
  if (p.flags.skipNextMisfortune) waiting.push(t('oyun.durum.kalkan'));
  if (p.mapRights?.returnOnce) waiting.push(t('harita.hak.geri'));
  if (p.mapRights?.bridgeFree) waiting.push(t('harita.hak.kopru'));
  if (p.mapRights?.mountainBonusTurns > 0) waiting.push(t('harita.hak.dag', { n: p.mapRights.mountainBonus }));
  if (waiting.length) lines.push(el('p', 'detail muted', waiting.join(' · ')));
  return lines;
}

// Torba simgesi (piksel): bilgi kartında bohçayı açan düğme için
export function bagIcon(scale = 3) {
  const rows = [
    '....aaaa....',
    '...a.bb.a...',
    '....bbbb....',
    '...cccccc...',
    '..cccccccc..',
    '.cccdccdccc.',
    '.cccccccccc.',
    '.ccdccccdcc.',
    '.cccccccccc.',
    '..cccccccc..',
    '...cccccc...'
  ];
  const colors = { a: '#5a3a22', b: '#8a5a32', c: '#c9965a', d: '#a8743e' };
  const canvas = document.createElement('canvas');
  canvas.width = 12 * scale; canvas.height = rows.length * scale;
  canvas.className = 'bag-icon';
  const ctx = canvas.getContext('2d');
  rows.forEach((row, y) => [...row].forEach((ch, x) => {
    if (!colors[ch]) return;
    ctx.fillStyle = colors[ch];
    ctx.fillRect(x * scale, y * scale, scale, scale);
  }));
  return canvas;
}

// Bohça kareleri: kapasite kadar kare; her eşya yükü kadar kare kaplar (adı ilk karede), Manevi Yük mor, boşlar soluk
export function bundleGrid(p, t) {
  const grid = el('div', 'bag-grid');
  const cap = p.bundle.capacity;
  const cells = [];
  for (const item of p.bundle.items) {
    for (let i = 0; i < item.weight; i++) cells.push({ kind: 'item', name: i === 0 ? item.name : '', first: i === 0, used: item.used });
  }
  for (const burden of p.bundle.burdens) cells.push({ kind: 'burden', name: burden, first: true });
  const total = Math.max(cap, cells.length);
  for (let i = 0; i < total; i++) {
    const c = cells[i];
    const cell = el('div', `bag-cell${c ? ` ${c.kind}` : ' empty'}${c && !c.first ? ' cont' : ''}${i >= cap ? ' over' : ''}`);
    if (c?.name) cell.append(el('span', null, c.name));
    if (c?.first) cell.title = c.name;
    grid.append(cell);
  }
  return grid;
}

// Bohçadaki yükün dökümü: "11 eşya (12 yük) + 2 Manevi Yük"
export function bundleBreakdown(p, t) {
  const items = p.bundle.items;
  const weight = items.reduce((sum, i) => sum + i.weight, 0);
  const burdens = p.bundle.burdens.length;
  return t('bohca.dokum', { n: items.length, yuk: weight, m: burdens });
}
