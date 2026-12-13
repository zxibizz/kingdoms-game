import test from 'node:test';
import assert from 'node:assert/strict';
import { newMeta, newRun, fightConfig, afterFight, take, skip, canSkip, offer, migrateRun, sealFits, canUpgrade, newLevel, STAGES, MAX_RELICS, BASE_MAX, POOL, themeOf } from '../public/run.js';
import { CARDS, START_DECK, RELICS } from '../public/core.js';
import { newFight, spawn, run as runFor } from '../public/core.js';
import { newBrain, think } from '../public/ai.js';
import { playRun } from '../public/sim.js';
import { STEP, step } from '../public/core.js';

const seq = (vals) => { let i = 0; return () => vals[i++ % vals.length]; };

test('the arena theme follows the duel stage and the march map', () => {
  assert.deepEqual([0, 1, 2, 3].map(stage => themeOf({ mode: 'duel', stage, node: 2 })), ['a', 'c', 'b', 'b']);
  const maps = [0, 1].flatMap(stage => [0, 1, 2].map(node => themeOf({ mode: 'march', stage, node })));
  assert.deepEqual(maps, ['a', 'c', 'b', 'a', 'c', 'b']);
});

test('content: stages, decks, pool', () => {
  assert.equal(STAGES.length, 4); for (const s of STAGES) assert.equal(s.fights.length, 3);
  assert.equal(POOL.length, 20); for (const id of POOL) assert.ok(CARDS[id] && !CARDS[id].token, id);
  for (const s of STAGES) for (const f of s.fights) { assert.equal(f.deck.length, 8); for (const id of f.deck) assert.ok(CARDS[id], `${f.name}:${id}`); }
  assert.ok(STAGES.every(s => s.fights[2].boss));
});

test('a won fight offers three different kinds: a card from the whole pool, an upgrade, a relic or a seal', () => {
  const m = newMeta(), r = newRun(m, 5);
  const o = afterFight(r, m, true, seq([0.1, 0.2, 0.9]));
  assert.deepEqual(o.map(x => x.type), ['card', 'upgrade', 'relic']);
  assert.ok(POOL.includes(o[0].id) && !START_DECK.includes(o[0].id)); assert.ok(RELICS.includes(o[2].id));
  assert.equal(afterFight(newRun(m, 5), m, true, seq([0.1, 0.9, 0.3]))[2].type, 'seal', 'the coin fell the other way');
  const seen = new Set(); for (let i = 0; i < 400; i++) seen.add(offer(r, m)[0].id); assert.equal(seen.size, 12, 'every card outside the deck can come up');
});

test('upgrade: the player picks the card; level 3 takes the chosen evolution', () => {
  const m = newMeta(), r = newRun(m, 5), up = { type: 'upgrade' };
  r.reward = [up]; take(r, up, 2); assert.equal(r.deck[2].lvl, 2); assert.equal(r.deck[2].evo, undefined); assert.equal(r.node, 1);
  take(r, up, 2, 'b'); assert.deepEqual(r.deck[2], { id: START_DECK[2], lvl: 3, evo: 'b' });
  const node = r.node; assert.equal(take(r, up, 2), false, 'level 3 is the top'); assert.equal(take(r, up, 99), false); assert.equal(r.node, node, 'an invalid pick changes nothing');
  for (const c of r.deck) c.lvl = 3; assert.ok(offer(r, m, seq([0.5])).every(o => o.type !== 'upgrade'), 'nothing left to upgrade'); assert.equal(new Set(offer(r, m, seq([0.5, 0.9, 0.9, 0.1])).filter(o => o.type === 'seal').map(o => o.id)).size, 2, 'two different seals instead');
});

test('a new card comes at level 2 without the old card\'s evolution and seal; declining keeps the deck', () => {
  const m = newMeta(), r = newRun(m, 5), card = { type: 'card', id: 'lich' };
  r.deck[0] = { id: 'knight', lvl: 3, evo: 'b', seal: 'echo' }; take(r, card, 0); assert.deepEqual(r.deck[0], { id: 'lich', lvl: 2 });
  take(r, { type: 'card', id: 'sieger' }, 1); assert.deepEqual(r.deck[1], { id: 'sieger', lvl: 2 }); r.deck[3].lvl = 2; take(r, { type: 'card', id: 'mender' }, 3); assert.equal(r.deck[3].lvl, 2);
  const before = JSON.stringify(r.deck); take(r, { type: 'card', id: 'prowler' }, -1); assert.equal(JSON.stringify(r.deck), before); assert.equal(r.deck.length, 8);
});

