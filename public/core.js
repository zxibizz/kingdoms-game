// The battle rules, without the browser: a fixed step, a seeded random, state as plain data.
// World: x in [-W, W] (left..right), z in [-L, L]; the player is team 0 at z > 0 (bottom of the screen), the
// opponent is team 1 at z < 0. A river crosses at |z| < RIVER; ground units cross only on the two bridges.
//
// A card in a deck is { id, lvl, evo?, seal? }: `lvl` 1–3 scales health and damage (`levelScale`); at level 3 the
// card is one of its two evolutions (`evo` 'a' or 'b', see EVOS — each changes a rule, not a number); a seal
// (SEALS) is a rule the player has put on that one card. Functions that take a card also take a bare id (level 1).

export const STEP = 1 / 30;
export const W = 4.6, L = 8.4, RIVER = 0.75, BRIDGES = [-2.6, 2.6], BRIDGE_HALF = 0.62;
export const FIGHT_TIME = 90, OVERTIME = 45, ENERGY_MAX = 10, ENERGY_RATE = 1 / 2.0, HAND = 4, SPEED_K = 1.15;
export const TOWERS = { sideX: 1.8, sideZ: 6.25, castleZ: 6.95 };
import { TOWER_KINDS, MARCH_TIME, DEPLOY_Z, RUIN_R, prepRoad, nearOnRoad, roadAt } from './march.js';
export const TOKEN_CAP = 12;                              // living summoned units a side: a summon over it is skipped

// ---------- cards ----------
// kind: unit | building | spell. Stats are level 1. Distances are world units, times seconds.
// onlyStruct: attacks only towers and buildings; swims: crosses the river anywhere; token: summoned, never in a deck.
export const CARDS = {
  knight:     { kind: 'unit', cost: 3, hp: 620, dmg: 75, rate: 1.1, range: 0.55, speed: 1.15, r: 0.27 },
  archer:     { kind: 'unit', cost: 3, hp: 260, dmg: 60, rate: 1.0, range: 4.2, speed: 1.15, r: 0.25, hitsAir: true },
  brute:      { kind: 'unit', cost: 5, hp: 1550, dmg: 150, rate: 1.6, range: 0.62, speed: 0.85, r: 0.36 },
  cloudmage:  { kind: 'unit', cost: 4, hp: 380, dmg: 85, rate: 1.5, range: 3.0, speed: 1.2, r: 0.3, air: true, hitsAir: true, splash: 0.7 },
  gang:       { kind: 'unit', cost: 3, count: 3, hp: 150, dmg: 45, rate: 0.9, range: 0.45, speed: 1.55, r: 0.2 },
  battlemage: { kind: 'unit', cost: 4, hp: 420, dmg: 130, rate: 1.7, range: 4.8, speed: 1.05, r: 0.27, hitsAir: true },
  shield:     { kind: 'unit', cost: 4, hp: 1300, dmg: 50, rate: 1.2, range: 0.55, speed: 0.9, r: 0.3 },
  axe:        { kind: 'unit', cost: 4, hp: 480, dmg: 110, rate: 1.6, range: 4.0, speed: 1.05, r: 0.27, splash: 0.5 },
  sieger:     { kind: 'unit', cost: 5, hp: 2100, dmg: 170, rate: 1.8, range: 0.62, speed: 0.8, r: 0.38, onlyStruct: true },
  mender:     { kind: 'unit', cost: 3, hp: 380, dmg: 35, rate: 1.4, range: 3.6, speed: 1.05, r: 0.26, hitsAir: true, heal: 70, healEvery: 2, healR: 2 },
  lich:       { kind: 'unit', cost: 5, hp: 520, dmg: 75, rate: 1.5, range: 4.4, speed: 0.95, r: 0.28, hitsAir: true, summonEvery: 6 },
  revenant:   { kind: 'unit', cost: 3, hp: 560, dmg: 70, rate: 1.2, range: 0.55, speed: 1.1, r: 0.27, revives: 1 },
  marksman:   { kind: 'unit', cost: 4, hp: 250, dmg: 190, rate: 2.4, range: 5.6, speed: 1.0, r: 0.25, hitsAir: true },
  prowler:    { kind: 'unit', cost: 3, hp: 430, dmg: 95, rate: 0.9, range: 0.5, speed: 1.75, r: 0.24, swims: true },
  servant:    { kind: 'unit', cost: 0, hp: 110, dmg: 40, rate: 1.0, range: 0.45, speed: 1.4, r: 0.2, token: true },
  catapult:   { kind: 'building', cost: 4, hp: 900, life: 30, dmg: 120, rate: 2.6, range: 6.5, minRange: 1.4, splash: 0.9, r: 0.45 },
  watchtower: { kind: 'building', cost: 4, hp: 1000, life: 35, dmg: 55, rate: 0.8, range: 5.5, hitsAir: true, r: 0.45 },
  barracks:   { kind: 'building', cost: 4, hp: 1300, life: 30, r: 0.5, spawnEvery: 4 },
  starfall:   { kind: 'spell', cost: 4, radius: 1.6, dmg: 280, towerShare: 0.35 },
  blessing:   { kind: 'spell', cost: 3, radius: 1.8, heal: 300 },
  coldsnap:   { kind: 'spell', cost: 4, radius: 1.7, freeze: 3 },
};
export const START_DECK = ['knight', 'archer', 'brute', 'cloudmage', 'gang', 'battlemage', 'catapult', 'starfall'];
export const levelScale = (lvl) => [1, 1, 1.25, 1.5][lvl] || 1;
// The two evolutions of every card (level 3). The rules live where they act: search for 'card:a' / 'card:b'.
export const EVOS = Object.keys(CARDS).filter(id => !CARDS[id].token);

export const RELICS = ['freeFirst', 'slowSpells', 'fallenGang', 'castleAwake', 'buildToRiver', 'towerEnergy'];

// ---------- seals ----------
// One per card. The value says which cards a seal may go on (a seal that would do nothing there is not offered).
export const SEALS = {
  cheap: () => true,                                   // costs 1 less
  twin: (c) => c.kind === 'unit',                      // twice as many come out, costs 2 more
  blast: (c) => c.kind !== 'spell',                    // explodes when killed
  drop: (c) => c.kind !== 'spell',                     // may be placed on the enemy half, up to the towers' line
  rime: (c, id) => (c.kind === 'unit' && !c.onlyStruct) || id === 'catapult' || id === 'watchtower' || id === 'starfall',   // its hits slow
  leech: (c) => c.kind === 'unit',                     // heals itself for a share of the damage it deals
  echo: () => true,                                    // once played it is the next card again
  armor: (c) => c.kind !== 'spell',                    // enters with a shield against two hits
  opener: () => true,                                  // always in the opening hand
};
export const sealOk = (seal, id) => !!(SEALS[seal] && CARDS[id] && !CARDS[id].token && SEALS[seal](CARDS[id], id));
const asCard = (card, lvl) => (typeof card === 'string' ? { id: card, lvl: lvl || 1 } : card);
export const cardCost = (card) => { const k = asCard(card); return Math.max(1, CARDS[k.id].cost - (k.seal === 'cheap' ? 1 : 0) + (k.seal === 'twin' ? 2 : 0)); };

