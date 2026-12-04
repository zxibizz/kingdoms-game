// The computer opponent: defends when someone crosses into its half, pushes a lane when it has energy to spare.
// It plays through the same rules as the player (core.play), so it can only do what the player can.
import { CARDS, play, costOf, zoneOk, TOWERS } from './core.js';

// skill 0..1: how quickly it reacts and how well it picks a counter
export function newBrain(team, skill = 0.6, seed = 1) {
  return { team, skill, wait: 0, push: null, pushAt: 0, r: seedRand(seed) };
}
function seedRand(s) { let a = s >>> 0 || 3; return () => ((a = (a * 1664525 + 1013904223) >>> 0) / 4294967296); }

const side = (team) => (team === 0 ? 1 : -1);          // +z for the player, -z for the opponent
const ownDepth = (team, z) => z * side(team);
function threats(S, team) {
  // past the river, or shooting one of its towers or buildings from wherever it stands (a marksman outranges a tower)
  return S.units.filter(u => u.team !== team && !(u.down > 0) && (ownDepth(team, u.z) > -0.4 || (u.state === 'attack' && u.range > 4.6 && ownDepth(team, u.z) > -1.6)));
}
function cluster(list) {
  let best = null, bn = 0;
  for (const a of list) { const n = list.filter(b => Math.hypot(a.x - b.x, a.z - b.z) < 1.4).length; if (n > bn) { bn = n; best = a; } }
  return best ? { x: best.x, z: best.z, n: bn } : null;
}
function hand(S, team) { return S.hand[team].map((c, i) => ({ i, id: c.id, seal: c.seal, c: CARDS[c.id], cost: costOf(S, team, c) })); }
const hurts = (h) => h.id === 'starfall';                     // a spell that deals damage

export function think(S, B, dt) {
  B.wait -= dt;
  if (B.wait > 0 || S.over) return null;
  B.wait = 0.3 + (1 - B.skill) * 1.4 * B.r();
  const team = B.team, e = S.energy[team], H = hand(S, team).filter(h => h.cost <= e + 1e-9);
  // a weaker opponent sometimes just throws a card somewhere
  if (H.length && e >= 6 && B.r() > 0.35 + B.skill * 0.75) { const h = H[Math.floor(B.r() * H.length)]; if (h.c.kind !== 'spell') return place(S, team, h.i, (B.r() < 0.5 ? -1 : 1) * 2.6, side(team) * (2 + B.r() * 4)); }
  const sup = support(S, team, H); if (sup) return sup;
  const th = threats(S, team);
  if (th.length) return defend(S, B, th, H);
  return attack(S, B, H, e);
}

// spells that help its own: a blessing on hurt fighters, a cold snap on the tower its fighters are at
function support(S, team, H) {
  const mine = S.units.filter(u => u.team === team && !(u.down > 0));
  const bless = H.find(h => h.id === 'blessing');
  if (bless) {
    const hurt = mine.filter(u => u.hp < u.maxHp * 0.6 && u.maxHp >= 250), c = cluster(hurt), big = hurt.find(u => u.maxHp >= 1000 && u.hp < u.maxHp * 0.5);
    if (c && c.n >= 2) return place(S, team, bless.i, c.x, c.z);
    if (big) return place(S, team, bless.i, big.x, big.z);
  }
  const cold = H.find(h => h.id === 'coldsnap');
  if (cold) for (const t of S.towers) if (t.team !== team && t.hp > 0 && t.awake && !(t.frozen > 0) && mine.filter(u => Math.hypot(u.x - t.x, u.z - t.z) < 2.2).length >= 2) return place(S, team, cold.i, t.x, t.z + side(team) * 0.5);
  return null;
}

