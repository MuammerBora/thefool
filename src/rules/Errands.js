// BUDALA — Ricalar: emanet götürme (FAZ 7, Claude önerdi, kullanıcı onayladı)
// Köy ya da kasabada yürüyüşünü bitiren yolcuya bazen bir rica gelir: "Şu emaneti X'e götürür müsün?"
// - Kabul edersen bohçana 1 yüklük "Emanet" girer (hedefi üstünde yazar). Aynı anda tek emanet.
// - (2026-12-05) Emaneti bekleyen kişi (5 alıcıdan biri) kabulde belirlenir. Hedefe varınca (geçerken de) yürüyüş orada durur
//   ve alıcıyla konuşma açılır; emanet diyalogda verilince teslim olur: +2 İtibar, +1 Alageyik, rastgele bir hediye eşya.
// - Kurt yolu: emaneti açıp içindekini alabilirsin (rastgele eşya, +1 Kurt, -1 İtibar, -3 İrade); rica biter.
//   Hedefteki "!" kırmızı ve sabit olur (player.story.acikEmanet). Yine oraya gidilirse yürüyüş durur, sahibiyle yüzleşilir.
// - Emanet bırakılır ya da takas edilirse rica onu taşıyana geçer (hedef eşyanın üstünde).
// Sayılar GameConfig.errands içinde.

import { GameConfig } from '../core/GameConfig.js';
import { ItemCatalog } from '../items/ItemCatalog.js';

export const ERRAND_ITEM = 'emanet';
const SETTLEMENTS = new Set(['village', 'town', 'bigtown']);

export class Errands {
  #graph;
  #rng;

  constructor(graph, rng = Math.random) {
    this.#graph = graph;
    this.#rng = rng;
  }

  static carried(player) {
    return player.bundle.items.find((i) => i.id === ERRAND_ITEM && i.hedef) ?? null;
  }

  // (kullanıcı, 2026-12-06) Emanet kavşağa bırakılamaz: Alageyik de Kurt gibi ondan kurtulup kazanç sağlayamaz.
  // Fazla yük ya da köprü başında da emanet ancak bohçada başka eşya kalmadıysa bırakılır.
  static droppable(player, itemId, { voluntary = false } = {}) {
    if (itemId !== ERRAND_ITEM) return true;
    if (voluntary) return false;
    return player.bundle.items.every((i) => i.id === ERRAND_ITEM);
  }

  // Açılmış emanetin sahibi (kırmızı "!"): { hedef, alici } | null
  static opened(player) {
    return player.story?.acikEmanet ?? null;
  }

  // Yolcuyu durduracak yerler: taşınan emanetin hedefi ve açılmış emanetin sahibinin yeri
  static stopNodes(player) {
    return [Errands.carried(player)?.hedef, Errands.opened(player)?.hedef].filter(Boolean);
  }

  // Sürtüşmede kazanmak için gereken Güç (yerin türüne göre)
  static fightPower(graph, nodeId) {
    const f = GameConfig.errands.fight;
    const node = nodeId ? graph.getNode(nodeId) : null;
    if (node?.kind === 'bigtown') return f.hardDistricts.includes(node.id) ? f.cityHard : f.city;
    if (node?.kind === 'town') return f.town;
    return f.village[Math.max(3, Math.min(5, node?.layer ?? 3))];
  }

  static recipientOf(errand) {
    const list = GameConfig.errands.recipients;
    if (errand?.alici && list.includes(errand.alici)) return errand.alici;
    const key = String(errand?.hedef ?? '');
    return list[[...key].reduce((s, ch) => s + ch.charCodeAt(0), 0) % list.length]; // eski kayıtlar
  }

