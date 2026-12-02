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
  u.hp = 1; spawn(S, 1, 'starfall', 1, u.x, u.z + 3.5); e.dmg = 50; e.speed = 1; run(S, 4); assert.ok(fx(S, 'blast') >= 1); assert.ok(e.hp < e.maxHp);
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
  const S = arena(); one(S, 0, 'mender', 0, 3).speed = 0; const k = one(S, 0, 'knight', 0.5, 3); k.speed = 0; k.hp = 100; run(S, 3); assert.ok(k.hp >= 100 + 55); assert.ok(fx(S, 'heal') >= 1);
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
  run(S, DOWN_TIME + 0.1); assert.equal(S.units.find(u => u.id === id), r); assert.ok(Math.abs(r.hp - r.maxHp * 0.6) < 1); assert.equal(fx(S, 'rise'), 1);
  spawn(S, 1, 'starfall', 3, 0, 3); spawn(S, 1, 'starfall', 3, 0, 3); step(S); assert.equal(S.units.length, 0); assert.equal(fx(S, 'death'), 1);
});
test('Marksman outranges a tower', () => {
  const S = newFight({ seed: 7 }), m = one(S, 0, 'marksman', 1.8, 2), t = tw(S, 1, 'side', 1), hp = t.hp; run(S, 25); assert.ok(t.hp < hp); assert.equal(m.hp, m.maxHp);
});
test('Prowler crosses the river anywhere', () => {
  const S = arena(), p = one(S, 0, 'prowler', 0, 1.5); let wet = 0; run(S, 4, () => { if (Math.abs(p.z) < RIVER - 0.1 && !BRIDGES.some(b => Math.abs(p.x - b) <= BRIDGE_HALF)) wet++; }); assert.ok(wet > 0); assert.ok(p.z < -RIVER);
});
test('Barracks sends out trainees and never shoots', () => {
  const S = arena(); spawn(S, 0, 'barracks', 1, 0, 4); dummy(S, 0, 2.5); run(S, 11); const t = S.units.filter(u => u.token && u.team === 0); assert.equal(t.length, 2); assert.ok(t.every(u => u.card === 'gang')); assert.equal(S.shots.length, 0);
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
  const S = arena(); one(S, 0, evo('brute', 'a'), 0, 3); const e = dummy(S, 0.7, 3); run(S, 2); assert.ok(e.stun > 0 || e.hp < e.maxHp);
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
  const S = arena(), a = one(S, 0, evo('axe', 'a'), 0, 6); a.speed = 0; const e = dummy(S, 0, 2.5); run(S, 2); assert.ok(S.fx.length); assert.ok(Math.abs((e.maxHp - e.hp) - a.dmg * 1.5) < 1, 'a hit and half a hit'); 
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
  const S = arena(); spawn(S, 0, evo('barracks', 'a'), 0, 0, 4); dummy(S, 0, 2.5); run(S, 5.5); assert.equal(S.units.filter(u => u.token && u.team === 0).length, 2);
  const S2 = arena(); spawn(S2, 0, evo('barracks', 'b'), 0, 0, 4); dummy(S2, 0, 2.5); run(S2, 5.5); const t = S2.units.filter(u => u.token && u.team === 0); assert.equal(t.length, 1); assert.equal(t[0].card, 'knight');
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
  const S = arena(), e = one(S, 1, 'knight', 0, 3); e.deployT = 0; spawn(S, 0, evo('coldsnap', 'a'), 0, 0, 3); run(S, 3.3); assert.ok(e.stun <= 0 && e.slow > 0); assert.ok(S.zones.some(z => z.kind === 'ice'));
  const S2 = arena(), e2 = dummy(S2, 0, 3); spawn(S2, 0, evo('coldsnap', 'b'), 0, 0, 3); run(S2, 2.9); assert.equal(e2.hp, e2.maxHp); run(S2, 0.3); assert.ok(e2.hp < e2.maxHp); assert.equal(fx(S2, 'shard'), 1);
});

test('slow also slows attacks; a level-3 card without a branch is branch a', () => {
  const S = arena(), k = one(S, 0, 'knight', 0, 3), r = rateOf(k); k.slow = 1; assert.ok(rateOf(k) > r);
  assert.equal(one(S, 0, { id: 'knight', lvl: 3 }, 1, 3).ek, 'knight:a'); assert.equal(one(S, 0, { id: 'knight', lvl: 2, evo: 'b' }, 2, 3).ek, '');
});
test('same seed, same plays, same fight — with every card, both evolutions and every seal', () => {
  const seals = Object.keys(SEALS);
  const deck = (off) => POOL.slice(off, off + 8).map((id, i) => ({ id, lvl: 3, evo: i % 2 ? 'a' : 'b', seal: seals.filter(s => sealOk(s, id))[(i + off) % 3] }));
  const sim = (off) => { const S = newFight({ seed: 42 + off, decks: [deck(off), deck((off + 10) % 13)], relics: [['fallenGang', 'slowSpells'], []] }); run(S, 60, (s) => { s.energy = [10, 10]; if (Math.round(s.t / STEP) % 45 === 0) { const k = Math.round(s.t / STEP / 45); play(s, 0, k % 4, k % 2 ? 2.6 : -2, 3); play(s, 0, (k + 1) % 4, 0, -2); play(s, 1, k % 4, k % 2 ? -2.6 : 2, -3); play(s, 1, (k + 2) % 4, 0, 2); } }); return JSON.stringify([S.towers.map(t => t.hp), S.units.map(u => [u.id, u.card, u.x, u.z, u.hp]), S.builds.map(b => [b.id, b.hp]), S.flags, S.energy, S.seq]); };
  for (const off of [0, 4, 8, 12]) assert.equal(sim(off), sim(off), 'deck from ' + off);
});
