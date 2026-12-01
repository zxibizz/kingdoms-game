// The page: screens, input and drawing. A placeholder game to start from — a ball bounces around, a tap on it scores
// a point — that already has everything of the shell wired up: the screen and canvas (kit/shell.js), sound
// (kit/audio.js), saving (kit/store.js), updates (kit/update.js), the language and settings sheets (kit/ui.js), ?perf.
import './lang.js';   // first: it puts the words into the page
import { VERSION } from './version.js';
import { t } from './kit/i18n.js';
import { initShell, makeCanvas, loop, Quality, view, clamp } from './kit/shell.js';
import { initAudio, note, burst } from './kit/audio.js';
import { load, save, loadSettings } from './kit/store.js';
import { initUpdate, home as updateHome } from './kit/update.js';
import { addIcons } from './kit/icons.js';
import { $, on, langSheet, settingsSheet, anySheetOpen, versionLabel } from './kit/ui.js';
import { perfStrip } from './kit/perf.js';

addIcons();
const SET_KEY = 'kingdoms.settings', SAVE_KEY = 'kingdoms.save';
const settings = loadSettings(SET_KEY, { vol: 0.6, music: 0.4, haptic: true });
const progress = load(SAVE_KEY, 1, { best: 0 });
const saveSettings = () => save(SET_KEY, settings);
initAudio(settings);
const sfx = {
  hit() { note(523, { type: 'triangle', vol: 0.22, dur: 0.18, lp: 2400 }); note(1046, { vol: 0.06, dur: 0.25, delay: 0.02 }); },
  miss() { burst({ f0: 600, f1: 200, vol: 0.18, dur: 0.12 }); },
};

// ---------- the game ----------
let mode = 'home', score = 0;
const ball = { x: 0.5, y: 0.5, vx: 0.31, vy: 0.23, r: 0.07 };

// ---------- screen ----------
let c = null;
const quality = new Quality();
function resize() { c = makeCanvas(document.body, c, { quality: quality.value }); }
initShell({ resize });

const perf = perfStrip();
function draw() {
  const { ctx, W, H, dpr } = c;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#1b2233'; ctx.fillRect(0, 0, W, H);
  const s = Math.min(W, H), x = ball.x * W, y = ball.y * H;
  ctx.fillStyle = '#ffd23f';
  ctx.beginPath(); ctx.arc(x, y, ball.r * s, 0, Math.PI * 2); ctx.fill();
  if (perf) perf.draw(ctx, W, H, dpr, 'v' + VERSION);
}
function update(dt) {
  if (mode !== 'play') return;
  const ar = view.w / view.h, rx = ball.r / (ar > 1 ? ar : 1), ry = ball.r * (ar > 1 ? 1 : ar);
  ball.x += ball.vx * dt; ball.y += ball.vy * dt;
  if (ball.x < rx || ball.x > 1 - rx) { ball.vx = -ball.vx; ball.x = clamp(ball.x, rx, 1 - rx); }
  if (ball.y < ry || ball.y > 1 - ry) { ball.vy = -ball.vy; ball.y = clamp(ball.y, ry, 1 - ry); }
}
loop((dt, t) => {
  const t0 = performance.now();
  update(dt);
  draw();
  const work = performance.now() - t0;
  if (perf) perf.frame(t, work);
  if (mode === 'play' && quality.watch(t - (loop.prev ?? t), work)) resize();
  loop.prev = t;
});

document.addEventListener('pointerdown', (e) => {
  if (mode !== 'play' || e.target !== c.cv) return;
  const s = Math.min(view.w, view.h), dx = e.clientX - ball.x * view.w, dy = e.clientY - ball.y * view.h;
  if (Math.hypot(dx, dy) < ball.r * s * 1.4) {
    score++; $('score').textContent = String(score); sfx.hit();
    ball.vx *= 1.05; ball.vy *= 1.05;
  } else sfx.miss();
});

// ---------- screens ----------
function showHome() {
  mode = 'home';
  $('hud').hidden = true; $('pause').hidden = true; $('home').hidden = false;
  $('bestN').textContent = String(progress.best);
  updateHome();
}
function startGame() {
  mode = 'play'; score = 0; $('score').textContent = '0';
  Object.assign(ball, { x: 0.5, y: 0.5, vx: 0.31, vy: 0.23 });
  $('home').hidden = true; $('pause').hidden = true; $('hud').hidden = false;
}
function pause() {
  if (mode !== 'play') return;
  mode = 'pause'; $('pause').hidden = false;
}
function endGame() {
  if (score > progress.best) { progress.best = score; save(SAVE_KEY, progress); }
  showHome();
}
on('btnPlay', startGame);
on('btnPause', pause);
on('btnResume', () => { mode = 'play'; $('pause').hidden = true; });
on('btnHome', endGame);
on('btnAgain', () => { endGame(); startGame(); });
const langs = langSheet({ beforeReload: () => save(SAVE_KEY, progress) });
const sets = settingsSheet(settings, { save: saveSettings });
on('btnLang', () => langs.open());
on('btnSet', () => sets.open());
on('btnPauseSet', () => sets.open());
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
initUpdate({ button: $('btnUpdate'), idle: () => mode === 'home' && !anySheetOpen() });
versionLabel($('home'), VERSION);
document.title = t('app.name');
showHome();
