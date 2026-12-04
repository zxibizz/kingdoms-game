// The march (march.js): the maps are sound, the zone opens at broken towers, the clock loses, a decent bot wins the first map.
import test from 'node:test';
import assert from 'node:assert/strict';
import { newFight, step, play, zoneOk, START_DECK, BRIDGES, BRIDGE_HALF, RIVER, W, L, STEP } from '../public/core.js';
import { LEVELS, MARCH_STAGES, prepRoad, nearOnRoad, DEPLOY_Z } from '../public/march.js';
import { newMarcher, marchThink } from '../public/ai.js';
import { newRun, newMeta, fightConfig, afterFight, take, canSkip, offer, current } from '../public/run.js';

const deck = () => START_DECK.map(id => ({ id, lvl: 1 }));
const fight = (name, seed = 1) => newFight({ seed, decks: [deck(), []], level: LEVELS[name], levelName: name });

test('march: every road starts at the bottom, crosses on a bridge and ends at the castle; towers stand off the roads', () => {
  for (const [name, lv] of Object.entries(LEVELS)) {
    for (const pts of lv.roads) {
      assert.ok(pts[0][1] >= 7.5, `${name}: a road starts at the bottom`);
      const end = pts[pts.length - 1], c = lv.castle || { x: 0, z: -6.95 };
      assert.ok(Math.hypot(end[0] - c.x, end[1] - c.z) < 1.8, `${name}: a road ends at the castle`);
      const r = prepRoad(pts);
      for (let s = 0; s <= r.len; s += 0.05) {   // in the water only on a bridge
        let k = 1; while (k < pts.length - 1 && r.cum[k] < s) k++;
        const f = (s - r.cum[k - 1]) / (r.cum[k] - r.cum[k - 1]), x = pts[k - 1][0] + (pts[k][0] - pts[k - 1][0]) * f, z = pts[k - 1][1] + (pts[k][1] - pts[k - 1][1]) * f;
        if (Math.abs(z) < RIVER + 0.1) assert.ok(BRIDGES.some(b => Math.abs(x - b) < BRIDGE_HALF - 0.1), `${name}: a road crosses the river off a bridge at ${x.toFixed(2)}`);
      }
    }
    for (const t of lv.towers) {
      assert.ok(Math.abs(t.x) < W - 0.5 && Math.abs(t.z) < L - 0.5 && Math.abs(t.z) > RIVER + 0.6, `${name}: ${t.k} in the field, off the water`);
      const d = Math.min(...lv.roads.map(p => nearOnRoad(prepRoad(p), t.x, t.z).d));
      assert.ok(d > 0.85, `${name}: ${t.k} at ${t.x},${t.z} stands on a road`);
    }
  }
});

test('march: units go down below the line and by broken towers only; spells anywhere', () => {
  const S = fight('outpost');
  assert.ok(zoneOk(S, 0, 'knight', -2.6, DEPLOY_Z + 0.5));
  assert.ok(!zoneOk(S, 0, 'knight', -2.6, 2.0));
  assert.ok(zoneOk(S, 0, 'starfall', 0, -6));
  const t = S.towers.find(t => t.kind === 'bow');
  assert.ok(!zoneOk(S, 0, 'knight', t.x - 1.2, t.z));
  t.hp = 0;
  assert.ok(zoneOk(S, 0, 'knight', t.x - 1.2, t.z), 'by a broken tower');
});

test('march: no plays — the clock runs out and the map wins', () => {
  const S = fight('outpost');
  while (!S.over) step(S);
  assert.equal(S.winner, 1);
  assert.ok(S.t > S.march.time - 0.1);
});

test('march: walkers follow the road to the castle; a garrison sends guards to it', () => {
  const S = fight('bell'), st = S.energy;
  S.energy[0] = 10; assert.ok(play(S, 0, S.hand[0].findIndex(c => c.id === 'brute') >= 0 ? S.hand[0].findIndex(c => c.id === 'brute') : 0, -3.4, 7.6));
  const u = S.units[0], road = S.march.roads[0];
  let off = 0; for (let i = 0; i < 300; i++) { step(S); if (u.hp > 0 && u.state === 'move' && !u.target) off = Math.max(off, nearOnRoad(road, u.x, u.z).d); }
  assert.ok(off < 0.5, `keeps to the road (${off.toFixed(2)} off)`);
  assert.ok(u.z < 4, 'and goes up it');
  assert.ok(S.units.some(g => g.team === 1 && g.home), 'guards are out');
});

test('march: a decent bot breaks the first map with the starting deck; the castle falling wins', () => {
  let wins = 0;
  for (let seed = 1; seed <= 6; seed++) { const S = fight('outpost', seed), B = newMarcher('smart', seed); while (!S.over) { marchThink(S, B, STEP); step(S); } if (S.winner === 0) wins++; }
  assert.ok(wins >= 5, `${wins}/6`);
});

test('march run: maps in order, no skips, no relics that do nothing without an own castle, won after the last castle', () => {
  const meta = newMeta(), run = newRun(meta, 7, 'march');
  assert.equal(current(run).name, MARCH_STAGES[0].fights[0].name);
  assert.ok(!canSkip(run));
  assert.ok(fightConfig(run, meta).level === LEVELS.outpost);
  for (let i = 0; i < 40; i++) for (const o of offer(run, meta, Math.random)) if (o.type === 'relic') assert.ok(!['castleAwake', 'buildToRiver'].includes(o.id));
  const fights = MARCH_STAGES.reduce((n, s) => n + s.fights.length, 0);
  for (let i = 0; i < fights; i++) { afterFight(run, meta, true, () => 0.3); if (run.over) break; take(run, null); }
  assert.ok(run.over && run.won);
  assert.equal(run.fights, fights);
});
