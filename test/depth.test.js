// New cards, the two evolutions of every card and the seals: one test per rule, each also checking the event or
// flag the view shows it by.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CARDS, SEALS, EVOS, sealOk, cardCost, costOf, newFight, play, spawn, step, run, zoneOk, rateOf, charging, levelScale, STEP, RIVER, BRIDGES, BRIDGE_HALF, TOKEN_CAP, DOWN_TIME, HAND } from '../public/core.js';
import { POOL } from '../public/run.js';

const arena = (o = {}) => { const S = newFight({ seed: 7, ...o }); S.towers.forEach(t => (t.awake = false)); return S; };
const evo = (id, e, extra = {}) => ({ id, lvl: 3, evo: e, ...extra });
const one = (S, team, card, x, z) => spawn(S, team, card, 1, x, z)[0];
const fx = (S, kind) => S.fx.filter(f => f.kind === kind).length;
const tw = (S, team, kind, side) => S.towers.find(t => t.team === team && t.kind === kind && (side === undefined || Math.sign(t.x) === side));
const dummy = (S, x, z, id = 'brute') => { const u = one(S, 1, id, x, z); u.dmg = 0; u.speed = 0; u.deployT = 0; return u; };   // an enemy that stands and takes it

test('pool: 20 cards, every one with two evolutions', () => {
  assert.equal(POOL.length, 20); assert.equal(new Set(POOL).size, 20); assert.deepEqual([...EVOS].sort(), [...POOL].sort());
  const kinds = POOL.reduce((m, id) => ((m[CARDS[id].kind] = (m[CARDS[id].kind] || 0) + 1), m), {}); assert.deepEqual(kinds, { unit: 14, building: 3, spell: 3 });
  assert.equal(levelScale(2), 1.25); assert.equal(levelScale(3), 1.5);
});