// ---------- random ----------
export function rng(seed) {
  let a = seed >>> 0 || 1;
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---------- setup ----------
// opts: { seed, decks: [ [card], [card] ], relics: [[...], []], towerHp: [mult, mult], regen: [mult, mult], power: [mult, mult]
//         (health and damage of everything a side puts on the field),
//         boss: null | 'builder' | 'draft' | 'fog' | 'baron', skipBonus: bool, castleHp: [mult, mult] }
export function newFight(opts = {}) {
  const r = rng(opts.seed ?? 1);
  const start = () => START_DECK.map(id => ({ id, lvl: 1 }));
  // shuffled; cards with the Vanguard seal come first, in deck order (so they are the opening hand)
  const decks = (opts.decks || [start(), start()]).map(d => { const sh = shuffle(d.slice(), r); return [...d.filter(c => c.seal === 'opener'), ...sh.filter(c => c.seal !== 'opener')]; });
  const S = {
    t: 0, over: false, overtime: false, winner: -1, seq: 1, rnd: r,
    boss: opts.boss || null, relics: opts.relics || [[], []],
    energy: (opts.startEnergy || [5, 5]).slice(), regen: (opts.regen || [1, 1]).slice(), power: (opts.power || [1, 1]).slice(), played: [0, 0],
    decks, hand: decks.map(d => d.slice(0, HAND)), queue: decks.map(d => d.slice(HAND)),
    towers: [], units: [], builds: [], shots: [], zones: [], fx: [], fxBase: 0, flags: [0, 0], log: [],   // fx: the last events; fxBase: how many older ones were dropped
    bossTimer: 35, march: null,
  };
  if (opts.level) return marchSetup(S, opts);
  if (S.boss === 'baron') S.regen[1] *= 1.15;
  for (const team of [0, 1]) {
    const sz = team === 0 ? 1 : -1, hm = (opts.towerHp || [1, 1])[team], cm = (opts.castleHp || [1, 1])[team] * (S.boss === 'baron' && team === 1 ? 1.35 : 1);
    for (const sx of [-1, 1]) S.towers.push(tower(S, team, 'side', sx * TOWERS.sideX, sz * TOWERS.sideZ, 1700 * hm));
    S.towers.push(tower(S, team, 'castle', 0, sz * TOWERS.castleZ, 2700 * hm * cm));
    if (S.relics[team].includes('castleAwake')) S.towers[S.towers.length - 1].awake = true;
  }
  if (opts.skipBonus) { const t = S.towers.find(t => t.team === 1 && t.kind === 'side' && t.x < 0); t.hp = t.maxHp * 0.5; }
  return S;
}
// The march (march.js): the player (team 0) has no towers; the map's defences are team 1's towers, its castle at the top.
// opts.level: a map of LEVELS; opts.defence: { hp, dmg } multipliers on top of the map's own (stakes)
function marchSetup(S, opts) {
  const lv = opts.level, df = opts.defence || { hp: 1, dmg: 1 };
  S.march = { name: opts.levelName || '', roads: lv.roads.map(prepRoad), time: lv.time || MARCH_TIME, rule: lv.rule || null, guards: [] };
  const add = (k, x, z, hpK = 1) => {
    const K = TOWER_KINDS[k], hp = K.hp * lv.hp * df.hp * hpK;
    const t = { id: S.seq++, team: 1, kind: k === 'castle' ? 'castle' : k, x, z, hp, maxHp: hp, r: K.r, range: K.range, dmg: K.dmg * lv.dmg * df.dmg, rate: K.rate, cd: 0.8,
      awake: true, hitsAir: !!K.hitsAir, splash: K.splash || 0, lob: !!K.lob, slowHit: K.slowHit || 0, structure: true, stun: 0, frozen: 0, hitT: -99 };
    if (K.spawnEvery) {
      const near = S.march.roads.map(r => nearOnRoad(r, x, z)).sort((a, b) => a.d - b.d)[0];
      Object.assign(t, { spawnEvery: K.spawnEvery, spT: 2, guard: K.guard, guards: K.guards, cap: K.cap, home: { x: near.x, z: near.z } });
      if (!S.march.guards.includes(K.guard)) S.march.guards.push(K.guard);
    }
    S.towers.push(t); return t;
  };
  for (const t of lv.towers) add(t.k, t.x, t.z);
  const c = lv.castle || { x: 0, z: -TOWERS.castleZ };
  add('castle', c.x, c.z, lv.castleHp || 1);
  if (S.march.rule === 'bell') { S.bossTimer = 14; if (!S.march.guards.includes('gang')) S.march.guards.push('gang'); }
  return S;
}
function shuffle(a, r) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function tower(S, team, kind, x, z, hp) {
  const castle = kind === 'castle';
  return { id: S.seq++, team, kind, x, z, hp, maxHp: hp, r: castle ? 0.95 : 0.55, range: castle ? 5.0 : 4.5, dmg: castle ? 90 : 60, rate: castle ? 1.0 : 0.9, cd: 0.5, awake: !castle, hitsAir: true, structure: true, stun: 0, frozen: 0 };
}

// ---------- placing a card ----------
export function zoneOk(S, team, card, x, z) {
  const k = asCard(card), c = CARDS[k.id]; if (!c) return false;
  if (c.kind === 'spell') return Math.abs(x) <= W && Math.abs(z) <= L;
  if (Math.abs(x) > W - 0.3 || Math.abs(z) > L - 0.3) return false;
  if (S.march) {
    // below the deploy line, around a broken tower (Landing: anywhere on the near bank); never in the water
    if (Math.abs(z) < RIVER + 0.2 || blocked(S, x, z, c.r || 0.3)) return false;
    if (z >= DEPLOY_Z) return true;
    if (k.seal === 'drop' && z > RIVER + 0.2) return true;
    return S.towers.some(t => t.hp <= 0 && t.kind !== 'castle' && Math.hypot(t.x - x, t.z - z) < RUIN_R);
  }
  const own = team === 0 ? z : -z;                 // distance into own half
  const minOwn = c.kind === 'building' && !S.relics[team].includes('buildToRiver') ? 2.0 : RIVER + 0.2;
  if (own >= minOwn) return !blocked(S, x, z, c.r || 0.3);
  if (own > -RIVER - 0.2 || own < -4.2) return false;       // the river; the enemy's back half
  if (k.seal === 'drop') return !blocked(S, x, z, c.r || 0.3);   // Landing: the enemy half up to the towers' line
  // past a broken enemy side tower the lane on that side opens up to the middle of the enemy half
  if (c.kind === 'unit') {
    const side = x < 0 ? -1 : 1, enemySide = S.towers.find(t => t.team !== team && t.kind === 'side' && Math.sign(t.x) === side);
    if (enemySide && enemySide.hp <= 0) return true;
  }
  return false;
}
function blocked(S, x, z, r) { return S.towers.some(t => t.hp > 0 && Math.hypot(t.x - x, t.z - z) < t.r + r) || S.builds.some(b => Math.hypot(b.x - x, b.z - z) < b.r + r); }

export function costOf(S, team, card) {
  if (S.relics[team].includes('freeFirst') && S.played[team] === 0) return 0;
  return cardCost(card);
}
// Plays the hand card at index i; returns true when it was played.
export function play(S, team, i, x, z) {
  if (S.over) return false;
  const h = S.hand[team][i]; if (!h) return false;
  const cost = costOf(S, team, h);
  if (S.energy[team] + 1e-9 < cost || !zoneOk(S, team, h, x, z)) return false;
  S.energy[team] -= cost; S.played[team]++;
  // cycle: the next card fills the slot, the played one goes to the back of the queue (Echo: to its front)
  if (h.seal === 'echo') { const next = S.queue[team].shift(); S.queue[team].unshift(h); S.hand[team][i] = next || S.queue[team].shift(); }
  else { S.queue[team].push(h); S.hand[team][i] = S.queue[team].shift(); }
  spawn(S, team, h, 0, x, z);
  S.log.push({ t: S.t, team, card: h.id, x, z });
  return true;
}
// Puts a card's units, building or spell on the field. `count` forces the number of units (tokens: one at a time);
// `extra` marks a summoned unit: { token: true, owner: id of the summoner }.
export function spawn(S, team, card, lvl, x, z, count = 0, extra = null) {
  const k = asCard(card, lvl), id = k.id, c = CARDS[id], m = levelScale(k.lvl) * S.power[team], token = !!(extra && extra.token);
  const evo = k.lvl >= 3 && !token ? (k.evo || 'a') : '', ek = evo ? id + ':' + evo : '', seal = token ? '' : (k.seal || '');
  if (c.kind === 'spell') return castSpell(S, team, k, ek, seal, x, z, m);
  const blocks = seal === 'armor' ? 2 : 0;
  if (c.kind === 'building') {
    const b = { id: S.seq++, team, card: id, lvl: k.lvl, ek, seal, x, z, hp: c.hp * m, maxHp: c.hp * m, r: c.r, life: c.life, age: 0, range: c.range || 0, minRange: c.minRange || 0, dmg: (c.dmg || 0) * m, rate: c.rate || 0, cd: 1.0, splash: c.splash || 0, hitsAir: !!c.hitsAir, structure: true, stun: 0, frozen: 0, blocks, spT: c.spawnEvery ? 2 : 0 };   // the first trainee is out soon
    S.builds.push(b); S.fx.push({ t: S.t, kind: 'deploy', x, z, team }); return [b];
  }
  const base = count || (c.count || 1) + (ek === 'gang:a' ? 1 : 0), n = !count && seal === 'twin' ? base * 2 : base, out = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, d = n > 1 ? (n > 4 ? 0.5 : 0.32) : 0;
    const u = {
      id: S.seq++, team, card: id, lvl: k.lvl, ek, seal, token, owner: extra ? extra.owner || 0 : 0,
      x: x + Math.cos(a) * d, z: z + Math.sin(a) * d, hp: c.hp * m, maxHp: c.hp * m,
      dmg: c.dmg * m, rate: c.rate, rateNow: c.rate, cd: 0.6 + i * 0.05, range: c.range, speed: c.speed, r: c.r,
      air: !!c.air, hitsAir: !!c.hitsAir, splash: c.splash || 0, onlyStruct: !!c.onlyStruct, swims: !!c.swims,
      blocks, hits: 0, n: 0, seen: [], run: 0, revives: (c.revives || 0) + (ek === 'revenant:a' ? 1 : 0), down: 0,
      healT: c.healEvery || 0, sumT: c.summonEvery ? c.summonEvery * 0.5 : 0, stealth: ek === 'prowler:a',
      target: 0, stun: 0, slow: 0, frozen: 0, haste: 0, wind: 0, burn: null, kb: null, shard: null,
      deployT: token ? 0.5 : 0.8, face: team === 0 ? Math.PI : 0, state: 'deploy', atkT: -9,
    };
    if (S.boss === 'draft' && team === 1 && u.air) u.speed *= 2;
    S.units.push(u); out.push(u);
  }
  S.fx.push({ t: S.t, kind: token ? 'summon' : 'deploy', x, z, team });
  return out;
}
const tokens = (S, team) => S.units.reduce((n, u) => n + (u.team === team && u.token && u.hp > 0 ? 1 : 0), 0);
// summoned units: plain (no evolution, no seal), at the summoner's level, up to the side's cap
function summon(S, team, id, lvl, x, z, n, owner = 0) {
  const out = [], c = CARDS[id];
  for (let i = 0; i < n && tokens(S, team) < TOKEN_CAP; i++) {
    const ux = Math.max(-W + 0.3, Math.min(W - 0.3, x + (i ? 0.45 : 0)));
    // not in the water: off a bridge's deck a ground unit comes out on its own bank
    const uz = !c.air && !c.swims && Math.abs(z) < RIVER + 0.2 && !onBridge(ux, -0.15) ? (team === 0 ? 1 : -1) * (RIVER + 0.25) : z;
    out.push(...spawn(S, team, { id, lvl }, 0, ux, uz, 1, { token: true, owner }));
  }
  return out;
}
function castSpell(S, team, k, ek, seal, x, z, m) {
  const id = k.id, c = CARDS[id];
  S.fx.push({ t: S.t, kind: id, x, z, team, r: c.radius, life: id === 'coldsnap' ? c.freeze * m : 0 });
  if (id === 'blessing') {
    for (const u of S.units) if (u.team === team && alive(u) && Math.hypot(u.x - x, u.z - z) <= c.radius + u.r) {
      u.hp = Math.min(u.maxHp, u.hp + c.heal * m);
      if (ek === 'blessing:a') u.blocks = Math.max(u.blocks, 1);          // Aegis
      if (ek === 'blessing:b') u.haste = Math.max(u.haste, 5);            // Uplift
    }
    return [];
  }
  if (id === 'coldsnap') {
    const fr = c.freeze * m;                                                // a level makes the freeze longer
    for (const e of enemiesIn(S, team, x, z, c.radius, true)) {
      e.stun = Math.max(e.stun || 0, fr); e.frozen = Math.max(e.frozen || 0, fr);
      if (ek === 'coldsnap:b') e.shard = { dmg: 150 * m, team };          // Shards: hurt when the ice breaks
    }
    if (ek === 'coldsnap:a') S.zones.push({ id: S.seq++, kind: 'ice', team, x, z, r: c.radius, t: fr + 4, acc: 0, dps: 0 });   // Ice Field
    return [];
  }
  for (const e of enemiesIn(S, team, x, z, c.radius, true)) {
    hurt(S, e, e.kind ? c.dmg * m * c.towerShare : c.dmg * m, team);
    if (!e.structure && alive(e)) {
      if (ek === 'starfall:a') e.stun = Math.max(e.stun, 1);              // Daze
      if (S.relics[team].includes('slowSpells')) e.slow = Math.max(e.slow, 2);
      if (seal === 'rime') e.slow = Math.max(e.slow, 2);
    }
  }
  if (ek === 'starfall:b') S.zones.push({ id: S.seq++, kind: 'fire', team, x, z, r: c.radius * 0.8, t: 4, acc: 0, dps: 45 * m });   // Burning Sky
  return [];
}
const alive = (e) => e.hp > 0 && !(e.down > 0);
function enemiesIn(S, team, x, z, r, air) {
  const out = [];
  for (const u of S.units) if (u.team !== team && alive(u) && (air || !u.air) && Math.hypot(u.x - x, u.z - z) <= r + u.r) out.push(u);
  for (const b of S.builds) if (b.team !== team && b.hp > 0 && Math.hypot(b.x - x, b.z - z) <= r + b.r) out.push(b);
  for (const t of S.towers) if (t.team !== team && t.hp > 0 && Math.hypot(t.x - x, t.z - z) <= r + t.r) out.push(t);
  return out;
}

