// Whole fights and runs without the browser: both sides played by the AI. Used by tests and the balance scripts.
import { newFight, step, play, costOf, zoneOk, STEP } from './core.js';
import { newBrain, think } from './ai.js';
import { newRun, fightConfig, afterFight, take, skip, current, newMeta, finishWon, canUpgrade, sealFits } from './run.js';

// opts.idle: the player does nothing; opts.habit(S): a fixed habit tried before the AI thinks (the exploit bots) —
// returns true when it has played or wants the AI to wait
export function fight(cfg, playerSkill, opts = {}) {
  const S = newFight(cfg);
  const P = opts.idle ? null : newBrain(0, playerSkill, cfg.seed * 3 + 1), E = newBrain(1, cfg.skill ?? 0.6, cfg.seed * 5 + 2);
  const max = Math.round((90 + 45 + 1) / STEP);
  for (let i = 0; i < max && !S.over; i++) { if (P && !(opts.habit && opts.habit(S))) think(S, P, STEP); think(S, E, STEP); step(S); }
  return S;
}
// The reward policy of the bot: one of the three offers at random; a new card replaces a random card; an upgrade and
// a seal go on a random card they fit; an evolution is a coin flip.
export function pickReward(run, offers, rand) {
  const o = offers[Math.floor(rand() * offers.length)], at = (list) => list[Math.floor(rand() * list.length)];
  const idx = run.deck.map((c, i) => i);
  if (o.type === 'card') return [o, at(idx)];
  if (o.type === 'upgrade') return [o, at(idx.filter(i => canUpgrade(run.deck[i]))), rand() < 0.5 ? 'a' : 'b'];
  if (o.type === 'seal') return [o, at(idx.filter(i => sealFits(o.id, run.deck[i])))];
  return [o];
}
// plays a whole run; returns { stage, node, won, fights, deck }.  opts: skipAll, setup(run) before the first fight,
// habit (see fight)
export function playRun(meta, playerSkill, seed, { skipAll = false, setup = null, habit = null } = {}) {
  const run = newRun(meta, seed), rand = mulberry(seed * 7 + 3);
  if (setup) setup(run);
  let k = 0;
  while (!run.over && k++ < 20) {
    if (skipAll && run.node < 2) { skip(run); continue; }
    const S = fight(fightConfig(run, meta), playerSkill, { habit });
    const offers = afterFight(run, meta, S.winner === 0, rand);
    if (run.over) break;
    take(run, ...pickReward(run, offers, rand));
  }
  finishWon(run, meta);
  return { stage: run.stage, node: run.node, won: run.won, fights: run.fights, deck: run.deck, at: run.won ? 'won' : `${run.stage + 1}-${run.node + 1} (${current(run)?.name})` };
}
// The exploit bots' habits (balance: a lazy trick must not beat honest play).
// echoSpam: whenever the Echo card is in hand, nothing else is played — it goes down a lane as soon as it is affordable.
export const echoSpam = (S) => { const i = S.hand[0].findIndex(c => c.seal === 'echo'); if (i < 0) return false; if (S.energy[0] >= costOf(S, 0, S.hand[0][i])) play(S, 0, i, S.t % 20 < 10 ? -2.6 : 2.6, 2.2); return true; };
// dropSieger: the Besieger with Landing is dropped at the enemy towers' line every time it can be.
export const dropSieger = (S) => { const i = S.hand[0].findIndex(c => c.seal === 'drop'); if (i < 0 || S.energy[0] < costOf(S, 0, S.hand[0][i])) return false; const x = S.t % 20 < 10 ? -1.8 : 1.8; return zoneOk(S, 0, S.hand[0][i], x, -4.1) && play(S, 0, i, x, -4.1); };
function mulberry(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export { newMeta };