test('an opponent can be scaled as a whole (power)', () => {
  const S = newFight({ seed: 1, power: [1, 0.9] }); assert.equal(spawn(S, 1, 'knight', 1, 0, -3)[0].maxHp, CARDS.knight.hp * 0.9); assert.equal(spawn(S, 0, 'knight', 1, 0, 3)[0].maxHp, CARDS.knight.hp);
  const m = newMeta(), r = newRun(m, 1); r.stage = 1; r.node = 2; assert.equal(fightConfig(r, m).power[1], 0.95); assert.equal(newLevel(), 2);
});

test('seal: goes on a card it fits, one per card', () => {
  const m = newMeta(), r = newRun(m, 5), i = r.deck.findIndex(c => c.id === 'starfall'), k = r.deck.findIndex(c => c.id === 'knight');
  assert.equal(take(r, { type: 'seal', id: 'twin' }, i), false, 'Pair is for units'); assert.equal(r.node, 0);
  take(r, { type: 'seal', id: 'twin' }, k); assert.equal(r.deck[k].seal, 'twin'); assert.equal(r.node, 1);
  assert.equal(take(r, { type: 'seal', id: 'twin' }, k), false, 'it already has this one'); take(r, { type: 'seal', id: 'echo' }, k); assert.equal(r.deck[k].seal, 'echo', 'a new seal replaces the old');
  assert.ok(sealFits('rime', { id: 'starfall', lvl: 1 }) && !sealFits('rime', { id: 'blessing', lvl: 1 }) && canUpgrade({ id: 'knight', lvl: 2 }));
});

test('relics stay capped at three', () => {
  const m = newMeta(), r = newRun(m, 5); r.relics = RELICS.slice(0, MAX_RELICS);
  for (let i = 0; i < 50; i++) assert.ok(offer(r, m).every(x => x.type !== 'relic'));
  take(r, { type: 'relic', id: RELICS[4] }); assert.equal(r.relics.length, MAX_RELICS);
});

test('a run saved by 0.2.0 loads: level 3 becomes evolution a, an old reward is rolled again', () => {
  const m = newMeta(), r = newRun(m, 5); r.deck[1].lvl = 3; r.reward = [{ type: 'card', id: 'shield' }, { type: 'upgrade', index: 3 }, { type: 'relic', id: 'freeFirst' }]; r.unlockedNow = [];
  migrateRun(r, m); assert.equal(r.deck[1].evo, 'a'); assert.deepEqual(r.reward.map(o => o.type).slice(0, 2), ['card', 'upgrade']); assert.ok(!('index' in r.reward[1]));
  const cfg = fightConfig(r, m); assert.equal(cfg.decks[0][1].evo, 'a'); assert.equal(migrateRun(null, m), null);
});

test('skipping gives the boss bonus; the boss cannot be skipped', () => {
  const m = newMeta(), r = newRun(m, 9);
  assert.ok(skip(r)); assert.ok(r.bossBonus); assert.ok(skip(r)); assert.equal(r.node, 2); assert.ok(!canSkip(r)); assert.ok(!skip(r));
  const c = fightConfig(r, m); assert.ok(c.skipBonus); assert.equal(c.boss, 'builder');
});

test('a loss ends the run and grows the base (capped)', () => {
  const m = newMeta(), r = newRun(m, 1);
  afterFight(r, m, false); assert.ok(r.over && !r.won); assert.equal(m.base, 1); assert.equal(m.runs, 1);
  m.base = BASE_MAX; const r2 = newRun(m, 2); afterFight(r2, m, false); assert.equal(m.base, BASE_MAX);
});

test('the AI beats an idle player', () => {
  const S = newFight({ seed: 3 }); const B = newBrain(1, 0.6, 3);
  for (let i = 0; i < 136 / STEP && !S.over; i++) { think(S, B, STEP); step(S); }
  assert.equal(S.winner, 1); assert.ok(S.flags[1] >= 1);
});

test('the final boss ends the run as won, with no reward', () => {
  const m = newMeta(), r = newRun(m, 4); r.stage = STAGES.length - 1; r.node = 2;
  assert.equal(afterFight(r, m, true), null); assert.ok(r.over && r.won); assert.equal(m.wins, 1);
});

test('difficulty curve with the AI as the player (stage 1 cleared most of the time, the whole run rarely)', () => {
  const N = 60; let past1 = 0, won = 0;
  for (let i = 0; i < N; i++) { const r = playRun(newMeta(), 0.75, 1000 + i); if (r.stage >= 1) past1++; if (r.won) won++; }
  assert.ok(past1 / N >= 0.5 && past1 / N <= 0.95, `stage 1 cleared ${past1}/${N}`);
  assert.ok(won / N <= 0.25, `runs won ${won}/${N}`);
});