// ---------- damage ----------
// src: the unit or building that dealt it (for thorns, leech, loot); dot: burning and the like — not a hit, so
// shields and thorns do not answer it.
function hurt(S, e, amount, byTeam, src = null, dot = false) {
  if (!alive(e)) return;
  if (!dot) {
    if (e.blocks > 0) { e.blocks--; S.fx.push({ t: S.t, kind: 'block', x: e.x, z: e.z }); return; }
    if (e.ek === 'knight:a' && ++e.hits % 3 === 0) { S.fx.push({ t: S.t, kind: 'block', x: e.x, z: e.z }); return; }   // Bulwark: every third hit
    if (e.ek === 'shield:a' && src && !src.structure && src.range <= 1.2 && alive(src)) { S.fx.push({ t: S.t, kind: 'thorn', x: src.x, z: src.z }); hurt(S, src, 35 * levelScale(e.lvl), e.team); if (!alive(e)) return; }   // Thorns (the attacker's own blast may fell him: then he is down already)
  }
  const dealt = Math.min(amount, e.hp);
  e.hp -= amount;
  if (e.kind) { e.awake = true; e.hitT = S.t; }                   // a hit castle wakes up; the Citadel's towers mend when left alone
  if (src && src.seal === 'leech' && alive(src) && src.hp < src.maxHp) { src.hp = Math.min(src.maxHp, src.hp + dealt * 0.4); S.fx.push({ t: S.t, kind: 'leech', x: src.x, z: src.z }); }
  if (e.hp > 0) return;
  e.hp = 0;
  if (e.kind) towerDown(S, e, byTeam);
  else if (e.structure) buildGone(S, e, true);
  else unitDown(S, e, src);
}
// A unit's death, in this order: its explosions; a revenant with a rise left lies down instead (and nothing else
// happens); the Last Stand relic; an enemy lich's Reaping; the Looters' mana.
function unitDown(S, e, src) {
  const m = levelScale(e.lvl);
  if (e.seal === 'blast') explode(S, e.team, e.x, e.z, 1.3, 240 * m);
  if (e.ek === 'revenant:b') explode(S, e.team, e.x, e.z, 1.3, 160 * m);             // Last Word
  if (e.revives > 0) { e.revives--; e.hp = 1; e.down = DOWN_TIME; e.stun = e.slow = e.frozen = 0; e.burn = e.kb = e.shard = null; e.target = 0; e.state = 'down'; S.fx.push({ t: S.t, kind: 'fall', x: e.x, z: e.z, team: e.team }); return; }
  S.fx.push({ t: S.t, kind: 'death', x: e.x, z: e.z, team: e.team, card: e.card });
  if (e.token) return;                                           // summoned units leave nothing behind
  if (S.relics[e.team].includes('fallenGang') && e.card !== 'gang') summon(S, e.team, 'gang', 1, e.x, e.z, 1);
  const lich = S.units.find(o => o.team !== e.team && o.ek === 'lich:b' && alive(o) && Math.hypot(o.x - e.x, o.z - e.z) <= 3);
  if (lich && summon(S, lich.team, 'servant', lich.lvl, e.x, e.z, 1, lich.id).length) S.fx.push({ t: S.t, kind: 'reap', x: e.x, z: e.z });   // Reaping
  if (src && src.ek === 'gang:b' && alive(src)) { S.energy[src.team] = Math.min(ENERGY_MAX, S.energy[src.team] + 1); S.fx.push({ t: S.t, kind: 'loot', x: e.x, z: e.z, team: src.team }); }   // Looters
}
export const DOWN_TIME = 2.4;                                    // a revenant lies this long before it rises
// A building goes: killed (then Powder goes off) or its time ran out; the Garrison walks out either way.
function buildGone(S, b, killed) {
  S.fx.push({ t: S.t, kind: 'wreck', x: b.x, z: b.z, team: b.team });
  if (killed && b.seal === 'blast') explode(S, b.team, b.x, b.z, 1.5, 320 * levelScale(b.lvl));
  if (b.ek === 'watchtower:b') summon(S, b.team, 'archer', b.lvl - 1, b.x - 0.25, b.z, 2);   // a level below the tower
}
function explode(S, team, x, z, r, dmg) {
  S.fx.push({ t: S.t, kind: 'blast', x, z, r });
  for (const o of enemiesIn(S, team, x, z, r, true)) hurt(S, o, o.kind ? dmg * 0.35 : dmg, team);
}
function towerDown(S, t, byTeam) {
  const other = 1 - t.team;
  if (S.march) {
    S.flags[other]++;
    S.fx.push({ t: S.t, kind: 'towerDown', x: t.x, z: t.z, team: t.team, castle: t.kind === 'castle' });
    if (t.kind === 'castle') { end(S, other); return; }
    if (S.relics[other].includes('towerEnergy')) S.energy[other] = Math.min(ENERGY_MAX, S.energy[other] + 3);
    return;
  }
  S.flags[other] += t.kind === 'castle' ? 3 - S.flags[other] : 1;
  S.fx.push({ t: S.t, kind: 'towerDown', x: t.x, z: t.z, team: t.team, castle: t.kind === 'castle' });
  if (t.kind === 'castle') { S.flags[other] = 3; end(S, other); return; }
  const castle = S.towers.find(c => c.team === t.team && c.kind === 'castle'); castle.awake = true;
  if (S.relics[other].includes('towerEnergy')) S.energy[other] = Math.min(ENERGY_MAX, S.energy[other] + 3);
  if (S.overtime) end(S, other);
}
function end(S, winner) { if (S.over) return; S.over = true; S.winner = winner; }