// ---------- seals ----------
test('seals: which card each may go on', () => {
  const units = POOL.filter(id => CARDS[id].kind === 'unit'), builds = ['catapult', 'watchtower', 'barracks'];
  const want = { cheap: POOL, twin: units, blast: [...units, ...builds], drop: [...units, ...builds], rime: [...units.filter(id => id !== 'sieger'), 'catapult', 'watchtower', 'starfall'], leech: units, echo: POOL, armor: [...units, ...builds], opener: POOL };
  assert.deepEqual(Object.keys(SEALS).sort(), Object.keys(want).sort());
  for (const [s, ids] of Object.entries(want)) assert.deepEqual(POOL.filter(id => sealOk(s, id)).sort(), [...ids].sort(), s);
  assert.ok(!sealOk('cheap', 'servant'), 'tokens take no seals');
});
test('Discount and Pair change the cost; Pair doubles the group', () => {
  assert.equal(cardCost({ id: 'knight', lvl: 1, seal: 'cheap' }), 2); assert.equal(cardCost({ id: 'knight', lvl: 1, seal: 'twin' }), 5);
  const S = arena(); assert.equal(spawn(S, 0, { id: 'knight', lvl: 1, seal: 'twin' }, 0, 0, 3).length, 2); assert.equal(spawn(S, 0, { id: 'gang', lvl: 1, seal: 'twin' }, 0, 2, 3).length, 6);
  assert.equal(costOf(S, 0, { id: 'brute', lvl: 1, seal: 'cheap' }), 4);
});
test('Powder: a killed unit and a killed building explode, an expired building does not', () => {
  const S = arena(); const u = one(S, 0, { id: 'gang', lvl: 1, seal: 'blast' }, 0, 3), e = dummy(S, 0.5, 3); S.units.filter(x => x.team === 0 && x !== u).forEach(x => (x.hp = 0));
  u.hp = 1; e.dmg = 50; e.speed = 1; run(S, 4); assert.ok(fx(S, 'blast') >= 1); assert.ok(e.hp < e.maxHp);
  const S2 = arena(); spawn(S2, 0, { id: 'catapult', lvl: 1, seal: 'blast' }, 0, 0, 3); run(S2, 31); assert.equal(S2.builds.length, 0); assert.equal(fx(S2, 'blast'), 0);
  const S3 = arena(); const [b] = spawn(S3, 0, { id: 'catapult', lvl: 1, seal: 'blast' }, 0, 0, 3); b.hp = 5; spawn(S3, 1, 'starfall', 1, 0, 3); assert.equal(fx(S3, 'blast'), 1);
});
test('Landing: the enemy half up to the towers\' line, not the river', () => {
  const S = arena(), c = { id: 'knight', lvl: 1, seal: 'drop' };
  assert.ok(zoneOk(S, 0, c, 0, -3)); assert.ok(!zoneOk(S, 0, 'knight', 0, -3)); assert.ok(!zoneOk(S, 0, c, 0, 0.2)); assert.ok(!zoneOk(S, 0, c, 0, -5)); assert.ok(zoneOk(S, 0, { id: 'barracks', lvl: 1, seal: 'drop' }, 0, -3));
});
test('Rime slows what it hits; Leech heals the attacker', () => {
  const S = arena(), k = one(S, 0, { id: 'knight', lvl: 1, seal: 'rime' }, 0, 3), e = dummy(S, 0.6, 3); run(S, 2.5); assert.ok(e.slow > 0);
  const S2 = arena(), l = one(S2, 0, { id: 'knight', lvl: 1, seal: 'leech' }, 0, 3); dummy(S2, 0.6, 3); l.hp = 100; run(S2, 2.5); assert.ok(l.hp > 100); assert.ok(fx(S2, 'leech') >= 1); void k;
});
test('Echo: the played card is the next card again', () => {
  const S = arena({ decks: [['knight', 'archer', 'brute', 'gang', 'axe', 'shield', 'lich', 'sieger'].map((id, i) => ({ id, lvl: 1, seal: i === 0 ? 'echo' : undefined })), undefined].map(d => d || ['knight', 'archer', 'brute', 'gang', 'axe', 'shield', 'lich', 'sieger'].map(id => ({ id, lvl: 1 }))) });
  S.energy[0] = 10; const i = S.hand[0].findIndex(c => c.seal === 'echo'), j = i >= 0 ? i : (S.hand[0][0] = S.queue[0].splice(S.queue[0].findIndex(c => c.seal === 'echo'), 1, S.hand[0][0])[0], 0);
  assert.ok(play(S, 0, j, 0, 3)); assert.equal(S.queue[0][0].seal, 'echo'); assert.equal(S.hand[0].length, HAND);
});
test('Plating blocks two hits; Vanguard cards open the hand', () => {
  const S = arena(), k = one(S, 0, { id: 'knight', lvl: 1, seal: 'armor' }, 0, 3), e = one(S, 1, 'knight', 0.6, 3); e.deployT = 0; k.dmg = 0;
  run(S, 1.9); assert.equal(k.hp, k.maxHp); assert.equal(k.blocks, 0); assert.equal(fx(S, 'block'), 2); run(S, 1.5); assert.ok(k.hp < k.maxHp);
  for (let seed = 1; seed < 30; seed++) { const d = ['knight', 'archer', 'brute', 'gang', 'axe', 'shield', 'lich', 'sieger'].map((id, i) => ({ id, lvl: 1, seal: i >= 6 ? 'opener' : undefined })); const F = newFight({ seed, decks: [d, d] }); assert.deepEqual(F.hand[0].slice(0, 2).map(c => c.id), ['lich', 'sieger']); assert.equal(F.hand[0].length + F.queue[0].length, 8); }
});

