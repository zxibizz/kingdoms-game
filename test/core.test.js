import test from 'node:test';
import assert from 'node:assert/strict';
import { CARDS, START_DECK, newFight, play, spawn, step, run, zoneOk, STEP, RIVER, BRIDGES, BRIDGE_HALF, FIGHT_TIME, OVERTIME, HAND, ENERGY_RATE } from '../public/core.js';

const quiet = (o = {}) => newFight({ seed: 7, ...o });
const tw = (S, team, kind, side) => S.towers.find(t => t.team === team && t.kind === kind && (side === undefined || Math.sign(t.x) === side));

test('cards: every card is complete', () => {
  for (const [id, c] of Object.entries(CARDS)) {
    assert.ok(['unit', 'building', 'spell'].includes(c.kind), id);
    if (!c.token) assert.ok(c.cost >= 3 && c.cost <= 6, id);        // 3 at least: the Discount seal takes one off
    if (c.kind !== 'spell') assert.ok(c.hp > 0, id);
    if (c.kind === 'unit') assert.ok(c.dmg > 0 && c.rate > 0 && c.range > 0 && c.speed > 0, id);
    if (c.kind === 'building') assert.ok(c.life > 0 && (c.spawnEvery > 0 || (c.dmg > 0 && c.rate > 0 && c.range > 0)), id);
  }
  assert.equal(START_DECK.length, 8); assert.equal(new Set(START_DECK).size, 8);
});

test('a knight walks over the bridge and hits the tower on its lane', () => {
  const S = quiet(); spawn(S, 0, 'knight', 1, 2.6, 3);
  const t = tw(S, 1, 'side', 1), hp0 = t.hp;
  let wet = 0;
  run(S, 25, () => { for (const u of S.units) if (Math.abs(u.z) < RIVER && !BRIDGES.some(b => Math.abs(u.x - b) <= BRIDGE_HALF + 0.01)) wet++; });
  assert.ok(t.hp < hp0, 'tower took damage');
  assert.equal(wet, 0, 'never in the water outside a bridge');
});

test('ground melee cannot hit flyers, archers can', () => {
  const S = quiet(); S.towers.forEach(t => (t.awake = false)); const [k] = spawn(S, 0, 'knight', 1, 0, 3); const [m] = spawn(S, 1, 'cloudmage', 1, 0, 2.2);
  run(S, 6); assert.equal(m.hp, m.maxHp, 'knight did not hurt the flyer');
  const S2 = quiet(); S2.towers.forEach(t => (t.awake = false)); spawn(S2, 0, 'archer', 1, 0, 4); const [m2] = spawn(S2, 1, 'cloudmage', 1, 0, 2.2);
  run(S2, 6); assert.ok(m2.hp < m2.maxHp, 'archer hurt the flyer');
  void k;
});

test('a tower kills a lone weak attacker', () => {
  const S = quiet(); const g = spawn(S, 0, 'gang', 1, -1.8, -3.2);
  run(S, 20); assert.ok(g.every(u => u.hp <= 0) || S.units.filter(u => u.team === 0).length === 0);
});

test('energy regenerates and caps at 10', () => {
  const S = quiet(); const e0 = S.energy[0]; run(S, 1 / ENERGY_RATE); assert.ok(Math.abs(S.energy[0] - e0 - 1) < 0.05, `energy ${S.energy[0]}`);
  run(S, 40); assert.equal(S.energy[0], 10);
});

test('playing a card cycles the hand', () => {
  const S = quiet(); S.energy[0] = 10;
  const before = S.hand[0].map(c => c.id), next = S.queue[0][0].id, card = S.hand[0][0];
  const zone = CARDS[card.id].kind === 'spell' ? [0, -3] : [0, 3];
  assert.ok(play(S, 0, 0, ...zone));
  assert.equal(S.hand[0][0].id, next); assert.equal(S.hand[0].length, HAND);
  assert.equal(S.queue[0][S.queue[0].length - 1].id, before[0]);
});

