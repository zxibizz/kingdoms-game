import test from 'node:test';
import assert from 'node:assert/strict';
import { newMeta, newRun, fightConfig, afterFight, take, skip, canSkip, offer, STAGES, MAX_RELICS, BASE_MAX, POOL, BASE_UNLOCKED } from '../public/run.js';
import { CARDS, START_DECK, RELICS } from '../public/core.js';
import { newFight, run as runFor } from '../public/core.js';
import { newBrain, think } from '../public/ai.js';
import { playRun } from '../public/sim.js';
import { STEP, step } from '../public/core.js';

const seq = (vals) => { let i = 0; return () => vals[i++ % vals.length]; };

test('content: stages, decks, pool', () => {
  assert.equal(STAGES.length, 4); for (const s of STAGES) assert.equal(s.fights.length, 3);
  assert.equal(POOL.length, 12); for (const id of POOL) assert.ok(CARDS[id], id);
  for (const s of STAGES) for (const f of s.fights) { assert.equal(f.deck.length, 8); for (const id of f.deck) assert.ok(CARDS[id], `${f.name}:${id}`); }
  assert.ok(STAGES.every(s => s.fights[2].boss)); assert.equal(BASE_UNLOCKED.length, 10);
});

test('a won fight offers card, upgrade and relic; taking advances', () => {
  const m = newMeta(), r = newRun(m, 5);
  const o = afterFight(r, m, true, seq([0.1, 0.5, 0.9]));
  assert.deepEqual(o.map(x => x.type), ['card', 'upgrade', 'relic']);
  assert.ok(!START_DECK.includes(o[0].id)); assert.ok(RELICS.includes(o[2].id));
  take(r, o[1]); assert.equal(r.node, 1); assert.equal(r.deck[o[1].index].lvl, 2);
  const o2 = afterFight(r, m, true, seq([0.3])); take(r, o2.find(x => x.type === 'card'), 3); assert.equal(r.deck[3].id, o2[0].id); assert.equal(r.node, 2);
  const o3 = afterFight(r, m, true, seq([0.3])); take(r, o3.find(x => x.type === 'relic')); assert.equal(r.stage, 1); assert.equal(r.node, 0); assert.equal(r.relics.length, 1);
});

test('relics are capped and a card reward falls back to an upgrade', () => {
  const m = newMeta(), r = newRun(m, 5); r.relics = RELICS.slice(0, MAX_RELICS);
  m.unlocked = START_DECK.slice();                       // nothing new to offer
  const o = offer(r, m, seq([0.2]));
  assert.ok(o.every(x => x.type === 'upgrade')); assert.equal(o.length, 3);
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

test('unlocks: shield on reaching stage 2, axe after the stage-3 boss', () => {
  const m = newMeta(), r = newRun(m, 3); r.node = 1; afterFight(r, m, true); assert.ok(!m.unlocked.includes('shield'), 'not before the stage-1 boss');
  r.node = 2; afterFight(r, m, true); assert.ok(m.unlocked.includes('shield'), 'beating the stage-1 boss reaches stage 2');
  r.stage = 2; r.node = 2; afterFight(r, m, true); assert.ok(m.unlocked.includes('axe'));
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