// ---------- movement ----------
const sideOf = (z) => (z > 0 ? 0 : 1);                     // whose half a point is in
const onBridge = (x, slack = 0) => BRIDGES.some(b => Math.abs(x - b) <= BRIDGE_HALF + slack);
function laneTargets(S, u) {
  // enemy structures the unit walks towards when nothing is near: the closer side tower on its lane, the castle after
  if (S.march && (u.team === 1 || (!u.air && !u.onlyStruct))) return null;    // the march: walkers keep to the road, guards to their post
  const foe = 1 - u.team, side = u.x < 0 ? -1 : 1;
  const list = [...S.builds.filter(b => b.team === foe && b.hp > 0), ...S.towers.filter(t => t.team === foe && t.hp > 0)];
  let best = null, bd = 1e9;
  for (const s of list) {
    let d = Math.hypot(s.x - u.x, s.z - u.z);
    if (s.kind === 'side' && Math.sign(s.x) !== side) d += 3;     // prefer its own lane's tower
    if (s.kind === 'castle') d += 1.5;
    if (d < bd) { bd = d; best = s; }
  }
  return best;
}
function canHit(a, e) { return alive(e) && (!e.air || a.hitsAir); }
function pickTarget(S, u) {
  if (u.onlyStruct) return laneTargets(S, u);
  const aggro = Math.max(u.range + 0.6, 3.5);
  let best = null, bd = 1e9;
  for (const e of S.units) if (e.team !== u.team && canHit(u, e)) { const d = Math.hypot(e.x - u.x, e.z - u.z); if (d < aggro && d < bd) { bd = d; best = e; } }
  for (const b of S.builds) if (b.team !== u.team && b.hp > 0) { const d = Math.hypot(b.x - u.x, b.z - u.z); if (d < aggro && d < bd) { bd = d; best = b; } }
  const reachT = S.march && u.team === 0 ? Math.max(u.range + 0.3, 1.3) : u.range + 0.3;   // the march: a tower by the road draws the walkers
  for (const t of S.towers) if (t.team !== u.team && t.hp > 0) { const d = Math.hypot(t.x - u.x, t.z - u.z) - t.r; if (d < reachT && d < bd) { bd = d; best = t; } }
  return best || laneTargets(S, u);
}
// Challenge: an enemy shield bearer near enough that this unit can hit takes its attention
function taunter(S, u) {
  let best = null, bd = 2.5;
  for (const e of S.units) if (e.ek === 'shield:b' && e.team !== u.team && canHit(u, e)) { const d = Math.hypot(e.x - u.x, e.z - u.z); if (d < bd) { bd = d; best = e; } }
  return best;
}
function find(S, id) { return S.units.find(u => u.id === id) || S.builds.find(b => b.id === id) || S.towers.find(t => t.id === id) || null; }
function needsBridge(u, tx, tz) { return !u.air && !u.swims && sideOf(u.z) !== sideOf(tz) && Math.abs(u.z) >= RIVER - 0.05; }
const speedOf = (u) => u.speed * SPEED_K * (u.slow > 0 ? 0.55 : 1) * (u.haste > 0 || u.wind > 0 ? 1.35 : 1) * (charging(u) ? 1.8 : 1);
export const charging = (u) => u.ek === 'sieger:b' && u.run >= 2.5;        // Run-up
// the time between a unit's blows right now (Frenzied, haste and slow change it); the view times the swing by it
export function rateOf(u) { let r = u.rate; if (u.ek === 'knight:b') r *= 0.5 + 0.5 * Math.max(0, u.hp / u.maxHp); if (u.haste > 0) r *= 0.7; if (u.slow > 0) r *= 1.3; return r; }
function moveToward(S, u, tx, tz, stopAt, dt) {
  let gx = tx, gz = tz;
  const wades = u.air || u.swims;
  if (!wades && (needsBridge(u, tx, tz) || (Math.abs(u.z) < RIVER + 0.05 && sideOf(u.z) !== sideOf(tz)))) {
    const bx = BRIDGES.reduce((a, b) => (Math.abs(b - u.x) < Math.abs(a - u.x) ? b : a));
    const on = Math.abs(u.x - bx) < BRIDGE_HALF - 0.1;
    if (!on || Math.abs(u.z) > RIVER + 0.3) { gx = bx; gz = u.z > 0 ? RIVER + 0.25 : -RIVER - 0.25; if (on && Math.abs(u.z) <= RIVER + 0.3) gz = u.z > 0 ? -RIVER - 0.4 : RIVER + 0.4; }
    else { gx = bx; gz = u.z > 0 ? -RIVER - 0.4 : RIVER + 0.4; }
    stopAt = 0.05;
  }
  const dx = gx - u.x, dz = gz - u.z, d = Math.hypot(dx, dz);
  if (d <= stopAt) return true;
  const sp = speedOf(u) * dt, k = Math.min(1, sp / d), pz = Math.abs(u.z) >= RIVER ? u.z : Math.sign(u.z) * RIVER;   // pz: the bank it is on
  u.x += dx * k; u.z += dz * k; u.face = Math.atan2(dx, dz);
  // ground units keep off the water: on a bridge they are held to its width, anywhere else they stay on their bank
  if (!wades && Math.abs(u.z) < RIVER) {
    const bx = BRIDGES.reduce((a, b) => (Math.abs(b - u.x) < Math.abs(a - u.x) ? b : a)), off = Math.abs(u.x - bx) - BRIDGE_HALF;
    if (off > 0.3) u.z = (pz > 0 || (pz === 0 && u.team === 0) ? 1 : -1) * RIVER;
    else if (off > 0) u.x = bx + Math.sign(u.x - bx) * BRIDGE_HALF;
  }
  return false;
}