function defend(S, B, th, H) {
  const team = B.team, sz = side(team);
  const air = th.filter(u => u.air), heavy = th.filter(u => u.maxHp >= 1000), crowd = cluster(th);
  const pressure = th.reduce((a, u) => a + u.hp, 0);
  if (pressure < 120 && th.length === 1) return null;            // the towers deal with stragglers
  let pick = null;
  const score = (h) => {
    const c = h.c; let s = 0;
    if (air.length) s += c.hitsAir ? 3 : (hurts(h) ? 2 : -2);
    if (crowd && crowd.n >= 3) s += (c.splash || hurts(h) || h.id === 'coldsnap') ? 3 : 0;
    if (heavy.length) s += c.kind === 'unit' && (c.dmg / c.rate) > 70 ? 2 : 0, s += h.id === 'gang' ? 2 : 0;
    if (c.kind === 'building') s += 1;
    if (h.id === 'blessing' || c.onlyStruct) s -= 4;       // neither stops an attack
    if (h.id === 'barracks') s -= 0.5;                      // it draws the attackers and sends out help, but does not shoot
    if (h.id === 'coldsnap') s += heavy.length && pressure > 1500 ? 2 : -1;
    if (c.heal) s -= 1;
    s -= h.cost * 0.25;
    return s + (B.r() - 0.5) * (1 - B.skill) * 3;
  };
  for (const h of H) { const s = score(h); if (!pick || s > pick.s) pick = { ...h, s }; }
  if (!pick || pick.s < -1) return null;
  const tgt = crowd || th[0];
  let x, z;
  if (pick.c.kind === 'spell') { if (pick.id === 'blessing') return null; x = tgt.x; z = tgt.z; if (!crowd || crowd.n < 2) { if (th[0].maxHp < 400) return null; } if (pick.id === 'coldsnap' && pressure < 900) return null; }
  else if (pick.c.kind === 'building') { x = Math.max(-1.2, Math.min(1.2, tgt.x * 0.4)); z = sz * 3.2; }
  else { const ranged = pick.c.range > 1.2; x = tgt.x * 0.8; z = sz * Math.max(ownDepth(team, tgt.z) + (ranged ? 2.2 : 0.9), 1.3); }
  return place(S, team, pick.i, x, z);
}

function attack(S, B, H, e) {
  const team = B.team, sz = side(team);
  if (e < 5 + B.skill * 3 && !(B.push && S.t - B.pushAt < 6)) return null;
  // follow up a push with support behind the tank; otherwise start one with the heaviest unit at the back
  const units = H.filter(h => h.c.kind === 'unit');
  if (B.push && S.t - B.pushAt < 6) {
    const lead = S.units.find(u => u.id === B.push.lead);
    const sup = units.filter(h => (h.c.range > 1.2 || h.id === 'gang') && !h.c.onlyStruct).sort((a, b) => (b.c.heal ? 9 : b.cost) - (a.c.heal ? 9 : a.cost))[0];   // a mender first: she keeps the lead alive
    if (lead && sup && e >= sup.cost + 1) { B.push = null; return place(S, team, sup.i, lead.x, lead.z + sz * 1.2); }
    if (!lead) B.push = null;
    return null;
  }
  // spend a spell on a damaged tower when full
  if (e >= 9.5) {
    const sp = H.find(hurts), low = S.towers.filter(t => t.team !== team && t.hp > 0).sort((a, b) => a.hp - b.hp)[0];
    if (sp && low && low.hp < 500) return place(S, team, sp.i, low.x, low.z);
  }
  // a barracks at the back when there is mana to spare
  const bar = H.find(h => h.id === 'barracks'); if (bar && e >= 6 && !S.builds.some(b => b.team === team && b.card === 'barracks')) return place(S, team, bar.i, (B.r() - 0.5) * 3, sz * 4.6);
  if (!units.length) {
    const b = H.find(h => h.c.kind === 'building'); if (b && e >= 9) return place(S, team, b.i, (B.r() - 0.5) * 2, sz * 3.4);
    return null;
  }
  const lead = units.sort((a, b) => (b.c.hp - a.c.hp))[0];
  const lane = pickLane(S, team, B);
  // a besieger with the Landing seal goes down in front of the enemy tower; a heavy one starts from the back
  const drop = lead.seal === 'drop' && lead.c.onlyStruct, z = drop ? -sz * 4.0 : sz * (lead.c.hp >= 1000 ? 6.0 : 2.0);
  const ok = place(S, team, lead.i, drop ? lane * 1.9 : lane * 2.6, z);
  if (ok) { const u = S.units[S.units.length - 1]; B.push = { lead: u.id, lane }; B.pushAt = S.t; }
  return ok;
}
function pickLane(S, team, B) {
  // the lane whose enemy tower is weaker; ties broken at random
  const foe = S.towers.filter(t => t.team !== team && t.kind === 'side');
  const l = foe.find(t => t.x < 0), r = foe.find(t => t.x > 0);
  const lh = l ? l.hp / l.maxHp : 0, rh = r ? r.hp / r.maxHp : 0;
  if (Math.abs(lh - rh) > 0.05) return lh < rh ? -1 : 1;
  return B.r() < 0.5 ? -1 : 1;
}
function place(S, team, i, x, z) {
  const id = S.hand[team][i];
  // slide the point into the allowed zone if needed
  for (let k = 0; k < 8; k++) {
    if (zoneOk(S, team, id, x, z)) return play(S, team, i, x, z) ? { i, id, x, z } : null;
    z += side(team) * 0.5; x *= 0.9;
  }
  return null;
}
export const towerSpots = TOWERS;

