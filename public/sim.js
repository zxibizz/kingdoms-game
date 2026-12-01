// Whole fights and runs without the browser: both sides played by the AI. Used by tests and the balance script.
import { newFight, step, STEP } from './core.js';
import { newBrain, think } from './ai.js';
import { newRun, fightConfig, afterFight, take, skip, current, newMeta, finishWon } from './run.js';

export function fight(cfg, playerSkill, opts = {}) {
  const S = newFight(cfg);
  const P = opts.idle ? null : newBrain(0, playerSkill, cfg.seed * 3 + 1), E = newBrain(1, cfg.skill ?? 0.6, cfg.seed * 5 + 2);
  const max = Math.round((90 + 45 + 1) / STEP);
  for (let i = 0; i < max && !S.over; i++) { if (P) think(S, P, STEP); think(S, E, STEP); step(S); }
  return S;
}
// plays a whole run with a simple reward policy; returns { stage, node, won, fights }
export function playRun(meta, playerSkill, seed, { skipAll = false } = {}) {
  const run = newRun(meta, seed);
  let k = 0;
  while (!run.over && k++ < 20) {
    if (skipAll && run.node < 2) { skip(run); continue; }
    const S = fight(fightConfig(run, meta), playerSkill);
    const offerList = afterFight(run, meta, S.winner === 0, mulberry(seed + k));
    if (run.over) break;
    const up = offerList.find(o => o.type === 'upgrade'), relic = offerList.find(o => o.type === 'relic');
    take(run, relic || up || offerList[0], offerList[0].type === 'card' ? 0 : -1);
  }
  finishWon(run, meta);
  return { stage: run.stage, node: run.node, won: run.won, fights: run.fights, at: run.won ? 'won' : `${run.stage + 1}-${run.node + 1} (${current(run)?.name})` };
}
function mulberry(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export { newMeta };