// ---------- the step ----------
export function step(S, dt = STEP) {
  if (S.over) return;
  S.t += dt;
  if (S.march && S.t > S.march.time) { end(S, 1); return; }
  const regular = S.march || S.t <= FIGHT_TIME;
  if (!regular && !S.overtime) {
    if (S.flags[0] !== S.flags[1]) { end(S, S.flags[0] > S.flags[1] ? 0 : 1); return; }
    S.overtime = true;
  }
  if (S.overtime && S.t > FIGHT_TIME + OVERTIME) { end(S, tieBreak(S)); return; }
  for (const team of [0, 1]) S.energy[team] = Math.min(ENERGY_MAX, S.energy[team] + ENERGY_RATE * S.regen[team] * (S.overtime ? 2 : 1) * dt);
  if (S.march) marchRules(S, dt);
  if (S.boss === 'builder') { S.bossTimer -= dt; if (S.bossTimer <= 0) { S.bossTimer = 35; const x = (S.rnd() * 2 - 1) * 2.2, z = -(4.2 + S.rnd() * 1.2); if (!blocked(S, x, z, 0.45)) { const [b] = spawn(S, 1, 'watchtower', 1, x, z); b.hp = b.maxHp = b.maxHp * 0.6; } } }

  // burning and icy ground
  for (const zn of S.zones) {
    zn.t -= dt; zn.acc += dt;
    if (zn.kind === 'ice') { for (const u of S.units) if (u.team !== zn.team && alive(u) && !u.air && Math.hypot(u.x - zn.x, u.z - zn.z) <= zn.r + u.r) u.slow = Math.max(u.slow, 0.5); }
    else if (zn.acc >= 0.5) { zn.acc -= 0.5; for (const e of enemiesIn(S, zn.team, zn.x, zn.z, zn.r, false)) if (!e.kind) hurt(S, e, zn.dps * 0.5, zn.team, null, true); }
  }
  S.zones = S.zones.filter(zn => zn.t > 0);

  // units
  for (const u of S.units) {
    if (u.hp <= 0) continue;
    if (u.down > 0) { u.down -= dt; if (u.down <= 0) { u.down = 0; u.hp = u.maxHp * 0.5; u.state = 'idle'; u.cd = 0.5; u.stun = u.slow = u.frozen = 0; u.burn = u.kb = u.shard = null; S.fx.push({ t: S.t, kind: 'rise', x: u.x, z: u.z, team: u.team }); } continue; }
    if (u.deployT > 0) { u.deployT -= dt; continue; }
    status(S, u, dt);
    if (!alive(u)) continue;
    if (u.kb) {   // a knock-back is a short slide, never into the water
      const nx = u.x + u.kb.vx * dt, nz = u.z + u.kb.vz * dt;
      if (u.air || u.swims || Math.abs(nz) >= RIVER || onBridge(nx)) { u.x = nx; u.z = nz; }
      if ((u.kb.t -= dt) <= 0) u.kb = null;
    }
    if (u.stun > 0) { u.stun -= dt; u.run = 0; continue; }
    passive(S, u, dt);
    u.cd -= dt;
    let tgt = find(S, u.target);
    const tn = u.onlyStruct ? null : taunter(S, u);
    if (tn) { tgt = tn; u.target = tn.id; }
    else if (!tgt || !alive(tgt) || !retarget(S, u, tgt)) { tgt = pickTarget(S, u); u.target = tgt ? tgt.id : 0; }
    if (!tgt && S.march && (u.team === 0 ? !u.air && !u.onlyStruct : u.home)) { walkMarch(S, u, dt); continue; }
    if (!tgt) { u.state = 'idle'; u.run = 0; continue; }
    const reach = u.range + (tgt.r || 0.3) + u.r * 0.3, d = Math.hypot(tgt.x - u.x, tgt.z - u.z);
    if (d <= reach && !(needsBridge(u, tgt.x, tgt.z) && u.range < 1)) {
      u.state = 'attack'; u.face = Math.atan2(tgt.x - u.x, tgt.z - u.z);
      if (u.cd <= 0) { u.cd = u.rateNow = rateOf(u); u.atkT = S.t; u.stealth = false; attack(S, u, tgt); u.run = 0; }
    } else { u.state = 'move'; if (!(u.slow > 0)) u.run += dt; moveToward(S, u, tgt.x, tgt.z, reach * 0.9, dt); }
  }
  separate(S);

  // buildings: age, send out, shoot
  for (const b of S.builds) {
    if (b.hp <= 0) continue;
    b.age += dt; b.hp -= (b.maxHp / b.life) * dt;
    if (b.hp <= 0) { b.hp = 0; buildGone(S, b, false); continue; }
    if (!awake(S, b, dt)) continue;
    if (b.spT > 0 && (b.spT -= dt) <= 0) {   // the barracks: a trainee (In Pairs: two; Swordsmen's Yard: a swordsman)
      const sw = b.ek === 'barracks:b', two = b.ek === 'barracks:a', sz = b.team === 0 ? -1 : 1;
      b.spT = sw ? 8 : two ? 6 : CARDS[b.card].spawnEvery; b.atkT = S.t;
      summon(S, b.team, sw ? 'knight' : 'gang', b.lvl, b.x - (two ? 0.22 : 0), b.z + sz * (b.r + 0.35), two ? 2 : 1, b.id);
    }
    if (!b.dmg) continue;
    b.cd -= dt;   // Two Stones, Double Shot: a second shot at another enemy; the tower's second arrow at the same one is half as strong
    if (b.cd <= 0) { const e = nearestFoe(S, b, b.range, b.minRange); if (e) { b.cd = b.rate; b.atkT = S.t; b.face = Math.atan2(e.x - b.x, e.z - b.z); attack(S, b, e); if (b.ek === 'catapult:a' || b.ek === 'watchtower:a') { const e2 = nearestFoe(S, b, b.range, b.minRange, e), sh = attack(S, b, e2 || e, b.splash ? 0.6 : 0.12); if (!e2 && !b.splash) sh.dmg *= 0.5; } } }
  }
  // towers
  for (const t of S.towers) {
    if (t.hp <= 0 || !awake(S, t, dt) || !t.awake) continue;
    if (t.spawnEvery) { garrison(S, t, dt); continue; }
    t.cd -= dt;
    if (t.cd <= 0) { const e = nearestFoe(S, t, t.range, 0); if (e) { t.cd = t.rate; t.atkT = S.t; t.face = Math.atan2(e.x - t.x, e.z - t.z); attack(S, t, e); } }
  }
  // shots in flight
  for (const s of S.shots) {
    if (s.done) continue;
    s.age += dt;
    if (s.age >= s.time) { s.done = true; land(S, s); }
  }
  S.shots = S.shots.filter(s => !s.done);
  S.units = S.units.filter(u => u.hp > 0);
  S.builds = S.builds.filter(b => b.hp > 0);
  if (S.fx.length > 200) { const cut = S.fx.length - 200; S.fx.splice(0, cut); S.fxBase += cut; }
}
// timers on a unit that run whether it can act or not
function status(S, u, dt) {
  if (u.slow > 0) u.slow -= dt;
  if (u.haste > 0) u.haste -= dt;
  if (u.wind > 0) u.wind -= dt;
  if (u.burn) { const b = u.burn; b.t -= dt; b.acc += dt; if (b.t <= 0) u.burn = null; if (b.acc >= 0.5) { b.acc -= 0.5; hurt(S, u, b.dps * 0.5, b.team, null, true); } }
  if (u.frozen > 0 && alive(u)) thaw(S, u, dt);
}
function thaw(S, e, dt) {
  e.frozen -= dt; if (e.frozen > 0 || !e.shard) return;
  const s = e.shard; e.shard = null; S.fx.push({ t: S.t, kind: 'shard', x: e.x, z: e.z });
  hurt(S, e, e.kind ? s.dmg * 0.35 : s.dmg, s.team, null, true);
}
// a tower or building this step: false while it is frozen or stunned
function awake(S, e, dt) {
  if (e.frozen > 0) thaw(S, e, dt);
  if (e.hp <= 0) return false;
  if (e.stun > 0) { e.stun -= dt; return false; }
  return true;
}
// what a unit does besides fighting: the mender's pulse, the lich's servants, the cloud mage's Tailwind
function passive(S, u, dt) {
  const c = CARDS[u.card];
  if (c.heal && (u.healT -= dt) <= 0) {
    u.healT = c.healEvery; u.n++;
    const amount = c.heal * levelScale(u.lvl), ward = u.ek === 'mender:b' && u.n % 2 === 0; let did = false;
    for (const a of S.units) if (a.team === u.team && alive(a) && Math.hypot(a.x - u.x, a.z - u.z) <= c.healR + a.r) {
      if (a.hp < a.maxHp) { a.hp = Math.min(a.maxHp, a.hp + amount); did = true; }
      if (ward && a.blocks < 1) { a.blocks = 1; did = true; }                         // Ward
    }
    if (u.ek === 'mender:a') for (const t of S.towers) if (t.team === u.team && t.hp > 0 && t.hp < t.maxHp && Math.hypot(t.x - u.x, t.z - u.z) <= 4) { t.hp = Math.min(t.maxHp, t.hp + amount * 0.5); did = true; S.fx.push({ t: S.t, kind: 'heal', x: t.x, z: t.z, r: 0.9 }); }   // Keeper
    if (did) { u.pulseT = S.t; S.fx.push({ t: S.t, kind: 'heal', x: u.x, z: u.z, r: c.healR, ward }); }   // pulseT: the figure's gesture
  }
  if (c.summonEvery && (u.sumT -= dt) <= 0) {
    u.sumT = c.summonEvery;
    const lord = u.ek === 'lich:a', mine = S.units.reduce((n, o) => n + (o.owner === u.id && o.hp > 0 ? 1 : 0), 0), room = (lord ? 6 : 4) - mine;   // Overlord: two at a time
    if (room > 0) summon(S, u.team, 'servant', u.lvl, u.x + 0.35, u.z + (u.team === 0 ? -0.5 : 0.5), Math.min(room, lord ? 2 : 1), u.id);
  }
  if (u.ek === 'cloudmage:a') for (const a of S.units) if (a.team === u.team && !a.air && alive(a) && Math.hypot(a.x - u.x, a.z - u.z) <= 1.6) a.wind = 0.4;   // Tailwind
}
function retarget(S, u, tgt) {
  if (u.onlyStruct) return !!tgt.structure;
  // keep a unit target while it stays near; drop a far structure when a unit comes close
  if (!tgt.structure && Math.hypot(tgt.x - u.x, tgt.z - u.z) > Math.max(u.range + 1.2, 4.2)) return false;
  if (tgt.structure && u.state !== 'attack') { const near = S.units.some(e => e.team !== u.team && canHit(u, e) && Math.hypot(e.x - u.x, e.z - u.z) < Math.max(u.range + 0.6, 3.5)); if (near) return false; }
  return canHit(u, tgt);
}
function nearestFoe(S, a, range, minRange, not = null) {
  let best = null, bd = 1e9;
  for (const e of S.units) if (e !== not && e.team !== a.team && canHit(a, e) && !(a.structure && e.stealth)) { const d = Math.hypot(e.x - a.x, e.z - a.z); if (d <= range + e.r && d >= minRange && d < bd) { bd = d; best = e; } }   // Shadow: towers and buildings do not see him
  for (const e of S.builds) if (e !== not && e.team !== a.team && e.hp > 0) { const d = Math.hypot(e.x - a.x, e.z - a.z); if (d <= range + e.r && d >= minRange && d < bd) { bd = d; best = e; } }
  if (!a.kind) for (const e of S.towers) if (e !== not && e.team !== a.team && e.hp > 0) { const d = Math.hypot(e.x - a.x, e.z - a.z) - e.r; if (d <= range && d >= minRange && d < bd) { bd = d; best = e; } }
  return best;
}
// One blow or shot of a unit, building or tower at e. Evolutions and seals that change a hit act here and in land().
function attack(S, a, e, offset = 0) {
  const ek = a.ek || '', slow = Math.max(a.seal === 'rime' ? 2 : 0, ek === 'cloudmage:b' ? 2 : 0, a.slowHit || 0);   // Rime; Downpour
  if (!((a.range || 0) > 1.2)) {
    let dmg = a.dmg;
    if (ek === 'prowler:b' && !a.seen.includes(e.id)) { a.seen.push(e.id); dmg *= 3; S.fx.push({ t: S.t, kind: 'crit', x: e.x, z: e.z }); }   // Backstab
    const slam = charging(a) && e.structure;                                                            // Run-up: the first blow stuns the structure
    hurt(S, e, dmg, a.team, a);
    if (slam && e.hp > 0) { e.stun = Math.max(e.stun || 0, 1.5); S.fx.push({ t: S.t, kind: 'slam', x: e.x, z: e.z, r: 1 }); }
    if (!e.structure && alive(e)) { if (ek === 'brute:a') e.stun = Math.max(e.stun, 0.5); if (slow) e.slow = Math.max(e.slow, slow); }   // Stunner
    const wide = ek === 'brute:b' ? 0.9 : ek === 'sieger:a' ? 1.2 : 0;                                  // Wide Swing; Heavy Hand
    if (wide) { S.fx.push({ t: S.t, kind: 'swing', x: e.x, z: e.z, r: wide }); for (const o of enemiesIn(S, a.team, e.x, e.z, wide, false)) if (o !== e) hurt(S, o, o.kind ? a.dmg * 0.6 : a.dmg, a.team, a); }
    S.fx.push({ t: S.t, kind: 'hit', x: e.x, z: e.z });
    return null;
  }
  const sh = shoot(S, a, e, offset);
  sh.slow = slow;
  if (ek === 'archer:a') sh.burn = a.dmg * 0.6;                                                         // Fire Bolts: 60 % more over 3 s
  if (ek === 'archer:b') { const e2 = nearestFoe(S, a, a.range, 0, e) || e, s2 = shoot(S, a, e2, 0.15); s2.dmg = a.dmg * 0.6; s2.slow = slow; s2.time += 0.08; }   // Volley
  if (ek === 'battlemage:a') { const e2 = S.units.filter(o => o !== e && o.team !== a.team && canHit(a, o) && Math.hypot(o.x - e.x, o.z - e.z) <= 2.2).sort((p, q) => Math.hypot(p.x - e.x, p.z - e.z) - Math.hypot(q.x - e.x, q.z - e.z))[0]; if (e2) S.shots.push({ id: S.seq++, team: a.team, from: e.id, src: a.id, to: e2.id, x: e.x, z: e.z, tx: e2.x, tz: e2.z, time: 0.3, age: 0, dmg: a.dmg * 0.5, splash: 0, kind: 'chain' }); }   // Chain
  if (ek === 'battlemage:b' && ++a.n % 3 === 0) { sh.splash = 1; sh.dmg = a.dmg * 1.5; sh.kind = 'charge'; sh.blast = 1; }   // Overcharge
  if (ek === 'axe:a') sh.back = true;                                                                   // Boomerang
  if (ek === 'axe:b') sh.kb = 0.6;                                                                      // Heavy Axes
  if (ek === 'marksman:a') { sh.pierce = true; const d = Math.hypot(sh.tx - a.x, sh.tz - a.z) || 1; sh.px = sh.tx + (sh.tx - a.x) / d * 1.5; sh.pz = sh.tz + (sh.tz - a.z) / d * 1.5; }   // Piercing
  if (ek === 'marksman:b') sh.stun = 0.8;                                                               // Stun Bolt
  if (ek === 'catapult:b') sh.fire = 3;                                                                 // Burning Stones
  return sh;
}
function shoot(S, a, e, offset) {
  const tx = e.x + (offset ? (S.rnd() - 0.5) * 2 * offset : 0), tz = e.z + (offset ? (S.rnd() - 0.5) * 2 * offset : 0);
  const d = Math.hypot(tx - a.x, tz - a.z), lob = a.card === 'catapult' || !!a.lob;
  const sh = { id: S.seq++, team: a.team, from: a.id, src: a.id, to: e.id, x: a.x, z: a.z, tx, tz, time: d / (lob ? 5 : 10) + 0.05, age: 0, dmg: a.dmg, splash: a.splash || 0, hitsAir: !!a.hitsAir, lob, kind: a.kind ? 'tower' : (a.card || 'unit'), stun: 0, slow: 0 };
  S.shots.push(sh); return sh;
}
// a shot arrives
function land(S, s) {
  if (s.home) return;                                             // the axe coming home: only a picture
  const src = find(S, s.src), near = [];
  const strike = (e, dmg) => {
    hurt(S, e, e.kind && (s.splash || s.pierce) ? dmg * 0.6 : dmg, s.team, src);
    if (e.structure || !alive(e)) return;
    if (s.stun) e.stun = Math.max(e.stun, s.stun);
    if (s.slow) e.slow = Math.max(e.slow, s.slow);
    if (s.burn) e.burn = { t: 3, acc: 0, dps: s.burn / 3, team: s.team };
    if (s.kb && e.maxHp < 1000 && e.deployT <= 0) { const d = Math.hypot(e.x - s.x, e.z - s.z) || 1; e.kb = { vx: (e.x - s.x) / d * s.kb / 0.25, vz: (e.z - s.z) / d * s.kb / 0.25, t: 0.25 }; }
  };
  if (s.pierce) { for (const e of enemiesIn(S, s.team, (s.x + s.px) / 2, (s.z + s.pz) / 2, Math.hypot(s.px - s.x, s.pz - s.z) / 2, s.hitsAir)) if (segDist(e.x, e.z, s.x, s.z, s.px, s.pz) <= 0.4 + e.r) near.push(e); S.fx.push({ t: S.t, kind: 'pierce', x: s.x, z: s.z, tx: s.px, tz: s.pz }); }
  else if (s.splash) near.push(...enemiesIn(S, s.team, s.tx, s.tz, s.splash, s.hitsAir));
  else { const e = find(S, s.to); if (e && alive(e)) near.push(e); }
  for (const e of near) strike(e, s.dmg);
  if (s.blast) S.fx.push({ t: S.t, kind: 'blast', x: s.tx, z: s.tz, r: s.splash });
  if (s.fire) S.zones.push({ id: S.seq++, kind: 'fire', team: s.team, x: s.tx, z: s.tz, r: 0.9, t: s.fire, acc: 0, dps: s.dmg * 0.3 });
  if (s.back && src && alive(src)) {   // the axe flies home through whoever stands on its way
    for (const e of enemiesIn(S, s.team, (s.tx + src.x) / 2, (s.tz + src.z) / 2, Math.hypot(src.x - s.tx, src.z - s.tz) / 2, false)) if (segDist(e.x, e.z, s.tx, s.tz, src.x, src.z) <= 0.45 + e.r) hurt(S, e, e.kind ? s.dmg * 0.3 : s.dmg * 0.5, s.team, src);
    S.shots.push({ id: S.seq++, team: s.team, from: 0, src: 0, to: src.id, x: s.tx, z: s.tz, tx: src.x, tz: src.z, time: Math.hypot(src.x - s.tx, src.z - s.tz) / 9 + 0.05, age: 0, dmg: 0, splash: 0, kind: 'axe', home: true });
  }
}
function segDist(px, pz, ax, az, bx, bz) { const dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz || 1, k = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l)); return Math.hypot(px - ax - dx * k, pz - az - dz * k); }
function separate(S) {
  const us = S.units;
  for (let i = 0; i < us.length; i++) for (let j = i + 1; j < us.length; j++) {
    const a = us[i], b = us[j]; if (a.air !== b.air || a.down > 0 || b.down > 0) continue;
    const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz), m = (a.r + b.r) * 0.85;
    if (d > 0 && d < m) { const p = (m - d) / 2, nx = dx / d, nz = dz / d; a.x -= nx * p; a.z -= nz * p; b.x += nx * p; b.z += nz * p; }
  }
  for (const u of us) { u.x = Math.max(-W + 0.2, Math.min(W - 0.2, u.x)); u.z = Math.max(-L + 0.2, Math.min(L - 0.2, u.z)); }
}
// ---------- the march ----------
// a walker with nothing to fight goes on along its road (the nearest one; it keeps to the one it is on), a guard back to
// its post; past the road's end, on to the castle
function walkMarch(S, u, dt) {
  u.state = 'move'; if (!(u.slow > 0)) u.run += dt;
  if (u.team === 1) { if (moveToward(S, u, u.home.x, u.home.z, 0.15, dt)) { u.state = 'idle'; u.run = 0; } return; }
  let best = null, bi = 0;
  S.march.roads.forEach((r, i) => { const p = nearOnRoad(r, u.x, u.z); p.d -= i === u.road ? 0.35 : 0; if (!best || p.d < best.d) { best = p; bi = i; } });
  u.road = bi;
  const road = S.march.roads[bi];
  if (best.s >= road.len - 0.15) { const c = S.towers.find(t => t.kind === 'castle' && t.hp > 0); if (c) moveToward(S, u, c.x, c.z, c.r + u.range, dt); return; }
  const g = roadAt(road, best.s + 0.9);
  moveToward(S, u, g.x, g.z, 0.05, dt);
}
// a garrison: guards out to the road while it has fewer than its cap alive
function garrison(S, t, dt) {
  if ((t.spT -= dt) > 0) return;
  t.spT = t.spawnEvery;
  const alive = S.units.reduce((n, u) => n + (u.owner === t.id && u.hp > 0 ? 1 : 0), 0), n = Math.min(t.guards, t.cap - alive);
  if (n <= 0) return;
  t.atkT = S.t;
  for (const u of summon(S, 1, t.guard, 1, t.x, t.z + t.r + 0.3, n, t.id)) u.home = { x: t.home.x + (S.rnd() - 0.5) * 0.6, z: t.home.z + (S.rnd() - 0.5) * 0.6 };
}
// the castle's rule
function marchRules(S, dt) {
  const rule = S.march.rule, castle = S.towers.find(t => t.kind === 'castle');
  if (!castle || castle.hp <= 0) return;
  if (rule === 'bell' && (S.bossTimer -= dt) <= 0) {            // the bell: three guards out of the castle every 18 s
    S.bossTimer = 18; castle.atkT = S.t;
    const hz = castle.z + castle.r + 1.6;
    for (const u of summon(S, 1, 'gang', 1, castle.x, castle.z + castle.r + 0.3, 3, castle.id)) u.home = { x: castle.x + (S.rnd() - 0.5) * 1.6, z: hz + (S.rnd() - 0.5) * 0.6 };
  }
  if (rule === 'mend') for (const t of S.towers) if (t.team === 1 && t.hp > 0 && t.hp < t.maxHp && S.t - t.hitT > 5) {   // towers left alone 5 s mend 3 % a second
    t.hp = Math.min(t.maxHp, t.hp + t.maxHp * 0.03 * dt);
    if (Math.floor(S.t * 2) !== Math.floor((S.t - dt) * 2)) S.fx.push({ t: S.t, kind: 'heal', x: t.x, z: t.z, r: 0.9 });
  }
}
function tieBreak(S) {
  if (S.flags[0] !== S.flags[1]) return S.flags[0] > S.flags[1] ? 0 : 1;
  const low = (team) => Math.min(...S.towers.filter(t => t.team === team).map(t => t.hp / t.maxHp));
  return low(0) > low(1) ? 0 : 1;                                   // an exact tie goes to the opponent
}

// helpers for the view and the AI
export const nextCard = (S, team) => S.queue[team][0];
export function run(S, seconds, onStep) { const n = Math.round(seconds / STEP); for (let i = 0; i < n && !S.over; i++) { if (onStep) onStep(S); step(S); } }
