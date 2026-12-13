// The run: 4 stages × 3 fights (warm-up, strong, boss), rewards «1 of 3», the deck of 8, relics, skips, and what
// stays between runs (the base, stakes). Plain data, saved after every screen.
// A reward is one of three different kinds: a new card (any of the pool not in the deck), an upgrade of a card of the
// player's choice (level 3 is a choice of two evolutions), and a relic or a seal (the player picks the card it goes on).
import { CARDS, START_DECK, RELICS, SEALS, sealOk } from './core.js';
import { LEVELS, MARCH_STAGES } from './march.js';
// A run is a duel run (the stages below: an opponent who plays cards) or a march (run.mode 'march', march.js: maps
// whose defences the deck breaks). Rewards, the deck, relics and the base are the same for both.

export const STAGES = [
  { fights: [
    { name: 'border', deck: ['knight', 'gang', 'archer', 'knight', 'gang', 'starfall', 'archer', 'knight'], lvl: 1, skill: 0.15, hp: 0.5 },
    { name: 'hills', deck: ['knight', 'gang', 'archer', 'gang', 'catapult', 'starfall', 'archer', 'knight'], lvl: 1, skill: 0.2, hp: 0.5 },
    { name: 'builder', boss: 'builder', deck: ['knight', 'gang', 'archer', 'catapult', 'knight', 'starfall', 'archer', 'gang'], lvl: 1, skill: 0.2, hp: 0.45 },
  ] },
  { fights: [
    { name: 'archers', deck: ['archer', 'archer', 'battlemage', 'knight', 'gang', 'starfall', 'watchtower', 'brute'], lvl: 1, skill: 0.45, hp: 0.9 },
    { name: 'flyers', deck: ['cloudmage', 'cloudmage', 'archer', 'knight', 'brute', 'starfall', 'gang', 'battlemage'], lvl: 1, skill: 0.5, hp: 0.95 },
    { name: 'draft', boss: 'draft', deck: ['cloudmage', 'cloudmage', 'brute', 'archer', 'battlemage', 'starfall', 'knight', 'gang'], lvl: 2, skill: 0.55, hp: 0.95, power: 0.95 },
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
export const POOL = ['knight', 'archer', 'brute', 'cloudmage', 'gang', 'battlemage', 'shield', 'axe', 'sieger', 'mender', 'lich', 'revenant', 'marksman', 'prowler', 'catapult', 'watchtower', 'barracks', 'starfall', 'blessing', 'coldsnap'];
export const MAX_RELICS = 3, BASE_MAX = 10;

// ---------- meta (between runs) ----------
export function newMeta() { return { v: 1, base: 0, stake: 0, maxStake: 0, runs: 0, wins: 0, best: 0 }; }
export const baseTowerHp = (meta) => 1 + Math.min(meta.base, BASE_MAX) * 0.03;         // +3 % tower health per step
export const baseEnergy = (meta) => (meta.base >= 5 ? 1 : 0) + (meta.base >= 10 ? 1 : 0);  // +1 starting energy at 5 and 10

// ---------- a run ----------
export function newRun(meta, seed = Date.now() % 1e9, mode = 'duel') {
  return { v: 1, mode, seed, stage: 0, node: 0, deck: START_DECK.map(id => ({ id, lvl: 1 })), relics: [], skipped: [], bossBonus: false, reward: null, over: false, won: false, fights: 0, stake: meta.stake };
}
// a run saved by 0.2.0: level-3 cards had one fixed perk (now evolution «a»), rewards named the card to upgrade
export function migrateRun(run, meta) {
  if (!run || !Array.isArray(run.deck)) return run;
  for (const c of run.deck) if (c.lvl >= 3 && !c.evo) c.evo = 'a';
  if (run.reward && run.reward.some(o => o.type === 'upgrade' && 'index' in o)) run.reward = offer(run, meta);
  return run;
}
export const stagesOf = (run) => (run && run.mode === 'march' ? MARCH_STAGES : STAGES);
export function current(run) { return stagesOf(run)[run.stage].fights[run.node]; }
// the arena's theme ('a' summer meadow, 'b' stone outpost, 'c' fairy valley): a duel changes it with the stage, the
// march with every map
export const themeOf = (run) => (run.mode === 'march' ? 'acb'[(run.stage * 3 + run.node) % 3] : 'acbb'[run.stage] || 'a');
export function fightConfig(run, meta) {
  const f = current(run), stake = run.stake || 0;
  if (run.mode === 'march') return {
    seed: run.seed * 31 + run.stage * 7 + run.node,
    decks: [run.deck.map(c => ({ ...c })), []], relics: [run.relics.slice(), []],
    level: LEVELS[f.name], levelName: f.name, defence: { hp: 1 + 0.12 * stake, dmg: 1 + 0.08 * stake },
    startEnergy: [5 + baseEnergy(meta), 0],
  };
  const lvl = Math.min(3, f.lvl + (stake >= 2 ? 1 : 0));
  return {
    seed: run.seed * 31 + run.stage * 7 + run.node,
    decks: [run.deck.map(c => ({ ...c })), f.deck.map(id => ({ id, lvl }))],     // opponents: no seals, evolution «a» at level 3
    relics: [run.relics.slice(), []],
    towerHp: [baseTowerHp(meta), f.hp * (1 + 0.1 * stake)],
    regen: [1, 1 + 0.05 * stake],
    power: [1, f.power || 1],
    boss: f.boss || null, skipBonus: !!(f.boss && run.bossBonus),
    startEnergy: [5 + baseEnergy(meta), 5],
    skill: Math.min(0.95, f.skill + 0.05 * stake),
  };
}
export const canSkip = (run) => run.node < 2 && !run.over && run.mode !== 'march';
export function skip(run) {
  if (!canSkip(run)) return false;
  run.skipped.push([run.stage, run.node]); run.bossBonus = true; run.node++; return true;
}

// after a fight; returns the reward offer or the run's end
export function afterFight(run, meta, won, rand = Math.random) {
  run.fights++;
  if (!won) { run.over = true; run.won = false; endRun(run, meta); return null; }
  if (run.stage === stagesOf(run).length - 1 && run.node === 2) { run.over = true; run.won = true; finishWon(run, meta); return null; }   // the final boss: no reward, the run is won
  run.reward = offer(run, meta, rand);
  return run.reward;
}

export const canUpgrade = (card) => card.lvl < 3;
// a new card comes at level 2 whatever it replaces (so taking it instead of a level-1 card is growth too, like an
// upgrade); the old card's evolution and seal go with the old card
export const newLevel = () => 2;
export const sealFits = (seal, card) => sealOk(seal, card.id) && card.seal !== seal;
export function offer(run, meta, rand = Math.random) {
  const inDeck = new Set(run.deck.map(c => c.id)), pickOne = (a) => a[Math.floor(rand() * a.length)];
  const seals = Object.keys(SEALS).filter(s => run.deck.some(c => sealFits(s, c)));
  const takeSeal = () => (seals.length ? { type: 'seal', id: seals.splice(Math.floor(rand() * seals.length), 1)[0] } : null);
  const out = [{ type: 'card', id: pickOne(POOL.filter(id => !inDeck.has(id))) }];
  out.push(run.deck.some(canUpgrade) ? { type: 'upgrade' } : takeSeal());
  const useless = run.mode === 'march' ? ['castleAwake', 'buildToRiver'] : [];          // the march: no own castle, building anywhere in the camp anyway
  const relicsLeft = RELICS.filter(r => !run.relics.includes(r) && !useless.includes(r));
  out.push(run.relics.length < MAX_RELICS && relicsLeft.length && rand() < 0.5 ? { type: 'relic', id: pickOne(relicsLeft) } : takeSeal());
  return out.filter(Boolean);
}
// Applies a chosen reward. `index` is the deck card it goes on: the one a new card replaces (-1 to decline), the one
// upgraded (with `evo` 'a' or 'b' when it reaches level 3), the one that gets the seal. An invalid choice changes
// nothing and returns false.
export function take(run, choice, index = -1, evo = 'a') {
  if (!choice) return advance(run);
  const card = run.deck[index];
  if (choice.type === 'card') { if (index >= 0) { if (!card) return false; run.deck[index] = { id: choice.id, lvl: newLevel(card) }; } }
  else if (choice.type === 'upgrade') { if (!card || !canUpgrade(card)) return false; card.lvl++; if (card.lvl === 3) card.evo = evo === 'b' ? 'b' : 'a'; }
  else if (choice.type === 'seal') { if (!card || !sealFits(choice.id, card)) return false; card.seal = choice.id; }
  else if (choice.type === 'relic') { if (run.relics.length < MAX_RELICS) run.relics.push(choice.id); }
  return advance(run);
}
function advance(run) {
  run.reward = null;
  if (run.node === 2) { run.stage++; run.node = 0; run.bossBonus = false; }
  else run.node++;
  if (run.stage >= stagesOf(run).length) { run.over = true; run.won = true; }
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
