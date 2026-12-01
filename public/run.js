// The run: 4 stages × 3 fights (warm-up, strong, boss), rewards «1 of 3», the deck of 8, relics, skips, and what
// stays between runs (the base, unlocked cards, stakes). Plain data, saved after every screen.
import { CARDS, START_DECK, RELICS } from './core.js';

export const STAGES = [
  { fights: [
    { name: 'border', deck: ['knight', 'gang', 'archer', 'knight', 'gang', 'starfall', 'archer', 'knight'], lvl: 1, skill: 0.15, hp: 0.5 },
    { name: 'hills', deck: ['knight', 'gang', 'archer', 'gang', 'catapult', 'starfall', 'archer', 'knight'], lvl: 1, skill: 0.2, hp: 0.5 },
    { name: 'builder', boss: 'builder', deck: ['knight', 'gang', 'archer', 'catapult', 'knight', 'starfall', 'archer', 'gang'], lvl: 1, skill: 0.2, hp: 0.45 },
  ] },
  { fights: [
    { name: 'archers', deck: ['archer', 'archer', 'battlemage', 'knight', 'gang', 'starfall', 'watchtower', 'brute'], lvl: 1, skill: 0.45, hp: 0.9 },
    { name: 'flyers', deck: ['cloudmage', 'cloudmage', 'archer', 'knight', 'brute', 'starfall', 'gang', 'battlemage'], lvl: 1, skill: 0.5, hp: 0.95 },
    { name: 'draft', boss: 'draft', deck: ['cloudmage', 'cloudmage', 'brute', 'archer', 'battlemage', 'starfall', 'knight', 'gang'], lvl: 2, skill: 0.55, hp: 0.95 },
  ] },
  { fights: [
    { name: 'river', deck: ['gang', 'gang', 'knight', 'brute', 'archer', 'starfall', 'cloudmage', 'battlemage'], lvl: 2, skill: 0.55, hp: 1.0 },
    { name: 'wizards', deck: ['battlemage', 'battlemage', 'cloudmage', 'shield', 'archer', 'starfall', 'watchtower', 'knight'], lvl: 2, skill: 0.6, hp: 1.0 },
    { name: 'fog', boss: 'fog', deck: ['brute', 'shield', 'battlemage', 'cloudmage', 'archer', 'starfall', 'catapult', 'gang'], lvl: 2, skill: 0.65, hp: 1.05 },
  ] },
  { fights: [
    { name: 'guard', deck: ['shield', 'brute', 'axe', 'knight', 'battlemage', 'starfall', 'watchtower', 'archer'], lvl: 2, skill: 0.65, hp: 1.05 },
    { name: 'siege', deck: ['catapult', 'watchtower', 'brute', 'shield', 'axe', 'starfall', 'cloudmage', 'archer'], lvl: 2, skill: 0.7, hp: 1.1 },
    { name: 'baron', boss: 'baron', deck: ['brute', 'shield', 'axe', 'battlemage', 'cloudmage', 'starfall', 'catapult', 'knight'], lvl: 3, skill: 0.75, hp: 1.1 },
  ] },
];
export const KINDS = ['warmup', 'strong', 'boss'];
export const POOL = ['knight', 'archer', 'brute', 'cloudmage', 'gang', 'battlemage', 'catapult', 'starfall', 'watchtower', 'blessing', 'shield', 'axe'];
export const BASE_UNLOCKED = [...START_DECK, 'watchtower', 'blessing'];
export const MAX_RELICS = 3, BASE_MAX = 10;

// ---------- meta (between runs) ----------
export function newMeta() { return { v: 1, base: 0, unlocked: BASE_UNLOCKED.slice(), stake: 0, maxStake: 0, runs: 0, wins: 0, best: 0 }; }
export const baseTowerHp = (meta) => 1 + Math.min(meta.base, BASE_MAX) * 0.03;         // +3 % tower health per step
export const baseEnergy = (meta) => (meta.base >= 5 ? 1 : 0) + (meta.base >= 10 ? 1 : 0);  // +1 starting energy at 5 and 10