// ---------- the march: a bot for the player's side (balance checks and the demo) ----------
// style 'smart': gathers mana for a push — the toughest unit first on the road with the least fire on it, support
// behind it, spells on the tower it fights; style 'lazy': plays every card the moment it can, at the first road's start.
export function newMarcher(style = 'smart', seed = 1) { return { style, wait: 0, push: 0, road: -1, r: seedRand(seed) }; }
export function marchThink(S, B, dt) {
  B.wait -= dt;
  if (B.wait > 0 || S.over || !S.march) return null;
  B.wait = 0.35;
  const e = S.energy[0], H = hand(S, 0).filter(h => h.cost <= e + 1e-9);
  if (!H.length) return null;
  if (B.style === 'lazy') { const h = H[0], p = front(S, 0, h.id); return p ? place(S, 0, h.i, p.x, p.z) : null; }
  const mine = S.units.filter(u => u.team === 0 && u.hp > 0), foes = S.towers.filter(t => t.team === 1 && t.hp > 0);
  // spells: a cold snap or starfall on the tower our army is hitting; a blessing on hurt fighters
  const hit = foes.map(t => ({ t, n: mine.filter(u => Math.hypot(u.x - t.x, u.z - t.z) < u.range + t.r + 0.8).length })).sort((a, b) => b.n - a.n)[0];
  for (const h of H) {
    if (h.id === 'coldsnap' && hit && hit.n >= 2 && hit.t.dmg && !(hit.t.frozen > 0)) return place(S, 0, h.i, hit.t.x, hit.t.z);
    if (h.id === 'starfall') {
      const guards = S.units.filter(u => u.team === 1 && u.hp > 0), c = cluster(guards);
      if (c && c.n >= 3) return place(S, 0, h.i, c.x, c.z);
      if (hit && hit.n >= 1 && hit.t.hp < 600) return place(S, 0, h.i, hit.t.x, hit.t.z);
    }
    if (h.id === 'blessing') { const c = cluster(mine.filter(u => u.hp < u.maxHp * 0.6)); if (c && c.n >= 2) return place(S, 0, h.i, c.x, c.z); }
  }
  const units = H.filter(h => h.c.kind !== 'spell');
  if (!units.length) return null;
  if (S.t - B.push > 7) {
    // a new push: wait for the mana, pick the road with the least fire on it
    if (e < 8.5 && !(S.march.time - S.t < 25)) return null;
    B.road = quietRoad(S); B.push = S.t;
    const lead = units.filter(h => h.c.kind === 'unit').sort((a, b) => b.c.hp * (b.c.count || 1) - a.c.hp * (a.c.count || 1))[0] || units[0];
    const p = front(S, B.road, lead.id); return p ? place(S, 0, lead.i, p.x, p.z) : null;
  }
  // the push goes on: support behind the lead
  const sup = units.sort((a, b) => (b.c.range || 0) - (a.c.range || 0))[0], p = front(S, B.road, sup.id, 0.8);
  return p ? place(S, 0, sup.i, p.x, p.z) : null;
}
// the road with the least tower fire along it (damage a second within reach of its points)
function quietRoad(S) {
  let best = 0, bf = 1e9;
  S.march.roads.forEach((r, i) => {
    let f = 0;
    for (const t of S.towers) if (t.team === 1 && t.hp > 0 && t.kind !== 'castle') { const near = r.pts.some((_, k) => k && segNear(r.pts[k - 1], r.pts[k], t.x, t.z) < (t.range || 2.5)); if (near) f += (t.dmg ? t.dmg / t.rate : 60) * (t.splash ? 1.5 : 1); }
    if (f < bf) { bf = f; best = i; }
  });
  return best;
}
function segNear([ax, az], [bx, bz], x, z) { const dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz || 1, k = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l)); return Math.hypot(x - ax - dx * k, z - az - dz * k); }
// the furthest point up a road where the card may go (back: that much behind it)
function front(S, ri, id, back = 0) {
  const r = S.march.roads[ri] || S.march.roads[0];
  let far = -1;
  for (let s = r.len; s >= 0; s -= 0.3) { const p = pointAt(r, s); if (zoneOk(S, 0, id, p.x, p.z)) { far = s; break; } }
  if (far < 0) return null;
  for (let s = far - back; s >= 0; s -= 0.3) { const p = pointAt(r, s); if (zoneOk(S, 0, id, p.x, p.z)) return p; }
  return pointAt(r, far);
}
function pointAt(r, s) {
  for (let i = 1; i < r.pts.length; i++) if (s <= r.cum[i] || i === r.pts.length - 1) { const [ax, az] = r.pts[i - 1], [bx, bz] = r.pts[i], k = (s - r.cum[i - 1]) / (r.cum[i] - r.cum[i - 1] || 1); return { x: ax + (bx - ax) * k, z: az + (bz - az) * k }; }
  return { x: r.pts[0][0], z: r.pts[0][1] };
}
