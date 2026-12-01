// The battle rules, without the browser: a fixed step, a seeded random, state as plain data.
// World: x in [-W, W] (left..right), z in [-L, L]; the player is team 0 at z > 0 (bottom of the screen), the
// opponent is team 1 at z < 0. A river crosses at |z| < RIVER; ground units cross only on the two bridges.

export const STEP = 1 / 30;
export const W = 4.6, L = 8.4, RIVER = 0.75, BRIDGES = [-2.6, 2.6], BRIDGE_HALF = 0.62;
export const FIGHT_TIME = 90, OVERTIME = 45, ENERGY_MAX = 10, ENERGY_RATE = 1 / 2.0, HAND = 4, SPEED_K = 1.15;
export const TOWERS = { sideX: 1.8, sideZ: 6.25, castleZ: 6.95 };

// ---------- cards ----------
// kind: unit | building | spell. Stats are level 1; level 2 and 3 add health and damage (`levelScale`), level 3
// also gives the card its perk (`perk`). Distances are world units, times seconds.
export const CARDS = {
  knight:     { kind: 'unit', cost: 3, hp: 620, dmg: 75, rate: 1.1, range: 0.55, speed: 1.15, r: 0.27, model: 'knight', perk: 'block' },
  archer:     { kind: 'unit', cost: 3, hp: 260, dmg: 60, rate: 1.0, range: 4.2, speed: 1.15, r: 0.25, hitsAir: true, model: 'archer', perk: 'reach' },
  brute:      { kind: 'unit', cost: 5, hp: 1550, dmg: 150, rate: 1.6, range: 0.62, speed: 0.85, r: 0.36, model: 'brute', perk: 'stun' },
  cloudmage:  { kind: 'unit', cost: 4, hp: 380, dmg: 85, rate: 1.5, range: 3.0, speed: 1.2, r: 0.3, air: true, hitsAir: true, splash: 0.7, model: 'cloudmage', perk: 'wide' },
  gang:       { kind: 'unit', cost: 3, count: 3, hp: 150, dmg: 45, rate: 0.9, range: 0.45, speed: 1.55, r: 0.2, model: 'gang', perk: 'more' },
  battlemage: { kind: 'unit', cost: 4, hp: 420, dmg: 130, rate: 1.7, range: 4.8, speed: 1.05, r: 0.27, hitsAir: true, model: 'battlemage', perk: 'chain' },
  shield:     { kind: 'unit', cost: 4, hp: 1300, dmg: 50, rate: 1.2, range: 0.55, speed: 0.9, r: 0.3, model: 'shield', perk: 'guard' },
  axe:        { kind: 'unit', cost: 4, hp: 480, dmg: 110, rate: 1.6, range: 4.0, speed: 1.05, r: 0.27, splash: 0.5, model: 'axe', perk: 'reach' },
  catapult:   { kind: 'building', cost: 4, hp: 900, life: 30, dmg: 120, rate: 2.6, range: 6.5, minRange: 1.4, splash: 0.9, r: 0.45, model: 'catapult', perk: 'double' },
  watchtower: { kind: 'building', cost: 4, hp: 1000, life: 35, dmg: 55, rate: 0.8, range: 5.5, hitsAir: true, r: 0.45, model: 'watchtower', perk: 'double' },
  starfall:   { kind: 'spell', cost: 4, radius: 1.6, dmg: 280, towerShare: 0.35, model: 'starfall', perk: 'stun' },
  blessing:   { kind: 'spell', cost: 3, radius: 1.8, heal: 300, model: 'blessing', perk: 'shield' },
};
export const START_DECK = ['knight', 'archer', 'brute', 'cloudmage', 'gang', 'battlemage', 'catapult', 'starfall'];
export const levelScale = (lvl) => [1, 1, 1.12, 1.25][lvl] || 1;

export const RELICS = ['freeFirst', 'slowSpells', 'fallenGang', 'castleAwake', 'buildToRiver', 'towerEnergy'];