// ---------- new cards ----------
test('Besieger walks past units to the tower', () => {
  const S = arena(), s = one(S, 0, 'sieger', 2.6, 2), e = dummy(S, 2.6, 1.6, 'knight'), t = tw(S, 1, 'side', 1), hp = t.hp;
  run(S, 20); assert.equal(e.hp, e.maxHp); assert.ok(t.hp < hp); void s;
});
test('Mender heals allies around her', () => {
  const S = arena(); one(S, 0, 'mender', 0, 3).speed = 0; const k = one(S, 0, 'knight', 0.5, 3); k.speed = 0; k.hp = 100; run(S, 3); assert.ok(k.hp >= 100 + 70); assert.ok(fx(S, 'heal') >= 1);
});
test('Lich raises bone servants, up to four; the side\'s cap holds', () => {
  const S = arena(), l = one(S, 0, 'lich', 0, 5); l.speed = 0; let most = 0; run(S, 40, () => { for (const u of S.units) if (u.owner === l.id) u.speed = 0; most = Math.max(most, S.units.filter(u => u.owner === l.id).length); });
  const mine = S.units.filter(u => u.owner === l.id); assert.equal(most, 4); assert.ok(mine.every(u => u.token && u.card === 'servant' && !u.ek && !u.seal)); assert.equal(fx(S, 'summon'), 4);
  const S2 = arena(); for (let i = 0; i < 6; i++) one(S2, 0, evo('lich', 'a'), -3 + i, 6).speed = 0; S2.units.forEach(u => (u.speed = 0)); run(S2, 30); assert.ok(S2.units.filter(u => u.token && u.team === 0).length <= TOKEN_CAP);
});
test('Revenant falls, rises once with the same id, then dies', () => {
  const S = arena(), r = one(S, 0, 'revenant', 0, 3), id = r.id; r.deployT = 0; r.speed = 0; r.dmg = 0;
  spawn(S, 1, 'starfall', 3, 0, 3); spawn(S, 1, 'starfall', 3, 0, 3); assert.ok(r.down > 0); assert.equal(fx(S, 'fall'), 1); assert.equal(fx(S, 'death'), 0);
  spawn(S, 1, 'starfall', 3, 0, 3); assert.ok(r.down > 0, 'cannot be hit while down');
  run(S, DOWN_TIME + 0.1); assert.equal(S.units.find(u => u.id === id), r); assert.ok(Math.abs(r.hp - r.maxHp * 0.5) < 1); assert.equal(fx(S, 'rise'), 1);
  spawn(S, 1, 'starfall', 3, 0, 3); spawn(S, 1, 'starfall', 3, 0, 3); step(S); assert.equal(S.units.length, 0); assert.equal(fx(S, 'death'), 1);
});
test('Marksman outranges a tower', () => {
  const S = newFight({ seed: 7 }), m = one(S, 0, 'marksman', 1.8, 2), t = tw(S, 1, 'side', 1), hp = t.hp; run(S, 25); assert.ok(t.hp < hp); assert.equal(m.hp, m.maxHp);
});
test('Prowler crosses the river anywhere', () => {
  const S = arena(), p = one(S, 0, 'prowler', 0, 1.5); let wet = 0; run(S, 4, () => { if (Math.abs(p.z) < RIVER - 0.1 && !BRIDGES.some(b => Math.abs(p.x - b) <= BRIDGE_HALF)) wet++; }); assert.ok(wet > 0); assert.ok(p.z < -RIVER);
});
test('Barracks sends out trainees and never shoots', () => {
  const S = arena(); spawn(S, 0, 'barracks', 1, 0, 4); dummy(S, 0, 2.5); run(S, 7); const t = S.units.filter(u => u.token && u.team === 0); assert.equal(t.length, 2); assert.ok(t.every(u => u.card === 'gang')); assert.equal(S.shots.length, 0);
});
test('Cold Snap freezes units, buildings and towers', () => {
  const S = newFight({ seed: 7 }), t = tw(S, 1, 'side', 1), k = one(S, 0, 'knight', t.x + 1.7, t.z + 0.6); k.deployT = 0; k.speed = 0; k.dmg = 0; const e = dummy(S, t.x + 0.5, t.z + 1);   // out of the other tower's reach
  spawn(S, 0, 'coldsnap', 1, t.x + 0.4, t.z + 0.6); assert.ok(e.stun >= 3 && e.frozen >= 3 && t.stun >= 3); run(S, 2.5); assert.equal(k.hp, k.maxHp, 'the frozen tower did not shoot'); run(S, 3); assert.ok(k.hp < k.maxHp);
});

