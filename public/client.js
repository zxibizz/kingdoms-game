// The page: screens and input. The rules are in core.js (fight), ai.js (opponent) and run.js (the run); the 3D arena
// in view.js. The shell (window, sound, saving, updates, languages, settings) comes from kit/.
import './lang.js';   // first: it puts the words into the page
import { initNav, toHub, IN_HUB } from './hubnav.js';
import { VERSION } from './version.js';
import { t } from './kit/i18n.js';
import { initShell, loop, view as win } from './kit/shell.js';
import { initAudio, note, burst, knock, haptic } from './kit/audio.js';
import { load, save, loadSettings } from './kit/store.js';
import { initUpdate, home as updateHome } from './kit/update.js';
import { addIcons } from './kit/icons.js';
import { $, on, langSheet, settingsSheet, anySheetOpen, versionLabel } from './kit/ui.js';
import { CARDS, newFight, play, step, STEP, FIGHT_TIME, OVERTIME, ENERGY_MAX, costOf, cardCost, zoneOk } from './core.js';
import { newBrain, think } from './ai.js';
import { LEVELS } from './march.js';
import { stagesOf, KINDS, newMeta, newRun, migrateRun, fightConfig, themeOf, afterFight, take, skip, canSkip, canUpgrade, newLevel, sealFits, current, finishWon, MAX_RELICS, BASE_MAX, POOL } from './run.js';
import { createView } from './view.js';

addIcons();
const SET_KEY = 'kingdoms.settings', META_KEY = 'kingdoms.meta', RUN_KEY = 'kingdoms.run';
const settings = loadSettings(SET_KEY, { vol: 0.6, music: 0, haptic: true });
const meta = { ...newMeta(), ...load(META_KEY, 1, {}) };
let run = migrateRun(load(RUN_KEY, 1, null), meta);
const saveAll = () => { save(META_KEY, meta); save(RUN_KEY, run); };
initAudio(settings);
const query = new URLSearchParams(location.search);
const SPEED = Math.max(1, Math.min(20, +(query.get('speed') || 1)));   // for the browser checks

// ---------- sound ----------
let lastKnock = 0;
const sfx = {
  tap() { note(660, { type: 'triangle', vol: 0.12, dur: 0.08 }); },
  deploy() { note(392, { type: 'triangle', vol: 0.18, dur: 0.16, lp: 2200 }); note(587, { vol: 0.08, dur: 0.2, delay: 0.04 }); haptic(10); },
  hit() { const n = performance.now(); if (n - lastKnock < 110) return; lastKnock = n; knock(0.35, { f: 180 + Math.random() * 80 }); },
  spell() { for (let i = 0; i < 5; i++) note(880 + i * 140, { type: 'sine', vol: 0.07, dur: 0.18, delay: i * 0.05 }); },
  boom() { burst({ f0: 320, f1: 70, vol: 0.2, dur: 0.3 }); haptic(15); },
  chime() { note(988, { type: 'sine', vol: 0.09, dur: 0.16 }); note(1319, { type: 'sine', vol: 0.07, dur: 0.2, delay: 0.07 }); },
  tower() { burst({ f0: 500, f1: 80, vol: 0.32, dur: 0.6 }); knock(1, { f: 90 }); haptic(40); },
  win() { [523, 659, 784, 1046].forEach((f, i) => note(f, { type: 'triangle', vol: 0.18, dur: 0.3, delay: i * 0.11 })); },
  lose() { [440, 370, 311, 262].forEach((f, i) => note(f, { type: 'triangle', vol: 0.16, dur: 0.32, delay: i * 0.13 })); },
};

// ---------- screen ----------
let V = null, mode = 'load', portraits = {};
const SCREENS = ['home', 'map', 'battle', 'reward', 'deck', 'end', 'pause'];
// a seal's mark on a card: a sign in a coloured dot (U+FE0E keeps the signs as text, not emoji)
const SEAL = { cheap: ['−1', '#2f9e55'], twin: ['×2', '#3a80f0'], blast: ['✸\uFE0E', '#e0662a'], drop: ['⚑\uFE0E', '#8a5ad8'], rime: ['❄\uFE0E', '#3aa8d8'], leech: ['♥\uFE0E', '#d83a5a'], echo: ['↻\uFE0E', '#c08a1a'], armor: ['◆\uFE0E', '#6a7a9a'], opener: ['①\uFE0E', '#b0407a'] };
const sealEl = (id, big = false) => `<span class="seal${big ? ' big' : ''}" style="background:${SEAL[id][1]}">${SEAL[id][0]}</span>`;
function show(id) { $('sheet').hidden = true; for (const s of SCREENS) $(s).hidden = s !== id && !(id === 'pause' && s === 'battle'); $('bars').hidden = !(id === 'battle' || id === 'pause'); }
function layout() {
  const top = win.top || 0, bot = win.insets ? win.insets.b : 0;
  document.documentElement.style.setProperty('--top', top + 'px'); document.documentElement.style.setProperty('--bot', bot + 'px');
  if (V) V.resize(win.w || innerWidth, win.h || innerHeight, top + 62, 184 + bot);
}
initShell({ resize: layout });