// ---------- a run ----------
export function newRun(meta, seed = Date.now() % 1e9) {
  return { v: 1, seed, stage: 0, node: 0, deck: START_DECK.map(id => ({ id, lvl: 1 })), relics: [], skipped: [], bossBonus: false, reward: null, over: false, won: false, fights: 0, stake: meta.stake, unlockedNow: [] };
}
export function current(run) { return STAGES[run.stage].fights[run.node]; }
export function fightConfig(run, meta) {
  const f = current(run), stake = run.stake || 0;
  const lvl = Math.min(3, f.lvl + (stake >= 2 ? 1 : 0));
  return {
    seed: run.seed * 31 + run.stage * 7 + run.node,
    decks: [run.deck.map(c => ({ ...c })), f.deck.map(id => ({ id, lvl }))],
    relics: [run.relics.slice(), []],
    towerHp: [baseTowerHp(meta), f.hp * (1 + 0.1 * stake)],
    regen: [1, 1 + 0.05 * stake],
    boss: f.boss || null, skipBonus: !!(f.boss && run.bossBonus),
    startEnergy: [5 + baseEnergy(meta), 5],
    skill: Math.min(0.95, f.skill + 0.05 * stake),
  };
}
export const canSkip = (run) => run.node < 2 && !run.over;
export function skip(run) {
  if (!canSkip(run)) return false;
  run.skipped.push([run.stage, run.node]); run.bossBonus = true; run.node++; return true;
}

// after a fight; returns the reward offer or the run's end
export function afterFight(run, meta, won, rand = Math.random) {
  run.fights++;
  if (!won) { run.over = true; run.won = false; endRun(run, meta); return null; }
  if (run.stage === 0 && run.node === 2 && !meta.unlocked.includes('shield')) unlock(run, meta, 'shield');   // reaching stage 2
  if (run.stage === 2 && run.node === 2 && !meta.unlocked.includes('axe')) unlock(run, meta, 'axe');
  if (run.stage === STAGES.length - 1 && run.node === 2) { run.over = true; run.won = true; finishWon(run, meta); return null; }   // the final boss: no reward, the run is won
  run.reward = offer(run, meta, rand);
  return run.reward;
}
function unlock(run, meta, id) { meta.unlocked.push(id); run.unlockedNow.push(id); }

export function offer(run, meta, rand = Math.random) {
  const inDeck = new Set(run.deck.map(c => c.id));
  const fresh = meta.unlocked.filter(id => !inDeck.has(id));
  const upgradable = run.deck.map((c, i) => ({ c, i })).filter(o => o.c.lvl < 3);
  const pickOne = (a) => a[Math.floor(rand() * a.length)];
  const ups = upgradable.slice(); const takeUp = () => { if (!ups.length) return null; const k = Math.floor(rand() * ups.length); return { type: 'upgrade', index: ups.splice(k, 1)[0].i }; };
  const out = [];
  out.push(fresh.length ? { type: 'card', id: pickOne(fresh) } : takeUp());
  out.push(takeUp());
  const relicsLeft = RELICS.filter(r => !run.relics.includes(r));
  out.push(run.relics.length < MAX_RELICS && relicsLeft.length ? { type: 'relic', id: pickOne(relicsLeft) } : takeUp());
  return out.filter(Boolean);
}
// apply a chosen reward; a new card needs the index of the card it replaces (or -1 to decline)
export function take(run, choice, replaceIndex = -1) {
  if (!choice) return advance(run);
  if (choice.type === 'upgrade') run.deck[choice.index].lvl = Math.min(3, run.deck[choice.index].lvl + 1);
  if (choice.type === 'relic' && run.relics.length < MAX_RELICS) run.relics.push(choice.id);
  if (choice.type === 'card' && replaceIndex >= 0) run.deck[replaceIndex] = { id: choice.id, lvl: 1 };
  return advance(run);
}
function advance(run) {
  run.reward = null;
  if (run.node === 2) { run.stage++; run.node = 0; run.bossBonus = false; }
  else run.node++;
  if (run.stage >= STAGES.length) { run.over = true; run.won = true; }
  return run;
}
export function endRun(run, meta) {
  meta.runs++; meta.best = Math.max(meta.best, run.stage * 3 + run.node + (run.won ? 1 : 0));
  if (meta.base < BASE_MAX) meta.base++;
  if (run.won) { meta.wins++; if (run.stake >= meta.maxStake && meta.maxStake < 3) meta.maxStake = run.stake + 1; }
  return meta;
}
export function finishWon(run, meta) { if (run.won && !run.ended) { run.ended = true; endRun(run, meta); } }
export const cardOk = (id) => !!CARDS[id];
