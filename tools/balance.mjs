// Balance with bots (the AI plays both sides): node tools/balance.mjs [curve|cover|exploit ...]  [--n 200]
//   curve    how far runs get: the bot that picks one of the three rewards at random (and puts it on a random card),
//            and the bot that always upgrades — the one 0.2.0 was tuned with (80 % / 28 % / 9 % reached stages 2–4)
//   cover    every card at levels 1 and 2 and as each evolution, then every seal, in the start deck against the
//            stage-2 opponents: the share of fights won (a branch at 0 % or 100 % or never played is a fault)
//   exploit  two lazy tricks against the normal bot: Echo on a cheap unit and nothing else played while it is in the
//            hand; the Besieger with Landing dropped at the enemy towers every time. Neither may get further.
// The bots play new cards worse than a person does (spells and the barracks most of all): read the numbers as
// "nothing is broken", not as the strength of a card in good hands.
import { fight, playRun, pickReward, echoSpam, dropSieger, newMeta } from '../public/sim.js';
import { newRun, fightConfig, afterFight, take, POOL } from '../public/run.js';
import { CARDS, SEALS, START_DECK, sealOk } from '../public/core.js';

const args = process.argv.slice(2), ni = args.indexOf('--n'), N = ni >= 0 ? +args[ni + 1] : 200;
const what = args.filter((a, i) => !a.startsWith('--') && !(ni >= 0 && i === ni + 1)), all = !what.length;
const pct = (x, n) => (x / n * 100).toFixed(0).padStart(3) + '%';
const rnd = (a) => () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

function reach(name, play) {
  const r = [0, 0, 0, 0]; let won = 0;
  for (let i = 0; i < N; i++) { const o = play(1000 + i); for (let s = 0; s <= Math.min(3, o.stage); s++) r[s]++; if (o.won) won++; }
  console.log(name.padEnd(12), 'reached stages 1–4:', r.map(x => pct(x, N)).join(' '), ' won', pct(won, N));
}
// the run of the bot that takes the upgrade whenever one is offered
function upgrader(seed) {
  const meta = newMeta(), run = newRun(meta, seed), rand = rnd(seed * 7 + 3); let k = 0;
  while (!run.over && k++ < 20) {
    const S = fight(fightConfig(run, meta), 0.75), offers = afterFight(run, meta, S.winner === 0, rand); if (run.over) break;
    const up = offers.find(o => o.type === 'upgrade'); take(run, ...pickReward(run, up ? [up] : offers, rand));
  }
  return run;
}
if (all || what.includes('curve')) { console.log(`curve, ${N} runs`); reach('random', (s) => playRun(newMeta(), 0.75, s)); reach('upgrader', upgrader); }
if (all || what.includes('exploit')) {
  console.log(`exploit, ${N} runs`); reach('normal', (s) => playRun(newMeta(), 0.75, s));
  reach('echo', (s) => playRun(newMeta(), 0.75, s, { setup: (r) => { r.deck[0].seal = 'echo'; }, habit: echoSpam }));
  reach('landing', (s) => playRun(newMeta(), 0.75, s, { setup: (r) => { r.deck[2] = { id: 'sieger', lvl: 1, seal: 'drop' }; }, habit: dropSieger }));
}
if (all || what.includes('cover')) {
  const n = Math.max(30, Math.round(N / 4)), meta = newMeta();
  const slot = (id) => { const i = START_DECK.indexOf(id); return i >= 0 ? i : START_DECK.indexOf(CARDS[id].kind === 'building' ? 'catapult' : CARDS[id].kind === 'spell' ? 'starfall' : 'knight'); };
  const wins = (card) => { let w = 0, plays = 0; for (let i = 0; i < n; i++) { const r = newRun(meta, 500 + i); r.stage = 1; r.node = i % 3; r.deck[slot(card.id)] = { ...card }; const S = fight(fightConfig(r, meta), 0.75); if (S.winner === 0) w++; plays += S.log.filter(l => l.team === 0 && l.card === card.id).length; } return [pct(w, n), (plays / n).toFixed(1)]; };
  console.log(`cover, ${n} fights a build; the start deck wins ${wins({ id: 'knight', lvl: 1 })[0].trim()}`);
  for (const id of POOL) { const l1 = wins({ id, lvl: 1 }), l2 = wins({ id, lvl: 2 }), a = wins({ id, lvl: 3, evo: 'a' }), b = wins({ id, lvl: 3, evo: 'b' }); console.log(' ', id.padEnd(11), 'level 1', l1[0], ' level 2', l2[0], ' a', a[0], `(${a[1]} plays)`, ' b', b[0], `(${b[1]} plays)`); }
  for (const s of Object.keys(SEALS)) console.log('  seal', s.padEnd(7), ['knight', 'brute', 'gang', 'archer', 'catapult', 'starfall'].filter(id => sealOk(s, id)).map(id => `${id} ${wins({ id, lvl: 1, seal: s })[0].trim()}`).join('  '));
}
