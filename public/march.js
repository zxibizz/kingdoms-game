// The march: the reverse fight. The player's army walks the roads of a map and breaks its defences; the map does not
// play cards — its towers shoot, its garrisons send guards, and its castle has a rule. Lose by running out of time.
// World as in core.js: the player comes from the bottom (z > 0), the castle stands at the top; the river and its two
// bridges (x = ±2.6) are on every map, so every road crosses on a bridge.
//
// A map: roads (polylines from the bottom edge to the castle, world units), towers ({ k: kind, x, z }), the castle's
// rule, health and damage multipliers of the defences, the time, and the face shown on the run's map.

// what each kind of defence is (level 1, before a map's multipliers)
export const TOWER_KINDS = {
  bow:      { hp: 1000, r: 0.55, range: 4.0, dmg: 50, rate: 0.9, hitsAir: true },                 // single target, hits flyers
  cannon:   { hp: 1300, r: 0.55, range: 3.6, dmg: 105, rate: 2.2, splash: 0.85, lob: true },      // splash, the ground only
  frost:    { hp: 900, r: 0.55, range: 3.8, dmg: 25, rate: 1.1, slowHit: 2.5, hitsAir: true },     // slows what it hits
  garrison: { hp: 1300, r: 0.55, range: 0, dmg: 0, rate: 0, spawnEvery: 9, guard: 'knight', guards: 2, cap: 3 },   // sends guards to the road
  castle:   { hp: 3000, r: 0.95, range: 5.0, dmg: 90, rate: 1.0, hitsAir: true },
};
export const MARCH_TIME = 150;                 // seconds to break the castle
export const DEPLOY_Z = 5.6;                   // the player may put units on the field below this line…
export const RUIN_R = 2.0;                     // …and around every broken tower

const mirror = (road) => road.map(([x, z]) => [-x, z]);
const L1 = [[-2.6, 8.0], [-2.6, -4.4], [-0.9, -6.0]];
const L3 = [[-3.4, 8.0], [-3.4, 5.0], [-2.6, 3.0], [-2.6, -3.0], [-1.0, -5.6]];
const L4 = [[-1.2, 8.0], [-1.2, 5.0], [-2.6, 3.0], [-2.6, -2.4], [-0.6, -4.6], [-0.4, -5.9]];
const L5 = [[-3.7, 8.0], [-3.7, 4.2], [-2.6, 2.2], [-2.6, -2.6], [-0.9, -5.7]];

export const LEVELS = {
  // two straight roads, a bow tower on each: learn to walk a road and break what stands by it
  outpost: { roads: [L1, mirror(L1)], towers: [{ k: 'bow', x: -1.35, z: -2.6 }, { k: 'bow', x: 1.35, z: -2.6 }], hp: 0.9, dmg: 1.0, face: 'archer' },
  // one winding road over the left bridge: a bow tower right in front of the camp, a cannon by the ford
  mill: { roads: [[[0, 8.0], [0, 4.6], [-2.6, 2.2], [-2.6, -1.6], [0, -3.6], [0, -5.9]]],
    towers: [{ k: 'bow', x: 1.25, z: 4.0 }, { k: 'cannon', x: -1.0, z: -1.5 }, { k: 'bow', x: 1.3, z: -4.6 }], hp: 1.0, dmg: 1.1, face: 'catapult' },
  // the bell castle: guards come out of a garrison and out of the castle itself
  bell: { roads: [L3, mirror(L3)], rule: 'bell',
    towers: [{ k: 'garrison', x: -1.3, z: -2.2 }, { k: 'bow', x: 1.4, z: -2.4 }, { k: 'bow', x: -3.9, z: -4.4 }], hp: 1.15, dmg: 1.2, face: 'knight' },
  // two roads from two gates; frost towers at both fords, a cannon between the roads that shells the camp
  pass: { roads: [L4, mirror(L4)],
    towers: [{ k: 'cannon', x: 0, z: 4.4 }, { k: 'frost', x: -1.3, z: -1.6 }, { k: 'frost', x: 1.3, z: -1.6 }, { k: 'bow', x: 0, z: -2.6 }], hp: 1.25, dmg: 1.25, face: 'cloudmage' },
  // cannons guard the left road (fly over them), bows the right one
  yard: { roads: [L5, mirror(L5)],
    towers: [{ k: 'cannon', x: -2.3, z: 4.4 }, { k: 'cannon', x: -1.3, z: -1.8 }, { k: 'bow', x: 2.3, z: 4.4 }, { k: 'bow', x: 1.4, z: -1.8 }, { k: 'garrison', x: 2.6, z: -5.0 }], hp: 1.35, dmg: 1.3, face: 'brute' },
  // the citadel: towers mend when left alone — break them one at a time, quickly
  citadel: { roads: [L3, mirror(L3)], rule: 'mend',
    towers: [{ k: 'bow', x: -2.0, z: 4.2 }, { k: 'frost', x: 2.0, z: 4.2 }, { k: 'cannon', x: -1.4, z: -2.0 }, { k: 'bow', x: 1.4, z: -2.0 }, { k: 'garrison', x: 0, z: -4.3 }], hp: 1.45, dmg: 1.4, castleHp: 1.1, face: 'shield' },
};

// the run of the march: stages of three maps (warm-up, strong, the castle with a rule)
export const MARCH_STAGES = [
  { fights: [{ name: 'outpost' }, { name: 'mill' }, { name: 'bell', boss: 'bell' }] },
  { fights: [{ name: 'pass' }, { name: 'yard' }, { name: 'citadel', boss: 'mend' }] },
];

// ---------- roads ----------
// a road as the sim uses it: points, the length up to each point and the whole length
export function prepRoad(pts) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, cum, len: cum[cum.length - 1] };
}
// the nearest point of a road to (x, z): its distance and how far along the road it is
export function nearOnRoad(road, x, z) {
  let best = { d: 1e9, s: 0, x: 0, z: 0 };
  for (let i = 1; i < road.pts.length; i++) {
    const [ax, az] = road.pts[i - 1], [bx, bz] = road.pts[i], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
    const k = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)), px = ax + dx * k, pz = az + dz * k, d = Math.hypot(x - px, z - pz);
    if (d < best.d) best = { d, s: road.cum[i - 1] + k * Math.sqrt(l2), x: px, z: pz };
  }
  return best;
}
// the point of a road at distance s along it
export function roadAt(road, s) {
  s = Math.max(0, Math.min(road.len, s));
  for (let i = 1; i < road.pts.length; i++) if (s <= road.cum[i] || i === road.pts.length - 1) {
    const [ax, az] = road.pts[i - 1], [bx, bz] = road.pts[i], seg = road.cum[i] - road.cum[i - 1] || 1, k = (s - road.cum[i - 1]) / seg;
    return { x: ax + (bx - ax) * k, z: az + (bz - az) * k };
  }
  return { x: road.pts[0][0], z: road.pts[0][1] };
}