// ---------- the fight ----------
let hintT = 0, S = null, brain = null, cfg = null, acc = 0, sel = -1, drag = null, ended = false, demo = null, otShown = false;
function startFight() {
  cfg = fightConfig(run, meta); S = newFight(cfg); S.theme = query.get('theme') || themeOf(run); brain = S.march ? null : newBrain(1, cfg.skill, cfg.seed);   // the march: the map has no hand
  acc = 0; sel = -1; ended = false; otShown = false; mode = 'battle'; show('battle');
  $('banner').hidden = true; $('endBtn').hidden = true;
  const f = current(run); $('stageLbl').textContent = `${run.stage + 1}-${run.node + 1} · ${t((S.march ? 'lvl.' : 'foe.') + f.name)}`;
  const hint = S.march ? (f.boss ? t('mrule.' + f.boss) : run.stage === 0 && run.node === 0 ? t('march.goal') : '') : '';   // the march: the castle's rule, or the goal on the first map
  clearTimeout(hintT); if (hint) { banner(hint, true); hintT = setTimeout(() => { if (!ended && mode === 'battle') $('banner').hidden = true; }, 3200); }
  $('relicBar').innerHTML = Array.from({ length: MAX_RELICS }, (_, i) => run.relics[i] ? `<span class="rl" title="${t('relic.' + run.relics[i])}">✦</span>` : '<span class="rl e"></span>').join('');
  drawHand(true);
}
function newDemo() {
  const d = newFight({ seed: (Date.now() % 1e6) | 1 }); return { S: d, a: newBrain(0, 0.7, 11), b: newBrain(1, 0.7, 12) };
}
function cardEl(c, { w = '', hidden = false, idx = -1, cost = true } = {}) {
  const k = CARDS[c.id], img = portraits[c.id], lvl = c.lvl || 1;
  const art = img ? `<img src="${img}" alt="">` : '';
  // level dots; at level 3 the third is the evolution's mark (I or II)
  const dots = lvl >= 3 ? `<b class="max"></b><b class="max"></b><span class="evo">${c.evo === 'b' ? 'II' : 'I'}</span>` : [1, 2, 3].map(i => `<b class="${i <= lvl ? 'on' : ''}"></b>`).join('');
  const marks = c.seal ? sealEl(c.seal) : '';
  return `<div class="kc${hidden ? ' hid' : ''}" ${idx >= 0 ? `data-i="${idx}"` : ''} style="${w}"><div class="cf k-${k.kind}">${art}<div class="lv">${dots}</div>${cost ? `<div class="gem"><span>${cardCost(c)}</span></div>` : ''}${hidden ? '' : marks}</div><div class="nm">${t('card.' + c.id)}</div></div>`;
}
const cardKey = (c) => (c ? c.id + c.lvl + (c.evo || '') + (c.seal || '') : '');
let handKey = '';
let handIds = [], handCache = { e: -1, no: '', sel: -2, full: null, segs: [] };
function drawHand(force = false) {
  const ids = S.hand[0].map(cardKey), next = cardKey(S.queue[0][0]) + (cfg.boss === 'fog' ? '?' : '');
  const row = $('handRow');
  if (force || row.children.length !== ids.length) { row.innerHTML = S.hand[0].map((c, i) => cardEl(c, { idx: i })).join(''); handIds = ids.slice(); handKey = ''; handCache.no = ''; handCache.sel = -2; }
  else for (let i = 0; i < ids.length; i++) if (ids[i] !== handIds[i]) {
    // a played card's slot: the next card slides in from the "next" spot
    const old = row.children[i], tmp = document.createElement('div'); tmp.innerHTML = cardEl(S.hand[0][i], { idx: i }); const el = tmp.firstChild;
    row.replaceChild(el, old); el.classList.add('in'); handIds[i] = ids[i];
  }
  if (next !== handKey) { handKey = next; $('nextCard').innerHTML = cardEl(S.queue[0][0], { hidden: cfg.boss === 'fog', cost: false }); $('nextCard').querySelector('.nm').remove(); }
  // affordability, selection and mana: written only when they change
  const e = S.energy[0], no = S.hand[0].map(c => (e + 1e-9 < costOf(S, 0, c) ? 1 : 0)).join('');
  if (no !== handCache.no || sel !== handCache.sel) { handCache.no = no; handCache.sel = sel; [...row.children].forEach((el, i) => { el.classList.toggle('no', no[i] === '1'); el.classList.toggle('sel', i === sel); }); }
  const shown = Math.floor(e); if (shown !== handCache.e) { if (shown > handCache.e && handCache.e >= 0) { const g = $('manaN').parentNode; g.classList.remove('tick'); void g.offsetWidth; g.classList.add('tick'); } handCache.e = shown; $('manaN').textContent = String(shown); }
  const bar = $('manaBar'); if (!bar.children.length) { bar.innerHTML = '<div class="seg"><i></i></div>'.repeat(ENERGY_MAX); handCache.segs = [...bar.children].map(x => ({ i: x.firstChild, w: -1 })); }
  handCache.segs.forEach((g, i) => { const w = Math.round(Math.max(0, Math.min(1, e - i)) * 100); if (w !== g.w) { g.w = w; g.i.style.transform = `scaleX(${w / 100})`; } });
  const full = e >= ENERGY_MAX - 1e-6; if (full !== handCache.full) { handCache.full = full; bar.classList.toggle('full', full); }
}
// the card played flies from the hand to the spot on the field and fades
function flyCard(i, p) {
  const el = $('handRow').children[i]; if (!el || !p) return;
  const r = el.getBoundingClientRect(), to = V.project(p.x, 0.3, p.z), ghost = el.cloneNode(true);
  ghost.className = 'kc fly'; Object.assign(ghost.style, { position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', margin: 0, zIndex: 40, pointerEvents: 'none' });
  document.body.appendChild(ghost);
  const dx = to.x - (r.left + r.width / 2), dy = to.y - (r.top + r.height / 2);
  ghost.animate([{ transform: 'translate(0,0) scale(1) rotate(0)', opacity: 1 }, { transform: `translate(${dx * 0.6}px,${dy * 0.6}px) scale(.75) rotate(${dx > 0 ? 8 : -8}deg)`, opacity: 0.9, offset: 0.6 }, { transform: `translate(${dx}px,${dy}px) scale(.3)`, opacity: 0 }], { duration: 320, easing: 'cubic-bezier(.3,.7,.4,1)' }).onfinish = () => ghost.remove();
}
function deny(i) { const el = $('handRow').children[i]; if (!el) return; el.classList.remove('deny'); void el.offsetWidth; el.classList.add('deny'); }
const barPool = [];
function drawBars() {
  // pooled bars moved by transform (no layout work per frame); only what changes is written
  const list = V.bars(S), host = $('bars'), top = (win.top || 0) + 58;
  while (barPool.length < list.length) { const d = document.createElement('div'); d.className = 'hb'; d.innerHTML = '<i></i>'; d.style.left = '0'; d.style.top = '0'; host.appendChild(d); barPool.push({ d, i: d.firstChild, w: 0, f: -1, team: -1, tw: -1, on: true }); }
  for (let k = 0; k < barPool.length; k++) {
    const p = barPool[k], b = list[k];
    if (!b) { if (p.on) { p.d.style.display = 'none'; p.on = false; } continue; }
    if (!p.on) { p.d.style.display = ''; p.on = true; }
    if (p.w !== b.w) { p.w = b.w; p.d.style.width = b.w + 'px'; }
    const tw = b.n ? 1 : 0; if (p.tw !== tw) { p.tw = tw; p.d.className = 'hb' + (tw ? ' tw' : ''); }
    if (p.team !== b.team) { p.team = b.team; p.i.style.background = b.team === 0 ? 'linear-gradient(#8acbff, #3a86f2 55%, #2462c4)' : 'linear-gradient(#ff9a80, #f04838 55%, #c42e22)'; }
    const f = Math.round(b.f * 200) / 2; if (p.f !== f) { p.f = f; p.i.style.width = f + '%'; }
    p.d.style.transform = `translate(${(b.x - b.w / 2).toFixed(1)}px,${Math.max(top, b.y - 12).toFixed(1)}px)`;
  }
}
function hud() {
  if (S.march) {   // the march: towers broken · towers standing; the time left, red in the last 20 s
    $('fl0').textContent = S.flags[0]; $('fl1').textContent = S.towers.filter(t => t.hp > 0).length;
    const s = Math.max(0, Math.ceil(S.march.time - S.t));
    $('timer').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; $('timer').style.color = s <= 20 ? '#ff9a7a' : '';
    return;
  }
  $('fl0').textContent = S.flags[0]; $('fl1').textContent = S.flags[1];
  const left = S.overtime ? FIGHT_TIME + OVERTIME - S.t : FIGHT_TIME - S.t, s = Math.max(0, Math.ceil(left));
  $('timer').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; $('timer').style.color = S.overtime ? '#ff9a7a' : '';
  if (S.overtime && !otShown) { otShown = true; banner(t('battle.overtime'), true); setTimeout(() => { if (!ended) $('banner').hidden = true; }, 1800); }
}
function banner(text, small = false) { const b = $('banner'); b.hidden = false; b.classList.toggle('small', small); b.firstChild.textContent = text; b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); }
let fxSeen = 0;
function sounds() {
  if (S.fxBase + S.fx.length < fxSeen) fxSeen = 0;
  for (let i = Math.max(0, fxSeen - S.fxBase); i < S.fx.length; i++) { const f = S.fx[i]; if (f.kind === 'hit') sfx.hit(); if (f.kind === 'towerDown') sfx.tower(); if (f.kind === 'starfall' || f.kind === 'blessing' || f.kind === 'coldsnap') sfx.spell(); if (f.kind === 'blast' || f.kind === 'slam') sfx.boom(); if (f.kind === 'loot' || f.kind === 'rise') sfx.chime(); }
  fxSeen = S.fxBase + S.fx.length;
}
function fightOver() {
  ended = true; sel = -1; drag = null; V.setGhost(S, null);
  const won = S.winner === 0; banner(won ? t('battle.win') : S.march ? t('march.timeUp') : t('battle.lose')); won ? sfx.win() : sfx.lose();
  afterFight(run, meta, won); saveAll();          // the result counts at once: a reload or leaving cannot replay the fight
  setTimeout(() => { $('endBtn').hidden = false; }, 900);
}
on('endBtn', () => {
  sfx.tap();
  if (run.over) return showEnd();
  choice = -1; showReward();
});

// ---------- input on the arena ----------
function fieldPoint(e, lift = 0) { return V.pick(e.clientX, e.clientY - lift); }   // dragging: the ghost stands above the finger (lift), a tap puts the card where it is
function overField(e) { return e.clientY < $('hand').getBoundingClientRect().top - 4; }
function tryPlay(i, p) {
  if (!p || i < 0) return false;
  const c = S.hand[0][i]; if (!c) return false;
  if (S.energy[0] + 1e-9 < costOf(S, 0, c) || !zoneOk(S, 0, c, p.x, p.z)) { deny(i); return false; }
  if (!play(S, 0, i, p.x, p.z)) return false;
  flyCard(i, p);   // after a successful play; the hand row is redrawn next frame, so the slot's element is still there
  sfx.deploy(); return true;
}
document.addEventListener('pointerdown', (e) => {
  if (mode !== 'battle' || ended) return;
  const card = e.target.closest('#handRow .kc');
  if (card) { e.preventDefault(); const i = +card.dataset.i; sel = sel === i && !drag ? -1 : i; drag = { i, id: e.pointerId, moved: false }; try { $('hand').setPointerCapture(e.pointerId); } catch {} sfx.tap(); drawHand(); return; }
  if (sel >= 0 && overField(e) && e.target.id === 'gl') { const p = fieldPoint(e); if (tryPlay(sel, p)) sel = -1; V.setGhost(S, null); drawHand(); }
});
document.addEventListener('pointermove', (e) => {
  if (mode !== 'battle' || !drag || drag.id !== e.pointerId) return;
  if (!overField(e)) { V.setGhost(S, null); return; }
  drag.moved = true; const p = fieldPoint(e, 46), c = S.hand[0][drag.i]; if (!p || !c) return;
  const ok = zoneOk(S, 0, c, p.x, p.z) && S.energy[0] + 1e-9 >= costOf(S, 0, c);
  V.setGhost(S, c, p.x, p.z, ok);
});
const endDrag = (e) => {
  if (!drag || drag.id !== e.pointerId) return;
  const d = drag; drag = null; V.setGhost(S, null);
  if (mode !== 'battle' || ended) return;
  if (d.moved && overField(e)) { if (tryPlay(d.i, fieldPoint(e, 46))) sel = -1; drawHand(); }
};
document.addEventListener('pointerup', endDrag);
document.addEventListener('pointercancel', (e) => { if (drag && drag.id === e.pointerId) { drag = null; V.setGhost(S, null); } });

// ---------- the loop ----------
const perfQ = { n: 0, t: 0, step: 0 };
let alpha = 1, rendMs = 0;
const perfOn = query.has('perf'), perfEl = perfOn ? Object.assign(document.body.appendChild(document.createElement('div')), { id: 'perf' }) : null;
const perfStats = { frames: [], js: [] }; window.__perfStats = perfStats;
let perfLast = 0, perfShow = 0;
loop((dt) => {
  if (!V) return;
  const f0 = performance.now(); rendMs = 0;
  try { frame(dt); } finally {
    const js = performance.now() - f0 - rendMs, gap = perfLast ? f0 - perfLast : 16.7; perfLast = f0;
    if (perfStats.js.length > 600) { perfStats.js.splice(0, 300); perfStats.frames.splice(0, 300); }
    perfStats.js.push(js); perfStats.frames.push(gap);
    if (perfEl && f0 - perfShow > 500) { perfShow = f0; const n = Math.min(60, perfStats.frames.length), fr = perfStats.frames.slice(-n), jj = perfStats.js.slice(-n); const avg = fr.reduce((a, b) => a + b, 0) / n; perfEl.textContent = `${(1000 / avg).toFixed(0)} fps · max ${Math.max(...fr).toFixed(0)} ms · js ${(jj.reduce((a, b) => a + b, 0) / n).toFixed(1)} ms · ${V.renderer.info.render.calls} draws`; }
  }
});
function frame(dt) {
  if (mode === 'battle' && !ended) {
    acc += dt * SPEED; while (acc >= STEP) { if (brain) think(S, brain, STEP); step(S); acc -= STEP; if (S.over) break; }
    alpha = Math.min(1, acc / STEP);
    if (S.over && !ended) fightOver();
  }
  if (mode === 'battle' || mode === 'pause') { V.sync(S, mode === 'battle' ? dt * SPEED : 0, alpha); const r0 = performance.now(); V.render(); rendMs = performance.now() - r0; drawBars(); drawHand(); hud(); if (mode === 'battle') sounds(); }
  else if (mode === 'home' || mode === 'map') {
    if (!demo || demo.S.over) demo = newDemo();
    acc += dt; while (acc >= STEP) { think(demo.S, demo.a, STEP); think(demo.S, demo.b, STEP); step(demo.S); acc -= STEP; }
    V.sync(demo.S, dt, Math.min(1, acc / STEP)); const r0 = performance.now(); V.render(); rendMs = performance.now() - r0;
  }
  // a slow device: lower the resolution once or twice
  if (mode === 'battle') { perfQ.n++; perfQ.t += dt; if (perfQ.n >= 120) { const avg = perfQ.t / perfQ.n; if (avg > 0.028 && perfQ.step < 2) { perfQ.step++; V.setQuality([2, 1.5, 1][perfQ.step] * Math.min(1, (devicePixelRatio || 1) / 2)); } perfQ.n = perfQ.t = 0; } }
}

// ---------- screens ----------
function showHome() {
  mode = 'home'; show('home'); demo = null;
  $('btnCont').hidden = !(run && !run.over);
  $('homeMeta').textContent = `${t('menu.base', meta.base)} · ${t('menu.best', meta.best)}`;
  $('stakes').innerHTML = meta.maxStake > 0 ? Array.from({ length: meta.maxStake + 1 }, (_, s) => `<span class="chip2${meta.stake === s ? ' on' : ''}" data-s="${s}">${t('menu.stake', s)}</span>`).join('') : '';
  updateHome();
}
$('stakes').addEventListener('click', (e) => { const s = e.target.closest('[data-s]'); if (!s) return; meta.stake = +s.dataset.s; saveAll(); showHome(); });
on('btnNew', () => { sfx.tap(); run = newRun(meta); saveAll(); showMap(); });
on('btnMarch', () => { sfx.tap(); run = newRun(meta, undefined, 'march'); saveAll(); showMap(); });
on('btnCont', () => { sfx.tap(); if (run.over) return showEnd(); if (run.reward) { choice = -1; return showReward(); } showMap(); });

function stageDots() {
  const STAGES = stagesOf(run);
  return Array.from({ length: STAGES.length }, (_, i) => `<div class="sdot ${i < run.stage ? 'done' : i === run.stage ? 'cur' : ''}">${i < run.stage ? '✓' : i + 1}</div>` + (i < STAGES.length - 1 ? `<div class="sline ${i < run.stage ? 'done' : ''}"></div>` : '')).join('');
}
// the face of a foe on the map: a unit that says what the fight is about (else the dearest unit of its deck)
const FACE = { border: 'archer', hills: 'knight', builder: 'catapult', archers: 'archer', flyers: 'cloudmage', draft: 'cloudmage', river: 'gang', wizards: 'battlemage', fog: 'brute', guard: 'shield', siege: 'catapult', baron: 'brute' };
const foeFace = (f) => (LEVELS[f.name] ? LEVELS[f.name].face : portraits[FACE[f.name]] ? FACE[f.name] : f.deck.filter(id => portraits[id] && CARDS[id].kind === 'unit').sort((a, b) => CARDS[b].cost - CARDS[a].cost)[0]);
const TAGC = { warmup: '#6aa84f', strong: '#e89a3a', boss: '#7d5ad8' };
function showMap() {
  mode = 'map'; show('map');
  const STAGES = stagesOf(run), st = STAGES[run.stage], march = run.mode === 'march', fname = (f) => t((march ? 'lvl.' : 'foe.') + f.name);
  // the march: what defends the map, by kind ("Bow tower ×2 · Cannon")
  const defence = (f) => { const n = {}; for (const tw of LEVELS[f.name].towers) n[tw.k] = (n[tw.k] || 0) + 1; return Object.entries(n).map(([k, c]) => t('tw.' + k) + (c > 1 ? ' ×' + c : '')).join(' · '); };
  const fights = st.fights.map((f, i) => {
    const done = i < run.node, cur = i === run.node, skipped = run.skipped.some(([s, n]) => s === run.stage && n === i);
    const kind = KINDS[i];
    let extra = '';
    if (cur) extra = `<div class="fbtns"><button class="gbtn" id="btnFight">${t('map.fight')}</button>${canSkip(run) ? `<button class="gbtn alt" id="btnSkip">${t('map.skip')}</button>` : ''}</div>${canSkip(run) ? `<div class="hint">${t('map.skipHint')}</div>` : ''}`;
    if (f.boss && !march) extra += `<p style="margin-top:6px;color:#c8b0ff">${t('map.noSkip')}</p>`;
    return `<div class="panel fight ${done ? 'done' : ''} ${cur ? 'cur' : ''}"><div class="pic">${foeFace(f) ? `<img src="${portraits[foeFace(f)]}" style="width:100%;height:100%;object-fit:cover;object-position:50% 12%">` : ''}</div><div style="flex:1;min-width:0">
      <span class="tag2" style="background:${TAGC[kind]}">${t('kind.' + kind)}</span> ${done ? `<span class="tag2" style="background:#49b04a">${t(skipped ? 'map.skipped' : 'map.done')}</span>` : ''}
      <h3>${fname(f)}</h3>${march ? `<p>${defence(f)}</p>` : ''}${f.boss ? `<p>${t((march ? 'mrule.' : 'rule.') + f.boss)}</p>` : ''}${extra}</div></div>`;
  }).join('');
  const deck = run.deck.map((c, i) => cardEl(c).replace('class="kc', `data-d="${i}" class="kc`)).join('');
  const relics = Array.from({ length: MAX_RELICS }, (_, i) => run.relics[i] ? `<span class="rl" title="${t('relicd.' + run.relics[i])}">✦</span>` : '<span class="rl e"></span>').join('');
  $('map').innerHTML = `<div class="bar" style="width:100%"><span><button class="ib solid" id="btnMapHome" data-t-aria="kit.home" aria-label="${t('kit.home')}"><svg><use href="#i-home"/></svg></button></span><span></span></div>
    <h1 class="title" style="margin-top:0;font-size:30px">${t('map.stage', run.stage + 1, STAGES.length)}</h1>
    <div class="stages">${stageDots()}</div><div class="sub" style="align-self:flex-end;margin-right:4%">${t('map.final')}: ${fname(STAGES[STAGES.length - 1].fights[2])}</div>
    ${fights}
    <div class="panel deckBox"><div class="top"><span>${t('map.deck')}</span><span style="display:flex;gap:4px;align-items:center"><span class="sub">${t('map.relics', run.relics.length)}</span>${relics}</span></div><div class="deckStrip">${deck}</div></div>`;
  on('btnMapHome', () => { sfx.tap(); showHome(); });
  $('map').querySelectorAll('[data-d]').forEach(el => el.addEventListener('click', () => { sfx.tap(); cardSheet(run.deck[+el.dataset.d]); }));
  if ($('btnFight')) on('btnFight', () => { sfx.tap(); startFight(); });
  if ($('btnSkip')) on('btnSkip', () => { sfx.tap(); skip(run); saveAll(); showMap(); });
}

// what a card is: its words, level, the two evolutions (the taken one marked) and its seal
function cardInfo(c, { evos = true } = {}) {
  const lvl = c.lvl || 1;
  const evo = (e) => `<div class="evoRow${lvl >= 3 && (c.evo || 'a') === e ? ' on' : ''}"><span class="evo">${e === 'b' ? 'II' : 'I'}</span><div><b>${t(`evo.${c.id}.${e}`)}</b><div>${t(`evod.${c.id}.${e}`)}</div></div></div>`;
  return `<div class="sub" style="text-align:left">${t('cardd.' + c.id)}</div>
    ${evos ? `<div class="sub2">${t(lvl >= 3 ? 'sheet.evo' : 'sheet.evoLater')}</div>${evo('a')}${evo('b')}` : ''}
    ${c.seal ? `<div class="sub2">${t('sheet.seal')}</div><div class="evoRow on">${sealEl(c.seal, true)}<div><b>${t('seal.' + c.seal)}</b><div>${t('seald.' + c.seal)}</div></div></div>` : ''}`;
}
function cardSheet(c) {
  const el = $('sheet'); el.hidden = false;
  el.innerHTML = `<div class="panel sheetBox"><div style="display:flex;gap:12px;align-items:center"><div style="width:74px;flex:none">${cardEl(c)}</div><div><h3 style="margin:0">${t('card.' + c.id)}</h3><div class="sub" style="text-align:left">${t('lvl', c.lvl || 1)}</div></div></div>${cardInfo(c)}<button class="gbtn alt" id="btnSheet" style="margin-top:12px;align-self:center">${t('sheet.close')}</button></div>`;
  const close = () => { el.hidden = true; el.innerHTML = ''; };
  el.onclick = (e) => { if (e.target === el || e.target.closest('#btnSheet')) { sfx.tap(); close(); } };
}

let choice = -1;
function optEl(o, i) {
  let vis = '', title = '', desc = '', kind = t('reward.' + o.type);
  if (o.type === 'card') { vis = cardEl({ id: o.id, lvl: 2 }); title = t('card.' + o.id); desc = `${t('cardd.' + o.id)}. ${t('reward.newIn')}`; }
  if (o.type === 'upgrade') { vis = '<div class="relicBig up">▲︎</div>'; title = t('reward.upTitle'); desc = t('reward.upDesc'); }
  if (o.type === 'seal') { vis = `<div class="relicBig" style="background:${SEAL[o.id][1]};color:#fff">${SEAL[o.id][0]}</div>`; title = t('seal.' + o.id); desc = t('seald.' + o.id); }
  if (o.type === 'relic') { vis = '<div class="relicBig rel">✦</div>'; title = t('relic.' + o.id); desc = t('relicd.' + o.id); }
  const col = { card: '#3a80f0', upgrade: '#e89a3a', seal: '#2f9e8a', relic: '#7d5ad8' }[o.type];
  return `<div class="panel opt ${choice === i ? 'sel' : ''}" data-o="${i}"><span class="tag2" style="background:${col}">${kind}</span>${vis}<h4>${title}</h4><p>${desc}</p></div>`;
}
function showReward() {
  mode = 'reward'; show('reward');
  const draw = () => {
    $('reward').innerHTML = `<h1 class="title" style="margin-top:3vh">${t('battle.win')}</h1><div class="sub">${t((run.mode === 'march' ? 'lvl.' : 'foe.') + current(run).name)}</div>
      <h2 style="margin:16px 0 0">${t('reward.title')}</h2><div class="opts">${run.reward.map(optEl).join('')}</div>
      <button class="gbtn gold" id="btnTake" style="margin-top:18px" ${choice < 0 ? 'disabled' : ''}>${t('reward.take')}</button>
      <div class="panel deckBox" style="margin-top:18px"><div class="top"><span>${t('map.deck')}</span></div><div class="deckStrip">${run.deck.map((c, i) => cardEl(c).replace('class="kc', `data-d="${i}" class="kc`)).join('')}</div></div>`;
    $('reward').querySelectorAll('[data-o]').forEach(el => el.addEventListener('click', () => { choice = +el.dataset.o; sfx.tap(); draw(); }));
    $('reward').querySelectorAll('[data-d]').forEach(el => el.addEventListener('click', () => { sfx.tap(); cardSheet(run.deck[+el.dataset.d]); }));
    on('btnTake', () => {
      const o = run.reward[choice]; if (!o) return; sfx.tap();
      if (o.type === 'relic') { take(run, o); saveAll(); return afterTake(); }
      showDeck(o);
    });
  };
  draw();
}
function afterTake() { choice = -1; if (run.over && run.won) { finishWon(run, meta); saveAll(); return showEnd(); } showMap(); }
// The deck picker of a reward: the card a new one replaces, the card to upgrade, the card a seal goes on. Only cards
// the reward fits can be picked; «back» returns to the three options (nothing is taken until the last button).
function showDeck(o) {
  mode = 'deck'; show('deck'); let pick = -1;
  const fits = (c) => (o.type === 'card' ? true : o.type === 'upgrade' ? canUpgrade(c) : sealFits(o.id, c));
  const head = o.type === 'card' ? `<div style="width:70px">${cardEl({ id: o.id, lvl: 2 })}</div><div><b>${t('card.' + o.id)}</b><div class="sub" style="text-align:left">${t('cardd.' + o.id)}</div></div>`
    : o.type === 'seal' ? `${sealEl(o.id, true)}<div><b>${t('seal.' + o.id)}</b><div class="sub" style="text-align:left">${t('seald.' + o.id)}</div></div>`
    : `<div class="relicBig up" style="width:44px;height:44px;font-size:20px">▲︎</div><div><b>${t('reward.upTitle')}</b><div class="sub" style="text-align:left">${t('pick.upHint')}</div></div>`;
  const draw = () => {
    const c = run.deck[pick];
    const go = pick < 0 ? t('reward.take') : o.type === 'card' ? t('deck.replace', t('card.' + c.id)) : o.type === 'upgrade' ? `${t('card.' + c.id)}: ${t('reward.lvl', c.lvl, c.lvl + 1)}` : `${t('seal.' + o.id)} → ${t('card.' + c.id)}`;
    const note = pick < 0 ? '' : o.type === 'card' ? [t('deck.keepLvl', newLevel(c)), c.seal ? t('deck.loseSeal') : '', c.lvl >= 3 ? t('deck.loseEvo') : ''].filter(Boolean).join(' ') : o.type === 'seal' && c.seal ? t('deck.swapSeal', t('seal.' + c.seal)) : '';
    $('deck').innerHTML = `<h1 class="title" style="margin-top:2vh;font-size:28px">${t(o.type === 'card' ? 'deck.title' : o.type === 'upgrade' ? 'pick.upgrade' : 'pick.seal')}</h1>${o.type === 'card' ? `<div class="sub">${t('deck.always8')}</div>` : ''}
      <div class="panel" style="display:flex;gap:12px;align-items:center;padding:10px 14px;margin-top:12px;width:min(350px,92vw)">${head}</div>
      <div class="deckGrid">${run.deck.map((d, i) => cardEl(d).replace('class="kc', `class="kc${pick === i ? (o.type === 'card' ? ' out' : ' in2') : ''}${fits(d) ? '' : ' off'}" data-r="${i}`)).join('')}</div>
      ${note ? `<div class="hint" style="width:min(350px,92vw);box-sizing:border-box">${note}</div>` : ''}
      <div class="stack" style="margin-top:14px"><button class="gbtn gold" id="btnReplace" ${pick < 0 ? 'disabled' : ''}>${go}</button>${o.type === 'card' ? `<button class="gbtn alt" id="btnDecline">${t('deck.decline')}</button>` : ''}<button class="gbtn alt" id="btnBack">${t('pick.back')}</button></div>`;
    $('deck').querySelectorAll('[data-r]').forEach(el => el.addEventListener('click', () => { const i = +el.dataset.r; if (!fits(run.deck[i])) return; pick = i; sfx.tap(); draw(); }));
    on('btnReplace', () => { if (pick < 0) return; sfx.tap(); if (o.type === 'upgrade' && run.deck[pick].lvl === 2) return showEvo(o, pick); if (take(run, o, pick) === false) return; saveAll(); afterTake(); });
    if ($('btnDecline')) on('btnDecline', () => { sfx.tap(); take(run, null); saveAll(); afterTake(); });
    on('btnBack', () => { sfx.tap(); showReward(); });
  };
  draw();
}
// level 3: the card becomes one of its two evolutions
function showEvo(o, index) {
  mode = 'deck'; show('deck'); let pick = '';
  const c = run.deck[index];
  const draw = () => {
    const opt = (e) => `<div class="panel opt evoOpt ${pick === e ? 'sel' : ''}" data-e="${e}"><span class="evo big">${e === 'b' ? 'II' : 'I'}</span><h4>${t(`evo.${c.id}.${e}`)}</h4><p>${t(`evod.${c.id}.${e}`)}</p></div>`;
    $('deck').innerHTML = `<h1 class="title" style="margin-top:2vh;font-size:28px">${t('evo.title')}</h1><div class="sub">${t('evo.hint')}</div>
      <div class="panel" style="display:flex;gap:12px;align-items:center;padding:10px 14px;margin-top:12px;width:min(350px,92vw)"><div style="width:70px">${cardEl({ ...c, lvl: 3, evo: pick || 'a' })}</div><div><b>${t('card.' + c.id)}</b><div class="sub" style="text-align:left">${t('cardd.' + c.id)}</div></div></div>
      <div class="opts">${opt('a')}${opt('b')}</div>
      <div class="stack" style="margin-top:16px"><button class="gbtn gold" id="btnEvo" ${pick ? '' : 'disabled'}>${pick ? t(`evo.${c.id}.${pick}`) : t('reward.take')}</button><button class="gbtn alt" id="btnBack">${t('pick.back')}</button></div>`;
    $('deck').querySelectorAll('[data-e]').forEach(el => el.addEventListener('click', () => { pick = el.dataset.e; sfx.tap(); draw(); }));
    on('btnEvo', () => { if (!pick) return; sfx.win(); take(run, o, index, pick); saveAll(); afterTake(); });
    on('btnBack', () => { sfx.tap(); showDeck(o); });
  };
  draw();
}
function showEnd() {
  mode = 'end'; show('end');
  const won = run.won, f = !won ? current(run) : null;
  const base = meta.base, bar = Array.from({ length: BASE_MAX }, (_, i) => `<i class="${i < base - 1 ? 'on' : i === base - 1 ? 'new' : ''}"></i>`).join('');
  $('end').innerHTML = `<h1 class="title" style="margin-top:4vh">${won ? t('end.won') : t('end.lost')}</h1>
    ${f ? `<div class="sub">${t('end.where', run.stage + 1, t((run.mode === 'march' ? 'lvl.' : 'foe.') + f.name))}</div>` : ''}
    <div class="stat"><div>${run.fights}<small>${t('end.fights')}</small></div><div>${run.relics.length}<small>${t('end.relics')}</small></div></div>
    <div class="sub" style="margin-top:12px">${t('end.reset')}</div>
    <div class="panel" style="padding:12px;width:min(350px,92vw);margin-top:12px"><div style="display:flex;justify-content:space-between"><b>${t('end.base')}</b><span class="sub">${base}/${BASE_MAX}</span></div><div class="baseBar">${bar}</div><div class="sub" style="text-align:left;margin-top:6px">${t('end.baseHint')}</div></div>
    ${won && meta.maxStake > (run.stake || 0) ? `<div class="hint" style="margin-top:10px">${t('end.stake', meta.maxStake)}</div>` : ''}
    <div class="stack" style="margin-top:18px"><button class="gbtn gold" id="btnAgain2">${t('end.again')}</button><button class="gbtn alt" id="btnEndHome">${t('kit.home')}</button></div>`;
  on('btnAgain2', () => { sfx.tap(); run = newRun(meta, undefined, run && run.mode); saveAll(); showMap(); });   // the same mode again
  on('btnEndHome', () => { sfx.tap(); run = null; saveAll(); showHome(); });
}
function pause() { if (mode !== 'battle' || ended) return; mode = 'pause'; show('pause'); V.setGhost(S, null); drag = null; }
on('btnPause2', pause);
on('btnResume', () => { mode = 'battle'; show('battle'); });
on('btnHome', () => { mode = 'map'; showMap(); });   // the fight is left; it starts over next time

const langs = langSheet({ beforeReload: saveAll });
const sets = settingsSheet(settings, { save: () => save(SET_KEY, settings), preview: sfx.tap });
on('btnLang', () => langs.open());
on('btnSet', () => sets.open());
on('btnPauseSet', () => sets.open());
$('btnHub').hidden = !IN_HUB;
$('btnHub').addEventListener('click', (e) => { e.preventDefault(); toHub(); });
initNav({ inside: () => mode !== 'home' && mode !== 'load', back: () => { if (mode === 'battle') pause(); else if (mode === 'map' || mode === 'end') showHome(); } });
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
initUpdate({ button: $('btnUpdate'), idle: () => mode === 'home' && !anySheetOpen() });
versionLabel($('home'), VERSION);
document.title = t('app.name');

// ---------- start ----------
(async () => {
  try {
    V = await createView($('world'), { onProgress: (k) => { $('loadBar').style.width = (k * 100).toFixed(0) + '%'; } });
    layout();
    // card pictures: hand-painted illustrations, one per card (README, «Card pictures»)
    for (const id of POOL) portraits[id] = `assets/cards/${id}.webp`;
    $('loading').hidden = true;
    if (query.has('fight')) { run = newRun(meta, 7); startFight(); } else showHome();
  } catch (e) { console.error(e); $('loading').firstChild.textContent = String(e); }
})();
window.__k = { cards: CARDS, cost: (c) => costOf(S, 0, c), reward: (list) => { run.reward = list; choice = -1; showReward(); }, get mode() { return mode; }, get S() { return S; }, get run() { return run; }, meta, get V() { return V; }, play: (i, x, z) => tryPlay(i, { x, z }), playFoe: (i, x, z) => play(S, 1, i, x, z), startFight, end: (w) => { S.over = true; S.winner = w ? 0 : 1; if (w) S.flags[0] = Math.max(S.flags[0], 1); } };   // for the browser checks