test('placement zones', () => {
  const S = quiet();
  assert.ok(zoneOk(S, 0, 'knight', 0, 3)); assert.ok(!zoneOk(S, 0, 'knight', 0, -3)); assert.ok(!zoneOk(S, 0, 'knight', 0, 0.2));
  assert.ok(!zoneOk(S, 0, 'catapult', 0, 1.2)); assert.ok(zoneOk(S, 0, 'catapult', 0, 3));
  const R = quiet({ relics: [['buildToRiver'], []] }); assert.ok(zoneOk(R, 0, 'catapult', 0, 1.2));
  assert.ok(zoneOk(S, 0, 'starfall', 0, -5)); assert.ok(zoneOk(S, 1, 'knight', 0, -3));
  // a broken enemy side tower opens its lane
  tw(S, 1, 'side', -1).hp = 0; assert.ok(zoneOk(S, 0, 'knight', -2.6, -2.5)); assert.ok(!zoneOk(S, 0, 'knight', 2.6, -2.5));
});

test('starfall hurts units fully and towers partly', () => {
  const S = quiet(); const [k] = spawn(S, 1, 'gang', 1, 0, -2); const t = tw(S, 1, 'side', -1);
  spawn(S, 0, 'starfall', 1, 0, -2); assert.ok(S.units.filter(u => u.team === 1).length === 0 || k.hp <= 0);
  spawn(S, 0, 'starfall', 1, t.x, t.z); assert.ok(Math.abs(t.maxHp - t.hp - 280 * 0.35) < 1);
});

test('buildings decay over their lifetime', () => {
  const S = quiet(); spawn(S, 0, 'catapult', 1, 0, 3); run(S, 15); assert.equal(S.builds.length, 1); run(S, 16); assert.equal(S.builds.length, 0);
});

test('an idle fight goes to overtime and then to the tie-break', () => {
  const S = quiet(); run(S, FIGHT_TIME + 1); assert.ok(S.overtime && !S.over);
  run(S, OVERTIME + 1); assert.ok(S.over); assert.equal(S.winner, 1, 'exact tie goes to the opponent');
});

test('breaking the castle ends the fight with three flags', () => {
  const S = quiet(); const c = tw(S, 1, 'castle'); c.hp = 10; spawn(S, 0, 'starfall', 1, c.x, c.z);
  assert.ok(S.over); assert.equal(S.winner, 0); assert.equal(S.flags[0], 3);
});

test('a broken side tower wakes the castle; castleAwake relic starts it awake', () => {
  const S = quiet(); assert.ok(!tw(S, 1, 'castle').awake); const t = tw(S, 1, 'side', 1); t.hp = 5; spawn(S, 0, 'starfall', 1, t.x, t.z);
  assert.equal(S.flags[0], 1); assert.ok(tw(S, 1, 'castle').awake);
  assert.ok(tw(quiet({ relics: [['castleAwake'], []] }), 0, 'castle').awake);
});

test('relics: free first card, tower energy', () => {
  const S = quiet({ relics: [['freeFirst', 'towerEnergy'], []] }); S.energy[0] = 0;
  const i = S.hand[0].findIndex(c => CARDS[c.id].kind !== 'spell'); assert.ok(play(S, 0, i, 0, 3), 'first card is free');
  const t = tw(S, 1, 'side', 1); t.hp = 5; const e = S.energy[0]; spawn(S, 0, 'starfall', 1, t.x, t.z); assert.ok(S.energy[0] >= Math.min(10, e + 3) - 1e-9);
});

test('skip bonus halves the boss left tower', () => { const S = quiet({ skipBonus: true }); const t = tw(S, 1, 'side', -1); assert.equal(t.hp, t.maxHp / 2); });

test('same seed and same plays give the same fight', () => {
  const sim = () => { const S = newFight({ seed: 42 }); S.energy = [10, 10]; run(S, 30, (s) => { if (Math.round(s.t / STEP) % 90 === 0) { play(s, 0, 0, 1.5, 3); play(s, 1, 0, -1.5, -3); } }); return JSON.stringify([S.towers.map(t => Math.round(t.hp)), S.units.length, S.flags]); };
  assert.equal(sim(), sim());
});