// ---------- evolutions ----------
test('knight: Bulwark blocks every third hit; Frenzied swings faster when hurt', () => {
  const S = arena(), k = one(S, 0, evo('knight', 'a'), 0, 3); k.dmg = 0; const e = one(S, 1, 'gang', 0.5, 3); void e; run(S, 4); assert.ok(fx(S, 'block') >= 1); assert.equal(fx(S, 'block'), Math.floor(k.hits / 3));
  const b = one(arena(), 0, evo('knight', 'b'), 0, 3), full = rateOf(b); b.hp = b.maxHp * 0.2; assert.ok(rateOf(b) < full * 0.65);
});
test('archer: Fire Bolts burn; Volley shoots twice', () => {
  const S = arena(); one(S, 0, evo('archer', 'a'), 0, 5).speed = 0; const e = dummy(S, 0, 2); run(S, 2.2); assert.ok(e.burn); const hp = e.hp; S.units[0].dmg = 0; S.shots.length = 0; run(S, 1); assert.ok(e.hp < hp, 'burning hurts over time');
  const S2 = arena(), a = one(S2, 0, evo('archer', 'b'), 0, 5); a.speed = 0; a.deployT = 0; a.cd = 0; dummy(S2, 0, 2); dummy(S2, 1, 2); step(S2); assert.equal(S2.shots.length, 2); assert.notEqual(S2.shots[0].to, S2.shots[1].to);
});
test('brute: Stunner stuns; Wide Swing hits everyone around the target', () => {
  const S = arena(); one(S, 0, evo('brute', 'a'), 0, 3); const e = dummy(S, 0.7, 3); let stunned = 0; run(S, 2, () => { stunned = Math.max(stunned, e.stun); }); assert.ok(e.hp < e.maxHp); assert.ok(Math.abs(stunned - 0.5) < 0.05, 'half a second');
  const P = arena(); one(P, 0, 'brute', 0, 3); const p = dummy(P, 0.7, 3); let any = 0; run(P, 2, () => { any = Math.max(any, p.stun); }); assert.equal(any, 0, 'a plain brute does not stun');
  const S2 = arena(); one(S2, 0, evo('brute', 'b'), 0, 3); const e1 = dummy(S2, 0.7, 3), e2 = dummy(S2, 1.3, 3.2); run(S2, 2.2); assert.ok(e1.hp < e1.maxHp && e2.hp < e2.maxHp); assert.ok(fx(S2, 'swing') >= 1);
});
test('cloud mage: Tailwind speeds allies under it; Downpour slows', () => {
  const S = arena(); one(S, 0, evo('cloudmage', 'a'), 0, 3); const k = one(S, 0, 'knight', 0.4, 3); run(S, 1.5); assert.ok(k.wind > 0);
  const S2 = arena(); one(S2, 0, evo('cloudmage', 'b'), 0, 5).speed = 0; const e = dummy(S2, 0, 2.5); run(S2, 2.5); assert.ok(e.slow > 0);
});
test('gang: Extra Hand is four; Looters bring mana for a kill', () => {
  const S = arena(); assert.equal(spawn(S, 0, evo('gang', 'a'), 0, 0, 3).length, 4);
  const S2 = arena(), g = spawn(S2, 0, evo('gang', 'b'), 0, 0, 3); assert.equal(g.length, 3); const e = dummy(S2, 0.4, 3, 'servant'); e.hp = 10; S2.energy[0] = 0; run(S2, 1.6); assert.ok(e.hp <= 0); assert.equal(fx(S2, 'loot'), 1); assert.ok(S2.energy[0] >= 1);
});
test('battle mage: Chain jumps; Overcharge explodes every third bolt', () => {
  const S = arena(); one(S, 0, evo('battlemage', 'a'), 0, 6).speed = 0; dummy(S, 0, 2); const e2 = dummy(S, 1, 2); S.units.forEach(u => { u.speed = 0; }); run(S, 3); assert.ok(e2.hp < e2.maxHp);
  const S2 = arena(), m = one(S2, 0, evo('battlemage', 'b'), 0, 6); m.speed = 0; dummy(S2, 0, 2); const kinds = []; run(S2, 7, (s) => { for (const sh of s.shots) if (!kinds.includes(sh.id + sh.kind)) kinds.push(sh.id + sh.kind); }); assert.equal(kinds.filter(k => k.endsWith('charge')).length, Math.floor(m.n / 3)); assert.ok(m.n >= 3); assert.ok(fx(S2, 'blast') >= 1);
});
test('shield bearer: Thorns hurt melee attackers; Challenge takes their attention', () => {
  const S = arena(), s = one(S, 0, evo('shield', 'a'), 0, 3); s.dmg = 0; const e = one(S, 1, 'knight', 0.6, 3); run(S, 2.5); assert.ok(e.hp < e.maxHp); assert.ok(fx(S, 'thorn') >= 1);
  const S2 = arena(), sh = one(S2, 0, evo('shield', 'b'), 1.6, 3), a = one(S2, 0, 'archer', 0, 3.4), e2 = one(S2, 1, 'knight', 0, 2.6); e2.deployT = 0; step(S2); assert.equal(e2.target, sh.id, 'not the closer archer'); void a;
  const sg = one(S2, 1, 'sieger', 1.6, 2.4); sg.deployT = 0; step(S2); assert.notEqual(sg.target, sh.id, 'a besieger ignores the challenge');
});
test('axe thrower: Boomerang hits again on the way back; Heavy Axes knock back', () => {
  const S = arena(), a = one(S, 0, evo('axe', 'a'), 0, 6); a.speed = 0; const e = dummy(S, 0, 2.5); a.blocks = 2; let home = 0; run(S, 2, () => { if (S.shots.some(sh => sh.home)) home++; }); assert.ok(home > 0, 'the axe flies back'); assert.ok(Math.abs((e.maxHp - e.hp) - a.dmg * 1.5) < 1, 'a hit and half a hit'); assert.equal(a.blocks, 2, 'his own axe does not spend his shield');
  const S2 = arena(); one(S2, 0, evo('axe', 'b'), 0, 6).speed = 0; const g = dummy(S2, 0, 2.5, 'knight'); const big = dummy(S2, 0.3, 2.5); run(S2, 2.2); assert.ok(g.z < 2.2, 'the light one slid away'); assert.ok(Math.abs(big.z - 2.5) < 0.25, 'the heavy one stood');
});
test('besieger: Heavy Hand hits around the blow; Run-up speeds him and stuns the tower', () => {
  const S = arena(), t = tw(S, 1, 'side', 1); const s = one(S, 0, evo('sieger', 'a'), t.x, t.z + 1.3); s.deployT = 0; const e = dummy(S, t.x + 0.6, t.z + 0.6, 'knight'); run(S, 3); assert.ok(e.hp < e.maxHp); assert.ok(fx(S, 'swing') >= 1);
  const S2 = arena(), r = one(S2, 0, evo('sieger', 'b'), 2.6, 4); r.deployT = 0; run(S2, 2.7); assert.ok(charging(r)); const t2 = tw(S2, 1, 'side', 1); run(S2, 12); assert.equal(fx(S2, 'slam'), 1); assert.ok(!charging(r));
});
test('mender: Keeper heals towers; Ward shields every second pulse', () => {
  const S = arena(), t = tw(S, 0, 'side', 1); t.hp = 500; const m = one(S, 0, evo('mender', 'a'), t.x, t.z - 1); m.speed = 0; run(S, 3); assert.ok(t.hp > 500);
  const S2 = arena(); one(S2, 0, evo('mender', 'b'), 0, 3).speed = 0; const k = one(S2, 0, 'knight', 0.5, 3); k.speed = 0; run(S2, 2.9); assert.equal(k.blocks, 0); run(S2, 2); assert.equal(k.blocks, 1);
});
test('lich: Overlord raises two at a time; Reaping raises a fallen enemy', () => {
  const S = arena(), l = one(S, 0, evo('lich', 'a'), 0, 5); l.speed = 0; run(S, 4); assert.equal(S.units.filter(u => u.owner === l.id).length, 2);
  const S2 = arena(), l2 = one(S2, 0, evo('lich', 'b'), 0, 5); l2.speed = 0; l2.sumT = 99; const e = dummy(S2, 0, 3.5, 'knight'); e.hp = 5; run(S2, 3); assert.equal(fx(S2, 'reap'), 1); assert.equal(S2.units.filter(u => u.owner === l2.id).length, 1);
});
test('revenant: Twice rises twice; Last Word explodes on every death', () => {
  const S = arena(), r = one(S, 0, evo('revenant', 'a'), 0, 3); r.speed = 0; r.dmg = 0; for (let i = 0; i < 3; i++) { r.hp = 1; spawn(S, 1, 'starfall', 1, 0, 3); run(S, DOWN_TIME + 0.2); } assert.equal(fx(S, 'rise'), 2); assert.equal(S.units.length, 0);
  const S2 = arena(), r2 = one(S2, 0, evo('revenant', 'b'), 0, 3); r2.speed = 0; const e = dummy(S2, 0.8, 3); r2.hp = 1; spawn(S2, 1, 'starfall', 1, 0, 6.2); r2.deployT = 0; e.dmg = 10; run(S2, 2); assert.equal(fx(S2, 'blast'), 1); assert.ok(e.hp < e.maxHp);
});
test('marksman: Piercing hits everyone on the line; Stun Bolt stuns', () => {
  const S = arena(); one(S, 0, evo('marksman', 'a'), 0, 7).speed = 0; const e1 = dummy(S, 0, 3), e2 = dummy(S, 0, 2); run(S, 2); assert.ok(e1.hp < e1.maxHp && e2.hp < e2.maxHp); assert.ok(fx(S, 'pierce') >= 1);
  const S2 = arena(); one(S2, 0, evo('marksman', 'b'), 0, 7).speed = 0; const e = dummy(S2, 0, 3); let stunned = false; run(S2, 2, () => { if (e.stun > 0) stunned = true; }); assert.ok(stunned);
});
test('prowler: Shadow is unseen by towers until he strikes; Backstab triples the first hit', () => {
  const S = newFight({ seed: 7 }), t = tw(S, 1, 'side', 1), p = one(S, 0, evo('prowler', 'a'), t.x, t.z + 4); p.deployT = 0; let seenBefore = false; run(S, 6, () => { if (p.stealth && p.hp < p.maxHp) seenBefore = true; }); assert.ok(!seenBefore); assert.ok(!p.stealth && t.hp < t.maxHp);
  const S2 = arena(), b = one(S2, 0, evo('prowler', 'b'), 0, 3); b.deployT = 0; b.cd = 0; const e = dummy(S2, 0.5, 3); run(S2, 0.8); assert.ok(Math.abs((e.maxHp - e.hp) - b.dmg * 3) < 1); assert.equal(fx(S2, 'crit'), 1); run(S2, 1); assert.ok(Math.abs((e.maxHp - e.hp) - b.dmg * 4) < 1);
});
test('catapult: Two Stones; Burning Stones leave fire', () => {
  const S = arena(); spawn(S, 0, evo('catapult', 'a'), 0, 0, 5); dummy(S, 0, 1.5); let most = 0; run(S, 1.3, () => { most = Math.max(most, S.shots.length); }); assert.equal(most, 2);
  const S2 = arena(); spawn(S2, 0, evo('catapult', 'b'), 0, 0, 5); const e = dummy(S2, 0, 1.5); run(S2, 2.2); assert.ok(S2.zones.some(z => z.kind === 'fire')); const hp = e.hp; S2.builds.length = 0; S2.shots.length = 0; run(S2, 1.2); assert.ok(e.hp < hp);
});
test('watchtower: Two Arrows; Garrison walks out when it goes', () => {
  const S = arena(); spawn(S, 0, evo('watchtower', 'a'), 0, 0, 5); dummy(S, 0, 2); dummy(S, 0.8, 2); let most = 0; run(S, 1.3, () => { most = Math.max(most, S.shots.length); }); assert.equal(most, 2);
  const S2 = arena(); spawn(S2, 0, evo('watchtower', 'b'), 0, 0, 5); run(S2, 36); const g = S2.units.filter(u => u.team === 0); assert.equal(g.length, 2); assert.ok(g.every(u => u.card === 'archer' && u.token));
});
test('barracks: In Pairs; Swordsmen\'s Yard', () => {
  const S = arena(); spawn(S, 0, evo('barracks', 'a'), 0, 0, 4); dummy(S, 0, 2.5); run(S, 2.5); assert.equal(S.units.filter(u => u.token && u.team === 0).length, 2);
  const S2 = arena(); spawn(S2, 0, evo('barracks', 'b'), 0, 0, 4); dummy(S2, 0, 2.5); run(S2, 2.5); const t = S2.units.filter(u => u.token && u.team === 0); assert.equal(t.length, 1); assert.equal(t[0].card, 'knight');
});
test('starfall: Daze stuns; Burning Sky leaves fire', () => {
  const S = arena(), e = dummy(S, 0, 3); spawn(S, 0, evo('starfall', 'a'), 0, 0, 3); assert.ok(e.stun >= 1);
  const S2 = arena(), e2 = dummy(S2, 0, 3); spawn(S2, 0, evo('starfall', 'b'), 0, 0, 3); const hp = e2.hp; assert.equal(S2.zones.length, 1); run(S2, 4.5); assert.ok(e2.hp < hp); assert.equal(S2.zones.length, 0);
});
test('blessing: Aegis shields; Uplift hastens', () => {
  const S = arena(), k = one(S, 0, 'knight', 0, 3); spawn(S, 0, evo('blessing', 'a'), 0, 0, 3); assert.equal(k.blocks, 1);
  const S2 = arena(), k2 = one(S2, 0, 'knight', 0, 3), slow = rateOf(k2); spawn(S2, 0, evo('blessing', 'b'), 0, 0, 3); assert.ok(k2.haste > 4); assert.ok(rateOf(k2) < slow);
});
test('cold snap: Ice Field slows after the thaw; Shards hurt when the ice breaks', () => {
  const S = arena(), e = one(S, 1, 'knight', 0, 3); e.deployT = 0; spawn(S, 0, evo('coldsnap', 'a'), 0, 0, 3); run(S, 4.8); assert.ok(e.stun <= 0 && e.slow > 0); assert.ok(S.zones.some(z => z.kind === 'ice'));
  const S2 = arena(), e2 = dummy(S2, 0, 3); spawn(S2, 0, evo('coldsnap', 'b'), 0, 0, 3); run(S2, 4.4); assert.equal(e2.hp, e2.maxHp); run(S2, 0.3); assert.ok(e2.hp < e2.maxHp); assert.equal(fx(S2, 'shard'), 1);
});