  // Yönlü yollarla en yakın yerleşimler (kutu sayısına göre), başlangıç hariç
  nearestSettlements(fromId, limit = 3) {
    const start = this.#graph.canonicalId(fromId);
    const dist = new Map([[start, 0]]);
    const queue = [start];
    while (queue.length) {
      queue.sort((a, b) => dist.get(a) - dist.get(b));
      const node = queue.shift();
      for (const exit of this.#graph.exitsFrom(node)) {
        const d = dist.get(node) + (this.#graph.getRoad(exit.code)?.steps ?? 1);
        const to = this.#graph.canonicalId(exit.toward);
        if (!dist.has(to) || d < dist.get(to)) { dist.set(to, d); queue.push(to); }
      }
    }
    return [...dist.entries()]
      .filter(([id]) => id !== start && SETTLEMENTS.has(this.#graph.getNode(id)?.kind))
      .sort((a, b) => a[1] - b[1])
      .slice(0, limit)
      .map(([id, d]) => ({ id, name: this.#graph.getNode(id).name, distance: d }));
  }

  // Yürüyüş bitince: alıcıyla buluşma ve (sırası gelene) yeni rica.
  // Dönen: { delivered: [], meet: null | { playerIndex, tur: 'teslim'|'yuzlesme', alici, interactionId } }
  onArrive(state, party) {
    const move = state.move;
    const delivered = [];
    let meet = null;
    for (const member of party) {
      const here = member.position.nodeId ? this.#graph.canonicalId(member.position.nodeId) : null;
      if (!here || !move?.trail?.length) continue;
      const errand = Errands.carried(member);
      const opened = Errands.opened(member);
      if (errand && errand.hedef === here) {
        const alici = Errands.recipientOf(errand);
        meet = { playerIndex: member.index, tur: 'teslim', alici, interactionId: `rica_${alici}_1` };
      } else if (opened && opened.hedef === here) {
        meet = { playerIndex: member.index, tur: 'yuzlesme', alici: opened.alici, interactionId: `rica_${opened.alici}_yuz` };
      }
      if (meet) break;
    }
    const leader = state.currentPlayer;
    const nodeId = leader.position.nodeId ? this.#graph.canonicalId(leader.position.nodeId) : null;
    const node = nodeId ? this.#graph.getNode(nodeId) : null;
    // (FAZ 11.9.2, kullanıcı) Üç emanet açan "Emanet Hırsızı": artık kimse emanet bırakmaz
    if (move && node && SETTLEMENTS.has(node.kind) && !leader.finished && !Errands.carried(leader) && !leader.story?.flags?.emanet_hain
      && !delivered.some((d) => d.playerIndex === leader.index) && this.#rng() < GameConfig.errands.offerChance) {
      const options = this.nearestSettlements(nodeId);
      if (options.length) {
        const target = options[Math.floor(this.#rng() * options.length) % options.length];
        move.errandOffer = { playerIndex: leader.index, from: nodeId, fromName: node.name, to: target.id, toName: target.name, distance: target.distance };
      }
    }
    return { delivered, meet };
  }

  // Diyalogda emanet verildi
  deliver(state, player) {
    const errand = Errands.carried(player);
    if (!errand) return null;
    state.addLog('rica_teslim', { yolcu: player.index, hedef: errand.hedef });
    return this.#deliver(player, errand);
  }

  // Açılmış emanetin sahibiyle yüzleşme bitti: kırmızı "!" kalkar
  static settleOpened(player) {
    if (player.story) delete player.story.acikEmanet;
  }

  #deliver(player, errand) {
    player.bundle.removeItem(errand.id);
    const r = GameConfig.errands.reward;
    const itibar = player.resources.add('İtibar', r.itibar);
    const alageyik = player.alignment.add('Alageyik', r.alageyik);
    let gift = null;
    if (r.gift) {
      const item = ItemCatalog.all().length ? ItemCatalog.randomFind(this.#rng, { exclude: ['kucuk_sandik', ERRAND_ITEM] }) : null;
      if (item && player.bundle.addItem(item)) gift = item;
    }
    const toName = this.#graph.getNode(errand.hedef)?.name ?? errand.hedef;
    return { toName, itibar, alageyik, gift };
  }

  offer(state) {
    const o = state.move?.errandOffer;
    return o && o.playerIndex === state.currentPlayerIndex && state.move.settled ? o : null;
  }

  // Kabul edilemiyorsa sebebi
  acceptProblem(state) {
    const o = this.offer(state);
    if (!o) return 'yok';
    const p = state.players[o.playerIndex];
    if (Errands.carried(p)) return 'zaten_var';
    if (!p.bundle.canAdd(1)) return 'yer_yok';
    return null;
  }

  accept(state) {
    const problem = this.acceptProblem(state);
    if (problem) throw new Error(`Rica kabul edilemez (${problem}).`);
    const o = state.move.errandOffer;
    const p = state.players[o.playerIndex];
    const base = ItemCatalog.create(ERRAND_ITEM);
    const list = GameConfig.errands.recipients;
    const alici = list[Math.floor(this.#rng() * list.length) % list.length];
    p.bundle.addItem({ ...base, name: `${base.name}: ${o.toName}`, hedef: o.to, alici });
    // Hedef sisliyse yalnız o yerleşim haritada belirir (yolu değil) — kullanıcı isteği, 2026-12-05
    if (!p.fog.nodes.includes(o.to)) p.fog.nodes.push(o.to);
    state.move.errandOffer = null;
    state.addLog('rica', { yolcu: p.index, hedef: o.to });
    return o;
  }

  // Kurt yolu: emaneti aç, içindekini al (rica biter). Kurt barı en az open.kurtAt olmalı.
  static canOpen(player) {
    return Boolean(Errands.carried(player)) && player.alignment.get('Kurt') >= GameConfig.errands.open.kurtAt;
  }

  open(state, player) {
    if (!Errands.canOpen(player)) throw new Error('Emanet açılamaz.');
    const errand = Errands.carried(player);
    player.bundle.removeItem(errand.id);
    // (FAZ 11.9.2, kullanıcı) Açılan emanetler sayılır; eşikte ün: Emanet Hırsızı (Mibo'da emanet sahipleri yolunu keser)
    const story = (player.story ??= {});
    story.emanetIhanet = (story.emanetIhanet ?? 0) + 1;
    if (story.emanetIhanet >= GameConfig.errands.traitorAt) (story.flags ??= {}).emanet_hain = true;
    (player.story ??= {}).acikEmanet = { hedef: errand.hedef, alici: Errands.recipientOf(errand) };
    const c = GameConfig.errands.open;
    const kurt = player.alignment.add('Kurt', c.kurt);
    const itibar = player.resources.add('İtibar', c.itibar);
    const irade = player.resources.add('İrade', c.irade);
    const item = ItemCatalog.all().length ? ItemCatalog.randomFind(this.#rng, { exclude: ['kucuk_sandik', ERRAND_ITEM] }) : null;
    const got = item && player.bundle.addItem(item) ? item : null;
    const iz = 'Emaneti Açtın';
    if (!player.journal.includes(iz)) player.journal.push(iz);
    state.addLog('emanet_acildi', { yolcu: player.index });
    return { item: got, kurt, itibar, irade };
  }

  decline(state) {
    if (state.move) state.move.errandOffer = null;
  }
}