// ---------- random ----------
export function rng(seed) {
  let a = seed >>> 0 || 1;
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---------- setup ----------
// opts: { seed, decks: [ [{id,lvl}], [{id,lvl}] ], relics: [[...], []], towerHp: [mult, mult], regen: [mult, mult],
//         boss: null | 'builder' | 'draft' | 'fog' | 'baron', skipBonus: bool, castleHp: [mult, mult] }
export function newFight(opts = {}) {
  const r = rng(opts.seed ?? 1);
  const decks = (opts.decks || [START_DECK.map(id => ({ id, lvl: 1 })), START_DECK.map(id => ({ id, lvl: 1 }))]).map(d => shuffle(d.slice(), r));
  const S = {
    t: 0, over: false, overtime: false, winner: -1, seq: 1, rnd: r,
    boss: opts.boss || null, relics: opts.relics || [[], []],
    energy: (opts.startEnergy || [5, 5]).slice(), regen: (opts.regen || [1, 1]).slice(), played: [0, 0],
    decks, hand: decks.map(d => d.slice(0, HAND)), queue: decks.map(d => d.slice(HAND)),
    towers: [], units: [], builds: [], shots: [], fx: [], flags: [0, 0], log: [],
    bossTimer: 35,
  };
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
function shuffle(a, r) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function tower(S, team, kind, x, z, hp) {
  const castle = kind === 'castle';
  return { id: S.seq++, team, kind, x, z, hp, maxHp: hp, r: castle ? 0.95 : 0.55, range: castle ? 5.0 : 4.5, dmg: castle ? 90 : 60, rate: castle ? 1.0 : 0.9, cd: 0.5, awake: !castle, hitsAir: true, structure: true };
}

// ---------- placing a card ----------
export function zoneOk(S, team, card, x, z) {
  const c = CARDS[card]; if (!c) return false;
  if (c.kind === 'spell') return Math.abs(x) <= W && Math.abs(z) <= L;
  if (Math.abs(x) > W - 0.3 || Math.abs(z) > L - 0.3) return false;
  const own = team === 0 ? z : -z;                 // distance into own half
  const minOwn = c.kind === 'building' && !S.relics[team].includes('buildToRiver') ? 2.0 : RIVER + 0.2;
  if (own >= minOwn) return !blocked(S, x, z, c.r || 0.3);
  // past a broken enemy side tower the lane on that side opens up to the middle of the enemy half
  if (c.kind === 'unit' && own <= -RIVER - 0.2 && own >= -4.2) {
    const side = x < 0 ? -1 : 1, enemySide = S.towers.find(t => t.team !== team && t.kind === 'side' && Math.sign(t.x) === side);
    if (enemySide && enemySide.hp <= 0) return true;
  }
  return false;
}
function blocked(S, x, z, r) { return S.towers.some(t => t.hp > 0 && Math.hypot(t.x - x, t.z - z) < t.r + r) || S.builds.some(b => Math.hypot(b.x - x, b.z - z) < b.r + r); }

export function costOf(S, team, card) {
  const c = CARDS[card]; let cost = c.cost;
  if (S.relics[team].includes('freeFirst') && S.played[team] === 0) cost = 0;
  return cost;
}
// Plays the hand card at index i; returns true when it was played.
export function play(S, team, i, x, z) {
  if (S.over) return false;
  const h = S.hand[team][i]; if (!h) return false;
  const c = CARDS[h.id], cost = costOf(S, team, h.id);
  if (S.energy[team] + 1e-9 < cost || !zoneOk(S, team, h.id, x, z)) return false;
  S.energy[team] -= cost; S.played[team]++;
  // cycle: the played card goes to the back of the queue, the next one fills the slot
  S.queue[team].push(h); S.hand[team][i] = S.queue[team].shift();
  spawn(S, team, h.id, h.lvl, x, z);
  S.log.push({ t: S.t, team, card: h.id, x, z });
  return true;
}
export function spawn(S, team, id, lvl, x, z, count = 0) {
  const c = CARDS[id], k = levelScale(lvl), perk = lvl >= 3 ? c.perk : null;
  if (c.kind === 'spell') return castSpell(S, team, id, lvl, x, z);
  if (c.kind === 'building') {
    const b = { id: S.seq++, team, card: id, lvl, x, z, hp: c.hp * k, maxHp: c.hp * k, r: c.r, life: c.life, age: 0, range: c.range, minRange: c.minRange || 0, dmg: c.dmg * k, rate: c.rate, cd: 1.0, splash: c.splash || 0, hitsAir: !!c.hitsAir, structure: true, perk };
    S.builds.push(b); S.fx.push({ t: S.t, kind: 'deploy', x, z, team }); return [b];
  }
  const n = count || (c.count || 1) + (perk === 'more' ? 1 : 0), out = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, d = n > 1 ? 0.32 : 0;
    const u = {
      id: S.seq++, team, card: id, lvl, x: x + Math.cos(a) * d, z: z + Math.sin(a) * d, hp: c.hp * k, maxHp: c.hp * k,
      dmg: c.dmg * k, rate: c.rate, cd: 0.6 + i * 0.05, range: c.range + (perk === 'reach' ? 1 : 0), speed: c.speed, r: c.r,
      air: !!c.air, hitsAir: !!c.hitsAir, splash: (c.splash || 0) + (perk === 'wide' ? 0.3 : 0), perk,
      blocks: perk === 'block' ? 1 : 0, target: 0, wp: null, stun: 0, slow: 0, deployT: 0.8, face: team === 0 ? Math.PI : 0, state: 'deploy', atkT: -9,
    };
    if (S.boss === 'draft' && team === 1 && u.air) u.speed *= 2;
    S.units.push(u); out.push(u);
  }
  S.fx.push({ t: S.t, kind: 'deploy', x, z, team });
  return out;
}
function castSpell(S, team, id, lvl, x, z) {
  const c = CARDS[id], k = levelScale(lvl), perk = lvl >= 3 ? c.perk : null;
  S.fx.push({ t: S.t, kind: id, x, z, team, r: c.radius });
  if (id === 'blessing') {
    for (const u of S.units) if (u.team === team && Math.hypot(u.x - x, u.z - z) <= c.radius + u.r) { u.hp = Math.min(u.maxHp, u.hp + c.heal * k); if (perk === 'shield') u.blocks = Math.max(u.blocks, 1); }
    return [];
  }
  for (const e of enemiesIn(S, team, x, z, c.radius, true)) {
    hurt(S, e, e.kind ? c.dmg * k * c.towerShare : c.dmg * k, team);
    if (!e.structure) {
      if (perk === 'stun') e.stun = Math.max(e.stun, 1);
      if (S.relics[team].includes('slowSpells')) e.slow = Math.max(e.slow, 2);
    }
  }
  return [];
}
function enemiesIn(S, team, x, z, r, air) {
  const out = [];
  for (const u of S.units) if (u.team !== team && u.hp > 0 && (air || !u.air) && Math.hypot(u.x - x, u.z - z) <= r + u.r) out.push(u);
  for (const b of S.builds) if (b.team !== team && b.hp > 0 && Math.hypot(b.x - x, b.z - z) <= r + b.r) out.push(b);
  for (const t of S.towers) if (t.team !== team && t.hp > 0 && Math.hypot(t.x - x, t.z - z) <= r + t.r) out.push(t);
  return out;
}

// ---------- damage ----------
function hurt(S, e, amount, byTeam) {
  if (e.hp <= 0) return;
  if (e.blocks > 0) { e.blocks--; S.fx.push({ t: S.t, kind: 'block', x: e.x, z: e.z }); return; }
  if (e.perk === 'guard') amount *= 0.7;
  e.hp -= amount;
  if (e.kind) e.awake = true;                                     // a hit castle wakes up
  if (e.hp <= 0) {
    e.hp = 0;
    if (e.kind) towerDown(S, e, byTeam);
    else if (!e.structure) {
      S.fx.push({ t: S.t, kind: 'death', x: e.x, z: e.z, team: e.team, card: e.card });
      if (S.relics[e.team].includes('fallenGang') && e.card !== 'gang') spawn(S, e.team, 'gang', 1, e.x, e.z, 1);
    } else S.fx.push({ t: S.t, kind: 'wreck', x: e.x, z: e.z, team: e.team });
  }
}
function towerDown(S, t, byTeam) {
  const other = 1 - t.team;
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
function laneTargets(S, u) {
  // enemy structures the unit walks towards when nothing is near: the closer side tower on its lane, the castle after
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
function canHit(a, e) { return e.hp > 0 && (!e.air || a.hitsAir); }
function pickTarget(S, u) {
  const aggro = Math.max(u.range + 0.6, 3.5);
  let best = null, bd = 1e9;
  for (const e of S.units) if (e.team !== u.team && canHit(u, e)) { const d = Math.hypot(e.x - u.x, e.z - u.z); if (d < aggro && d < bd) { bd = d; best = e; } }
  for (const b of S.builds) if (b.team !== u.team && b.hp > 0) { const d = Math.hypot(b.x - u.x, b.z - u.z); if (d < aggro && d < bd) { bd = d; best = b; } }
  for (const t of S.towers) if (t.team !== u.team && t.hp > 0) { const d = Math.hypot(t.x - u.x, t.z - u.z) - t.r; if (d < u.range + 0.3 && d < bd) { bd = d; best = t; } }
  return best || laneTargets(S, u);
}
function find(S, id) { return S.units.find(u => u.id === id) || S.builds.find(b => b.id === id) || S.towers.find(t => t.id === id) || null; }
function needsBridge(u, tx, tz) { return !u.air && sideOf(u.z) !== sideOf(tz) && Math.abs(u.z) >= RIVER - 0.05; }
function moveToward(S, u, tx, tz, stopAt, dt) {
  let gx = tx, gz = tz;
  if (needsBridge(u, tx, tz) || (!u.air && Math.abs(u.z) < RIVER + 0.05 && sideOf(u.z) !== sideOf(tz))) {
    const bx = BRIDGES.reduce((a, b) => (Math.abs(b - u.x) < Math.abs(a - u.x) ? b : a));
    const onBridge = Math.abs(u.x - bx) < BRIDGE_HALF - 0.1;
    if (!onBridge || Math.abs(u.z) > RIVER + 0.3) { gx = bx; gz = u.z > 0 ? RIVER + 0.25 : -RIVER - 0.25; if (onBridge && Math.abs(u.z) <= RIVER + 0.3) gz = u.z > 0 ? -RIVER - 0.4 : RIVER + 0.4; }
    else { gx = bx; gz = u.z > 0 ? -RIVER - 0.4 : RIVER + 0.4; }
    stopAt = 0.05;
  }
  const dx = gx - u.x, dz = gz - u.z, d = Math.hypot(dx, dz);
  if (d <= stopAt) return true;
  const sp = u.speed * SPEED_K * (u.slow > 0 ? 0.55 : 1) * dt, k = Math.min(1, sp / d);
  u.x += dx * k; u.z += dz * k; u.face = Math.atan2(dx, dz);
  // ground units keep off the water
  if (!u.air && Math.abs(u.z) < RIVER) {
    const bx = BRIDGES.reduce((a, b) => (Math.abs(b - u.x) < Math.abs(a - u.x) ? b : a));
    if (Math.abs(u.x - bx) > BRIDGE_HALF) u.x = bx + Math.sign(u.x - bx) * BRIDGE_HALF;
  }
  return false;
}

// ---------- the step ----------
export function step(S, dt = STEP) {
  if (S.over) return;
  S.t += dt;
  const regular = S.t <= FIGHT_TIME;
  if (!regular && !S.overtime) {
    if (S.flags[0] !== S.flags[1]) { end(S, S.flags[0] > S.flags[1] ? 0 : 1); return; }
    S.overtime = true;
  }
  if (S.overtime && S.t > FIGHT_TIME + OVERTIME) { end(S, tieBreak(S)); return; }
  for (const team of [0, 1]) S.energy[team] = Math.min(ENERGY_MAX, S.energy[team] + ENERGY_RATE * S.regen[team] * (S.overtime ? 2 : 1) * dt);
  if (S.boss === 'builder') { S.bossTimer -= dt; if (S.bossTimer <= 0) { S.bossTimer = 35; const x = (S.rnd() * 2 - 1) * 2.2, z = -(4.2 + S.rnd() * 1.2); if (!blocked(S, x, z, 0.45)) { const [b] = spawn(S, 1, 'watchtower', 1, x, z); b.hp = b.maxHp = b.maxHp * 0.6; } } }

  // units
  for (const u of S.units) {
    if (u.hp <= 0) continue;
    if (u.deployT > 0) { u.deployT -= dt; continue; }
    if (u.stun > 0) { u.stun -= dt; continue; }
    if (u.slow > 0) u.slow -= dt;
    u.cd -= dt;
    let tgt = find(S, u.target);
    if (!tgt || tgt.hp <= 0 || (tgt.structure && !tgt.kind && false) || !retarget(S, u, tgt)) { tgt = pickTarget(S, u); u.target = tgt ? tgt.id : 0; }
    if (!tgt) { u.state = 'idle'; continue; }
    const reach = u.range + (tgt.r || 0.3) + u.r * 0.3, d = Math.hypot(tgt.x - u.x, tgt.z - u.z);
    if (d <= reach && !(needsBridge(u, tgt.x, tgt.z) && u.range < 1)) {
      u.state = 'attack'; u.face = Math.atan2(tgt.x - u.x, tgt.z - u.z);
      if (u.cd <= 0) { u.cd = u.rate; u.atkT = S.t; attack(S, u, tgt); }
    } else { u.state = 'move'; moveToward(S, u, tgt.x, tgt.z, reach * 0.9, dt); }
  }
  separate(S);

  // buildings: age and shoot
  for (const b of S.builds) {
    if (b.hp <= 0) continue;
    b.age += dt; b.hp -= (b.maxHp / b.life) * dt;
    if (b.hp <= 0) { b.hp = 0; S.fx.push({ t: S.t, kind: 'wreck', x: b.x, z: b.z, team: b.team }); continue; }
    b.cd -= dt;
    if (b.cd <= 0) { const e = nearestFoe(S, b, b.range, b.minRange); if (e) { b.cd = b.rate; b.atkT = S.t; b.face = Math.atan2(e.x - b.x, e.z - b.z); attack(S, b, e); if (b.perk === 'double') { const e2 = nearestFoe(S, b, b.range, b.minRange, e); if (e2 || b.splash) attack(S, b, e2 || e, b.splash ? 0.6 : 0); } } }
  }
  // towers
  for (const t of S.towers) {
    if (t.hp <= 0 || !t.awake) continue;
    t.cd -= dt;
    if (t.cd <= 0) { const e = nearestFoe(S, t, t.range, 0); if (e) { t.cd = t.rate; t.atkT = S.t; t.face = Math.atan2(e.x - t.x, e.z - t.z); attack(S, t, e); } }
  }
  // shots in flight
  for (const s of S.shots) {
    if (s.done) continue;
    s.age += dt;
    if (s.age >= s.time) {
      s.done = true;
      if (s.splash) for (const e of enemiesIn(S, s.team, s.tx, s.tz, s.splash, s.hitsAir)) hurt(S, e, e.kind ? s.dmg * 0.6 : s.dmg, s.team);
      else { const e = find(S, s.to); if (e && e.hp > 0) { hurt(S, e, s.dmg, s.team); if (s.stun && !e.structure) e.stun = Math.max(e.stun, s.stun); } }
    }
  }
  S.shots = S.shots.filter(s => !s.done);
  S.units = S.units.filter(u => u.hp > 0);
  S.builds = S.builds.filter(b => b.hp > 0);
  if (S.fx.length > 200) S.fx.splice(0, S.fx.length - 200);
}
function retarget(S, u, tgt) {
  // keep a unit target while it stays near; drop a far structure when a unit comes close
  if (!tgt.structure && Math.hypot(tgt.x - u.x, tgt.z - u.z) > Math.max(u.range + 1.2, 4.2)) return false;
  if (tgt.structure && u.state !== 'attack') { const near = S.units.some(e => e.team !== u.team && canHit(u, e) && Math.hypot(e.x - u.x, e.z - u.z) < Math.max(u.range + 0.6, 3.5)); if (near) return false; }
  return canHit(u, tgt);
}
function nearestFoe(S, a, range, minRange, not = null) {
  let best = null, bd = 1e9;
  for (const e of S.units) if (e !== not && e.team !== a.team && canHit(a, e)) { const d = Math.hypot(e.x - a.x, e.z - a.z); if (d <= range + e.r && d >= minRange && d < bd) { bd = d; best = e; } }
  for (const e of S.builds) if (e !== not && e.team !== a.team && e.hp > 0) { const d = Math.hypot(e.x - a.x, e.z - a.z); if (d <= range + e.r && d >= minRange && d < bd) { bd = d; best = e; } }
  if (!a.kind) for (const e of S.towers) if (e !== not && e.team !== a.team && e.hp > 0) { const d = Math.hypot(e.x - a.x, e.z - a.z) - e.r; if (d <= range && d >= minRange && d < bd) { bd = d; best = e; } }
  return best;
}
function attack(S, a, e, offset = 0) {
  const ranged = (a.range || 0) > 1.2;
  const stun = a.perk === 'stun' ? 0.5 : 0;
  if (!ranged) { hurt(S, e, a.dmg, a.team); if (stun && !e.structure) e.stun = Math.max(e.stun, stun); S.fx.push({ t: S.t, kind: 'hit', x: e.x, z: e.z }); return; }
  const tx = e.x + (offset ? (S.rnd() - 0.5) * 2 * offset : 0), tz = e.z + (offset ? (S.rnd() - 0.5) * 2 * offset : 0);
  const d = Math.hypot(tx - a.x, tz - a.z), lob = a.card === 'catapult';
  S.shots.push({ id: S.seq++, team: a.team, from: a.id, to: e.id, x: a.x, z: a.z, tx, tz, time: d / (lob ? 5 : 10) + 0.05, age: 0, dmg: a.dmg, splash: a.splash || 0, hitsAir: !!a.hitsAir, lob, kind: a.kind ? 'tower' : (a.card || 'unit'), stun });
  if (a.perk === 'chain') { const e2 = nearestFoe(S, e, 2.2, 0.01, e); if (e2 && e2.team !== a.team) S.shots.push({ id: S.seq++, team: a.team, from: e.id, to: e2.id, x: e.x, z: e.z, tx: e2.x, tz: e2.z, time: 0.3, age: 0, dmg: a.dmg * 0.5, splash: 0, kind: 'chain' }); }
}
function separate(S) {
  const us = S.units;
  for (let i = 0; i < us.length; i++) for (let j = i + 1; j < us.length; j++) {
    const a = us[i], b = us[j]; if (a.air !== b.air) continue;
    const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz), m = (a.r + b.r) * 0.85;
    if (d > 0 && d < m) { const p = (m - d) / 2, nx = dx / d, nz = dz / d; a.x -= nx * p; a.z -= nz * p; b.x += nx * p; b.z += nz * p; }
  }
  for (const u of us) { u.x = Math.max(-W + 0.2, Math.min(W - 0.2, u.x)); u.z = Math.max(-L + 0.2, Math.min(L - 0.2, u.z)); }
}
function tieBreak(S) {
  if (S.flags[0] !== S.flags[1]) return S.flags[0] > S.flags[1] ? 0 : 1;
  const low = (team) => Math.min(...S.towers.filter(t => t.team === team).map(t => t.hp / t.maxHp));
  return low(0) > low(1) ? 0 : 1;                                   // an exact tie goes to the opponent
}

// helpers for the view and the AI
export const alive = (S, team) => ({ units: S.units.filter(u => u.team === team), towers: S.towers.filter(t => t.team === team && t.hp > 0), builds: S.builds.filter(b => b.team === team) });
export const nextCard = (S, team) => S.queue[team][0];
export function run(S, seconds, onStep) { const n = Math.round(seconds / STEP); for (let i = 0; i < n && !S.over; i++) { if (onStep) onStep(S); step(S); } }
