// BUDALA — Mini düello (FAZ 11.5, VARSAYILAN; kullanıcı onayladı). Bir kez yazıldı, her konuşmada kullanılabilir.
// Üç el. Her elde yolcu Saldır / Savuş / Bekle seçer; rakip de gizlice birini seçer.
// Güç: zar (1-6) + Güç/3 (aşağı yuvarlanır) + yönelim (Kurt 9+: Saldır'da +1, Alageyik 9+: Savuş'ta +1)
//      + duruş üstünlüğü (+2): Saldır, Bekle'yi; Bekle, Savuş'u; Savuş, Saldır'ı yener.
// Rakip: zar + rakip gücü/3. Eşitlikte el kimsenin değildir. Üç elde çok el alan kazanır (eşitse berabere = kaybetmez, kazanmaz).
// Ölüm yok; ödül ve bedel veriden gelir (düello tanımında kazan / kaybet / berabere).

import { AlignmentPerks } from './AlignmentPerks.js';
import { GameConfig } from '../core/GameConfig.js';
import { itemBonus } from './CardRequirements.js';

export const DuelMove = Object.freeze({ ATTACK: 'saldir', DODGE: 'savus', WAIT: 'bekle' });
const BEATS = Object.freeze({ saldir: 'bekle', bekle: 'savus', savus: 'saldir' });
const MOVES = Object.values(DuelMove);

export class Duel {
  // def: { rakip, guc, eller?, kazan, kaybet, berabere? }
  static start(def) {
    return { rakip: def.rakip, guc: def.guc ?? 4, eller: def.eller ?? 3, el: 0, biz: 0, onlar: 0, gecmis: [], bitti: false, sonuc: null, def };
  }

  // Bir el oynar. Dönen: { el, hamle, rakipHamle, bizim, onlarin, kazanan: 'biz'|'onlar'|null, bitti, sonuc }
  static round(duel, player, move, rng = Math.random) {
    if (duel.bitti) throw new Error('Düello bitti.');
    if (!MOVES.includes(move)) throw new Error(`Geçersiz hamle: ${move}`);
    const theirs = MOVES[Math.floor(rng() * MOVES.length) % MOVES.length];
    const die = () => 1 + Math.floor(rng() * 6) % 6;
    const at = GameConfig.alignment.perks.cardOptionAt;
    let ours = die() + Math.floor((player.resources.get('Güç') + itemBonus(player, 'Güç')) / 3); // Bıçak/Silah
    if (move === DuelMove.ATTACK && AlignmentPerks.level(player, 'Kurt') >= at) ours += 1;
    if (move === DuelMove.DODGE && AlignmentPerks.level(player, 'Alageyik') >= at) ours += 1;
    let them = die() + Math.floor(duel.guc / 3);
    if (BEATS[move] === theirs) ours += 2;
    if (BEATS[theirs] === move) them += 2;
    const winner = ours > them ? 'biz' : them > ours ? 'onlar' : null;
    if (winner === 'biz') duel.biz += 1;
    if (winner === 'onlar') duel.onlar += 1;
    duel.el += 1;
    const r = { el: duel.el, hamle: move, rakipHamle: theirs, bizim: ours, onlarin: them, kazanan: winner };
    duel.gecmis.push(r);
    const left = duel.eller - duel.el;
    if (left === 0 || duel.biz > duel.onlar + left || duel.onlar > duel.biz + left) {
      duel.bitti = true;
      duel.sonuc = duel.biz > duel.onlar ? 'kazan' : duel.onlar > duel.biz ? 'kaybet' : 'berabere';
    }
    return { ...r, bitti: duel.bitti, sonuc: duel.sonuc };
  }
}