test('slow also slows attacks; a level-3 card without a branch is branch a', () => {
  const S = arena(), k = one(S, 0, 'knight', 0, 3), r = rateOf(k); k.slow = 1; assert.ok(rateOf(k) > r);
  assert.equal(one(S, 0, { id: 'knight', lvl: 3 }, 1, 3).ek, 'knight:a'); assert.equal(one(S, 0, { id: 'knight', lvl: 2, evo: 'b' }, 2, 3).ek, '');
});
test('same seed, same plays, same fight — with every card, both evolutions and every seal', () => {
  const seals = Object.keys(SEALS), used = new Set();
  // four pairs of decks: the pool from four offsets, evolutions alternating one way and the other, seals in turn
  const deck = (off, flip) => Array.from({ length: 8 }, (_, i) => { const id = POOL[(off + i) % POOL.length], fit = seals.filter(s => sealOk(s, id)), c = { id, lvl: 3, evo: (i + flip) % 2 ? 'a' : 'b', seal: fit[(off + i * 2 + flip) % fit.length] }; used.add(id + ':' + c.evo); used.add(c.seal); return c; });
  const sim = (off, flip) => { const S = newFight({ seed: 42 + off, decks: [deck(off, flip), deck(off + 10, 1 - flip)], relics: [['fallenGang', 'slowSpells'], []] }); run(S, 60, (s) => { s.energy = [10, 10]; if (Math.round(s.t / STEP) % 45 === 0) { const k = Math.round(s.t / STEP / 45); play(s, 0, k % 4, k % 2 ? 2.6 : -2, 3); play(s, 0, (k + 1) % 4, 0, -2); play(s, 1, k % 4, k % 2 ? -2.6 : 2, -3); play(s, 1, (k + 2) % 4, 0, 2); } }); const { rnd, ...state } = S; void rnd; return JSON.stringify(state); };
  for (const off of [0, 5, 10, 15]) for (const flip of [0, 1]) { const a = sim(off, flip); assert.equal(a, sim(off, flip), `decks from ${off}, ${flip}`); assert.ok(!a.includes('null,null') && !a.includes('NaN')); }
  for (const id of POOL) for (const e of ['a', 'b']) assert.ok(used.has(id + ':' + e), id + ':' + e); for (const s of seals) assert.ok(used.has(s), s);
});

// ---------- found in review ----------
test('events keep their running number when the list is trimmed', () => {
  const S = arena(); for (let i = 0; i < 260; i++) S.fx.push({ t: 0, kind: 'hit', x: 0, z: 0 }); step(S);
  assert.equal(S.fx.length, 200); assert.equal(S.fxBase + S.fx.length, 260); S.fx.push({ t: 0, kind: 'hit', x: 0, z: 0 }); step(S); assert.equal(S.fxBase + S.fx.length, 261);
});
test('a deck of four: the played card comes back to the hand', () => {
  for (const seal of [undefined, 'echo']) { const d = ['knight', 'archer', 'brute', 'gang'].map((id, i) => ({ id, lvl: 1, seal: i === 0 ? seal : undefined })); const S = newFight({ seed: 3, decks: [d, d] }); S.energy[0] = 10; const i = S.hand[0].findIndex(c => c.id === 'knight'); assert.ok(play(S, 0, i, 0, 3)); assert.ok(S.hand[0].every(Boolean)); assert.equal(S.hand[0].length, HAND); }
});
test('death order: the blast first; a revenant that can rise leaves nothing else; summoned units leave nothing', () => {
  const S = arena({ relics: [['fallenGang'], []] }), r = one(S, 0, { id: 'revenant', lvl: 1, seal: 'blast' }, 0, 3), e = dummy(S, 0.6, 3); r.hp = 1; r.deployT = 0;
  spawn(S, 1, 'starfall', 1, 0, 6); e.dmg = 50; e.speed = 1; run(S, 1.5); assert.ok(r.down > 0); assert.deepEqual(S.fx.filter(f => ['blast', 'fall', 'death', 'summon'].includes(f.kind)).map(f => f.kind), ['blast', 'fall']);
  const S2 = arena({ relics: [['fallenGang'], []] }), l = one(S2, 1, evo('lich', 'b'), 0, 1); l.sumT = 99; l.dmg = 0; const t = spawn(S2, 0, 'servant', 1, 0, 2, 1, { token: true })[0]; t.hp = 0.5; spawn(S2, 1, 'starfall', 1, 0, 2);
  assert.equal(fx(S2, 'death'), 1); assert.equal(fx(S2, 'summon'), 1, 'only its own arrival: no relic fighter, no reaped servant'); assert.equal(fx(S2, 'reap'), 0);
});
test('thorns: an attacker that blows up on the counter-hit fells the shield bearer once', () => {
  const S = arena({ relics: [['fallenGang'], []] }), sh = one(S, 0, evo('shield', 'a'), 0, 3), k = one(S, 1, { id: 'knight', lvl: 1, seal: 'blast' }, 0.6, 3); sh.hp = 100; sh.dmg = 0; k.hp = 10; k.deployT = 0; k.cd = 0;
  run(S, 0.2); assert.equal(S.fx.filter(f => f.kind === 'death' && f.card === 'shield').length, 1); assert.equal(S.units.filter(u => u.team === 0 && u.card === 'gang').length, 1, 'one fighter of the relic for one death');
});
test('a revenant rises clean of what felled it', () => {
  const S = arena(), r = one(S, 0, 'revenant', 0, 3); r.deployT = 0; r.speed = 0; r.dmg = 0; r.hp = 5; spawn(S, 1, evo('starfall', 'a'), 0, 0, 3); assert.ok(r.down > 0); assert.equal(r.stun, 0);
  const a = one(S, 1, evo('archer', 'a'), 0, 0); a.deployT = 0; run(S, DOWN_TIME + 0.05); assert.ok(!(r.down > 0)); assert.equal(r.burn, null);
});
test('nobody ends up in the water: a trainee by the river, a servant reaped over it, a fighter after a prowler', () => {
  const S = arena({ relics: [['buildToRiver'], []] }); const [b] = spawn(S, 0, 'barracks', 1, 0, 1.25); b.spT = 0.1; dummy(S, 0, -3); let wet = 0, jump = 0; const last = new Map();
  const watch = (T) => () => { for (const u of T.units) { if (!u.air && !u.swims && Math.abs(u.z) < RIVER - 0.01 && !BRIDGES.some(br => Math.abs(u.x - br) <= BRIDGE_HALF + 0.31)) wet++; const p = last.get(u.id); if (p && Math.abs(u.x - p) > 0.5) jump++; last.set(u.id, u.x); } };
  run(S, 6, watch(S)); assert.ok(S.units.some(u => u.token)); assert.equal(wet, 0); assert.equal(jump, 0);
  const S2 = arena(), l = one(S2, 0, evo('lich', 'b'), 0, 2); l.sumT = 99; l.speed = 0; const c = one(S2, 1, 'cloudmage', 0, 0.2); c.hp = 1; c.speed = 0; last.clear(); run(S2, 4, watch(S2)); assert.equal(fx(S2, 'reap'), 1); assert.equal(wet, 0); assert.equal(jump, 0);
  for (const x of [3.4, -1.9, 2.6]) for (const team of [0, 1]) { const T = arena({ relics: team ? [[], ['buildToRiver']] : [['buildToRiver'], []] }), [pb] = spawn(T, team, evo('barracks', 'a'), 0, x, team ? -0.95 : 0.95); pb.spT = 0.1; last.clear(); run(T, 1.5, watch(T)); assert.equal(T.units.filter(u => u.token).length, 2, 'a pair came out'); }
  assert.equal(wet, 0, 'a pair of trainees by a bridge'); assert.equal(jump, 0);
  const L = arena(), lo = one(L, 0, evo('lich', 'a'), 2.6, 0.1); lo.speed = 0; lo.dmg = 0; lo.sumT = 0.1; last.clear(); run(L, 1.5, watch(L)); assert.equal(L.units.filter(u => u.owner === lo.id).length, 2); assert.equal(wet, 0, 'an Overlord on a bridge'); assert.equal(jump, 0);
  const S3 = arena(), p = one(S3, 1, 'prowler', 0.5, -0.3); p.speed = 0; p.dmg = 0; p.deployT = 0; const g = one(S3, 0, 'knight', 0.5, 2); g.deployT = 0; last.clear(); run(S3, 6, watch(S3)); assert.equal(wet, 0); assert.equal(jump, 0);
});
test('Double Shot looses two arrows at a lone enemy too; Shadow is unseen by buildings; Cold Snap lasts longer with levels', () => {
  const S = arena(); spawn(S, 0, evo('watchtower', 'a'), 0, 0, 5); dummy(S, 0, 2); let pair = []; run(S, 1.3, () => { if (S.shots.length === 2) pair = S.shots.map(sh => sh.dmg); }); assert.deepEqual(pair, [CARDS.watchtower.dmg * 1.5, CARDS.watchtower.dmg * 0.75], 'a full arrow and a half one');
  const S2 = arena(); spawn(S2, 1, 'watchtower', 1, 0, -2); const p = one(S2, 0, evo('prowler', 'a'), 3, 1.5); p.speed = 0; p.deployT = 0; p.range = 0.01; run(S2, 4); assert.equal(p.hp, p.maxHp); const q = one(S2, 0, 'prowler', 3, 1.5); q.speed = 0; q.range = 0.01; run(S2, 4); assert.ok(q.hp < q.maxHp);
  const S3 = arena(), a = dummy(S3, 0, 3), b = dummy(S3, 3, 3); spawn(S3, 0, { id: 'coldsnap', lvl: 1 }, 0, 0, 3); spawn(S3, 0, { id: 'coldsnap', lvl: 2 }, 0, 3, 3); assert.equal(a.stun, 3); assert.equal(b.stun, 3.75);
});
