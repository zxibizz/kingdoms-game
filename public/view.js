// The 3D arena: three.js scene from KayKit models, drawn from the battle state (core.js). The view never changes the
// state; it reads it every frame and keeps one model per unit, building and tower.
import * as THREE from 'three';
import { GLTFLoader } from './vendor/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from './vendor/jsm/utils/SkeletonUtils.js';
import { CARDS, BRIDGES, TOWERS, RIVER, zoneOk } from './core.js';

const PAL = { grass: '#6cc844', path: '#e2cf9a', pathEdge: '#a8925f', water: '#3f9ae0', waterDeep: '#2a6ab8', blue: '#3a80f0', red: '#f04838', outline: '#2a1a10' };
const US = 0.75;                                           // unit size (the owner found them too big)
const BS = 0.83;                                           // building size
const CHAR = { knight: 'knight', shield: 'knight', brute: 'barbarian', axe: 'barbarian', cloudmage: 'mage', battlemage: 'mage', archer: 'rogue_hooded', gang: 'rogue' };
const SCALE = { knight: 0.5, shield: 0.55, brute: 0.6, axe: 0.55, cloudmage: 0.45, battlemage: 0.5, archer: 0.5, gang: 0.4 };
const SHOW = {
  knight: ['1H_Sword', 'Badge_Shield'], shield: ['1H_Sword', 'Rectangle_Shield'], brute: ['1H_Axe', 'Barbarian_Round_Shield'], axe: ['1H_Axe'],
  cloudmage: ['1H_Wand'], battlemage: ['2H_Staff'], archer: ['1H_Crossbow'], gang: ['Knife'],
};
const ATTACK = { knight: '1H_Melee_Attack_Slice_Diagonal', shield: '1H_Melee_Attack_Chop', brute: '1H_Melee_Attack_Chop', axe: 'Throw', cloudmage: 'Spellcast_Shoot', battlemage: 'Spellcast_Shoot', archer: '1H_Ranged_Shoot', gang: '1H_Melee_Attack_Chop' };
const BUILD = { catapult: 'building_tower_catapult', watchtower: 'building_tower_B' };

export async function createView(host, { onProgress } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.id = 'gl';
  host.prepend(renderer.domElement);
  const scene = new THREE.Scene(); scene.background = new THREE.Color('#4f9a3a');
  const camera = new THREE.PerspectiveCamera(28, 1, 1, 200);
  const hemi = new THREE.HemisphereLight('#cfe9ff', '#5a7a32', 1.55); scene.add(hemi);
  const sun = new THREE.DirectionalLight('#fff1d6', 2.6); sun.position.set(-9, 16, 7); sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024); Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 13, bottom: -13, near: 1, far: 50 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.02; scene.add(sun);

  // ---------- materials ----------
  const ramp = (() => { const t = new THREE.DataTexture(new Uint8Array([120, 200, 255]), 3, 1, THREE.RedFormat); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; })();
  const toonCache = new Map();
  const toon = (m, recolor) => {
    const key = m.uuid + (recolor || '');
    if (toonCache.has(key)) return toonCache.get(key);
    const map = m.map ? (recolor ? swapHue(m.map, recolor) : m.map) : null; if (map) map.colorSpace = THREE.SRGBColorSpace;
    const n = new THREE.MeshToonMaterial({ map, color: m.color ? m.color.clone() : new THREE.Color('#fff'), gradientMap: ramp, transparent: m.transparent, opacity: m.opacity });
    toonCache.set(key, n); return n;
  };
  const outlineCache = new Map();
  const outlineMat = (th) => { if (outlineCache.has(th)) return outlineCache.get(th); const m = new THREE.MeshBasicMaterial({ color: PAL.outline, side: THREE.BackSide }); m.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n transformed += normalize(normal) * ${th.toFixed(4)};`); }; outlineCache.set(th, m); return m; };
  function addOutline(root, th) {
    const list = []; root.traverse(o => { if (o.isMesh && !o.userData.outline) list.push(o); });
    for (const m of list) {
      const mat = outlineMat(th); let o;
      if (m.isSkinnedMesh) { o = new THREE.SkinnedMesh(m.geometry, mat); o.bind(m.skeleton, m.bindMatrix); } else o = new THREE.Mesh(m.geometry, mat);
      o.userData.outline = m; o.position.copy(m.position); o.quaternion.copy(m.quaternion); o.scale.copy(m.scale); o.castShadow = false; m.parent.add(o);
    }
  }
  function prep(root, { outline = 0.02, recolor = null, shadow = true } = {}) {
    root.traverse(o => { if (!o.isMesh) return; o.material = Array.isArray(o.material) ? o.material.map(m => toon(m, recolor)) : toon(o.material, recolor); o.castShadow = shadow; o.receiveShadow = true; });
    if (outline) addOutline(root, outline);
    return root;
  }
  const hueCache = new Map();
  function swapHue(tex, team) {
    const key = team + tex.uuid; if (hueCache.has(key)) return hueCache.get(key);
    const img = tex.image, cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
    const cx = cv.getContext('2d'); cx.drawImage(img, 0, 0); const d = cx.getImageData(0, 0, cv.width, cv.height), p = d.data;
    for (let i = 0; i < p.length; i += 4) {
      const r = p[i], g = p[i + 1], b = p[i + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b), sat = mx ? (mx - mn) / mx : 0, v = mx / 255;
      if (team === 'blue' && mx > 60 && r === mx && sat > 0.45 && g < r * 0.62) { p[i] = 40 * v; p[i + 1] = 110 * v; p[i + 2] = 255 * v; }
      if (team === 'red' && mx > 45 && b === mx && sat > 0.22 && r < b * 0.8) { p[i] = 255 * v; p[i + 1] = 60 * v; p[i + 2] = 45 * v; }
    }
    cx.putImageData(d, 0, 0); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.flipY = tex.flipY; hueCache.set(key, t); return t;
  }

  // ---------- loading ----------
  const loader = new GLTFLoader(); const gl = {};
  const files = ['chars/anims.glb', ...new Set(Object.values(CHAR))].map(f => f.includes('/') ? f : `chars/${f}.glb`);
  const kit = ['building_tower_A_blue', 'building_tower_A_red', 'building_castle_blue', 'building_castle_red', 'building_tower_catapult_blue', 'building_tower_catapult_red', 'building_tower_B_blue', 'building_tower_B_red', 'building_bridge_B', 'trees_A_medium', 'trees_B_medium', 'tree_single_A', 'tree_single_B', 'rock_single_A', 'cloud_small', 'waterlily_B', 'barrel', 'crate_A_big', 'crate_B_small', 'crate_long_A', 'sack', 'weaponrack'].map(n => `kit/${n}.gltf`);
  const all = [...files, ...kit]; let done = 0;
  await Promise.all(all.map(f => new Promise((res, rej) => loader.load(`assets/${f}`, g => { gl[f] = g; done++; onProgress && onProgress(done / all.length); res(); }, undefined, rej))));
  const clips = gl['chars/anims.glb'].animations;
  const clip = (n) => clips.find(c => c.name === n);
  const kitObj = (n, opts) => prep(gl[`kit/${n}.gltf`].scene.clone(true), opts);

  // ---------- the arena ----------
  const arena = new THREE.Group(); scene.add(arena);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(9.2, 16.8), new THREE.MeshToonMaterial({ map: groundTexture(), gradientMap: ramp }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; arena.add(ground);
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(70, 70), new THREE.MeshToonMaterial({ color: '#4f9a3a', gradientMap: ramp })); outer.rotation.x = -Math.PI / 2; outer.position.y = -0.02; outer.receiveShadow = true; arena.add(outer);
  const border = new THREE.Group(); const bm = new THREE.MeshToonMaterial({ color: '#4f9a34', gradientMap: ramp });
  for (const [w, d, x, z] of [[9.8, 0.3, 0, -8.55], [9.8, 0.3, 0, 8.55], [0.3, 17.4, -4.75, 0], [0.3, 17.4, 4.75, 0]]) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.32, d), bm); m.position.set(x, 0.16, z); m.castShadow = m.receiveShadow = true; border.add(m); }
  addOutline(border, 0.02); arena.add(border);
  buildRiver();
  const bridges = [];
  for (const x of BRIDGES) {
    const br = kitObj('building_bridge_B', { outline: 0.02 }); br.rotation.y = Math.PI / 6;
    const b = new THREE.Group(); b.add(br); b.position.set(x, 0, 0); b.scale.set(1.3 * 2, 1.3, 1.3); arena.add(b); b.updateMatrixWorld(true);
    const bb = new THREE.Box3().setFromObject(b); b.position.y += 0.32 - bb.max.y; b.updateMatrixWorld(true); bridges.push(b);
  }
  // deck height under the bridges, sampled once
  const ray = new THREE.Raycaster(), deck = new Map();
  const deckY = (x, z) => {
    if (Math.abs(z) > 1.6 || !BRIDGES.some(b => Math.abs(x - b) < 1)) return 0;
    const k = `${Math.round(x * 10)},${Math.round(z * 10)}`; if (deck.has(k)) return deck.get(k);
    ray.set(new THREE.Vector3(x, 6, z), new THREE.Vector3(0, -1, 0));
    const h = ray.intersectObjects(bridges, true).filter(i => !i.object.userData.outline); const y = h.length ? Math.max(0, h[0].point.y) : 0; deck.set(k, y); return y;
  };
  // props framing the field
  const P = [
    ['trees_A_medium', -4.0, -1.9, 0.9, 0.3], ['trees_B_medium', 4.0, 2.4, 0.9, 1.2], ['tree_single_B', -4.1, 3.6, 1, 0], ['tree_single_A', 4.1, -3.6, 1, 0],
    ['tree_single_B', 4.15, -6.7, 0.9, 0], ['tree_single_A', -4.15, 6.6, 0.9, 0], ['rock_single_A', -0.9, 2.2, 1.6, 0.4], ['rock_single_A', 1.1, -2.6, 1.4, 1.1], ['rock_single_A', 3.9, 0.9, 1.4, 2],
    ['barrel', -3.25, 6.5, 1.5, 0], ['barrel', -3.0, 6.8, 1.5, 0.5], ['crate_A_big', 3.15, 6.45, 1.4, 0.3], ['weaponrack', 3.4, 6.85, 1.5, 0], ['crate_long_A', -3.9, 7.3, 1.4, 0.2], ['sack', 3.9, 7.4, 1.5, -0.4],
    ['crate_B_small', -3.1, -6.5, 1.4, 0], ['barrel', 3.1, -6.4, 1.5, 0], ['waterlily_B', -0.6, 0.15, 1.2, 0], ['waterlily_B', 1.3, -0.25, 1, 1], ['waterlily_B', 3.9, 0.2, 1, 2],
  ];
  for (const [n, x, z, s, r] of P) { const o = kitObj(n, { outline: 0.012 }); o.position.set(x, n === 'waterlily_B' ? 0.05 : 0, z); o.scale.setScalar(s); o.rotation.y = r; arena.add(o); }

  // ---------- towers (static, one per sim tower) ----------
  const towerObj = new Map();
  function placeTowers(S) {
    for (const [, o] of towerObj) arena.remove(o.obj);
    towerObj.clear();
    for (const t of S.towers) {
      const col = t.team === 0 ? 'blue' : 'red', n = t.kind === 'castle' ? `building_castle_${col}` : `building_tower_A_${col}`;
      const o = kitObj(n, { outline: 0.022 }); o.position.set(t.x, 0, t.z); o.scale.setScalar((t.kind === 'castle' ? 1.05 : 1.15) * BS); o.rotation.y = t.team === 1 ? Math.PI : 0; arena.add(o);
      const bb = new THREE.Box3().setFromObject(o); towerObj.set(t.id, { obj: o, top: bb.max.y, down: false });
    }
  }

  // ---------- units and buildings ----------
  const live = new Map();       // sim id -> {obj, mixer, actions, kind, ...}
  const dying = [];
  function makeUnit(u) {
    const team = u.team === 0 ? 'blue' : 'red', file = `chars/${CHAR[u.card]}.glb`;
    const obj = prep(SkeletonUtils.clone(gl[file].scene), { outline: 0.035, recolor: team });
    const keep = SHOW[u.card] || [], body = /_(ArmLeft|ArmRight|Body|Head|Head_Hooded|LegLeft|LegRight|Cape|Helmet|Hat|Hood)$/;
    obj.traverse(o => { if (o.isMesh && !o.userData.outline && !body.test(o.name) && !keep.includes(o.name)) o.visible = false; });
    obj.traverse(o => { if (o.isMesh && o.userData.outline) o.visible = o.userData.outline.visible; });
    const s = SCALE[u.card] * US * (u.lvl >= 3 ? 1.08 : 1); obj.scale.setScalar(s);
    const g = new THREE.Group(); g.add(obj);
    if (u.air) { const cl = kitObj('cloud_small', { outline: 0.03 }); cl.scale.setScalar(0.42 * US); cl.position.y = 1.2 * US; g.add(cl); obj.position.y = 1.62 * US; }
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.27, 24), new THREE.MeshBasicMaterial({ color: team === 'blue' ? PAL.blue : PAL.red, transparent: true, opacity: 0.9 }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.03; if (!u.air) g.add(ring);
    if (u.lvl >= 3) { const star = new THREE.Mesh(new THREE.RingGeometry(0.28, 0.32, 24), new THREE.MeshBasicMaterial({ color: '#f2c12e' })); star.rotation.x = -Math.PI / 2; star.position.y = 0.035; if (!u.air) g.add(star); }
    const mixer = new THREE.AnimationMixer(obj), acts = {};
    for (const n of ['Idle', 'Running_A', 'Walking_A', ATTACK[u.card], 'Death_A', 'Hit_A']) { const c = clip(n); if (c) acts[n] = mixer.clipAction(c); }
    acts[ATTACK[u.card]].setLoop(THREE.LoopOnce, 1); acts[ATTACK[u.card]].clampWhenFinished = false;
    acts.Death_A.setLoop(THREE.LoopOnce, 1); acts.Death_A.clampWhenFinished = true;
    acts.Idle.play();
    const top = new THREE.Box3().setFromObject(g).max.y;
    arena.add(g);
    return { obj: g, model: obj, mixer, acts, cur: 'Idle', atkT: u.atkT, top: top - g.position.y + (u.air ? 0.1 : 0.05), air: u.air, team: u.team };
  }
  function makeBuilding(b) {
    const col = b.team === 0 ? 'blue' : 'red', o = kitObj(`${BUILD[b.card]}_${col}`, { outline: 0.022 });
    o.scale.setScalar((b.card === 'catapult' ? 0.85 : 0.8) * BS); o.position.set(b.x, 0, b.z); o.rotation.y = b.team === 1 ? Math.PI : 0;
    arena.add(o); const bb = new THREE.Box3().setFromObject(o);
    return { obj: o, top: bb.max.y, building: true };
  }
  function setAnim(e, name, fade = 0.15) {
    if (e.cur === name || !e.acts[name]) return;
    const next = e.acts[name], prev = e.acts[e.cur];
    next.reset().play(); if (prev) prev.crossFadeTo(next, fade, false); e.cur = name;
  }

  // ---------- shots and effects ----------
  const shotObj = new Map();
  const shotGeo = { arrow: new THREE.CylinderGeometry(0.02, 0.02, 0.45, 5), stone: new THREE.IcosahedronGeometry(0.12, 0), orb: new THREE.SphereGeometry(0.1, 10, 8), axe: new THREE.BoxGeometry(0.22, 0.05, 0.14) };
  const shotMat = { arrow: new THREE.MeshBasicMaterial({ color: '#6a4422' }), stone: new THREE.MeshToonMaterial({ color: '#9a9a94', gradientMap: ramp }), orb: new THREE.MeshBasicMaterial({ color: '#c8a8ff' }), fire: new THREE.MeshBasicMaterial({ color: '#ffd060' }), axe: new THREE.MeshToonMaterial({ color: '#b8bcc8', gradientMap: ramp }) };
  function shotLook(s) {
    if (s.lob) return ['stone', 'stone'];
    if (s.kind === 'tower') return ['arrow', 'arrow'];
    if (s.kind === 'cloudmage' || s.kind === 'battlemage' || s.kind === 'chain') return ['orb', 'orb'];
    if (s.kind === 'axe') return ['axe', 'axe'];
    return ['arrow', 'arrow'];
  }
  const fxList = []; let fxSeen = 0;
  const ringGeo = new THREE.RingGeometry(0.9, 1, 40), discGeo = new THREE.CircleGeometry(1, 40);
  const starShape = (() => { const s = new THREE.Shape(); for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.07 : 0.17, a = i / 10 * Math.PI * 2 - Math.PI / 2; i ? s.lineTo(Math.cos(a) * r, Math.sin(a) * r) : s.moveTo(Math.cos(a) * r, Math.sin(a) * r); } return new THREE.ExtrudeGeometry(s, { depth: 0.04, bevelEnabled: false }); })();
  function addFx(f, t) {
    const g = new THREE.Group(); g.position.set(f.x, 0.06, f.z); arena.add(g);
    const e = { g, t0: t, kind: f.kind, life: 0.6 };
    if (f.kind === 'starfall' || f.kind === 'blessing') {
      const col = f.kind === 'starfall' ? '#ffe680' : '#7aff8a';
      const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.9 })); ring.rotation.x = -Math.PI / 2; ring.scale.setScalar(f.r); g.add(ring);
      const disc = new THREE.Mesh(discGeo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.25 })); disc.rotation.x = -Math.PI / 2; disc.scale.setScalar(f.r); g.add(disc);
      if (f.kind === 'starfall') for (let i = 0; i < 7; i++) { const st = new THREE.Mesh(starShape, new THREE.MeshBasicMaterial({ color: '#fff2a0' })); st.position.set((Math.random() - 0.5) * f.r * 1.4, 3 + i * 0.4, (Math.random() - 0.5) * f.r * 1.4); st.userData.fall = true; g.add(st); }
      e.life = 0.9;
    } else if (f.kind === 'deploy') {
      const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: f.team === 0 ? PAL.blue : PAL.red, transparent: true, opacity: 0.8 })); ring.rotation.x = -Math.PI / 2; ring.scale.setScalar(0.5); g.add(ring); e.grow = true;
    } else if (f.kind === 'hit' || f.kind === 'block') {
      g.position.y = 0.6; const sp = new THREE.Mesh(new THREE.IcosahedronGeometry(0.09, 0), new THREE.MeshBasicMaterial({ color: f.kind === 'block' ? '#bfe6ff' : '#fff6b0' })); g.add(sp); e.life = 0.25;
    } else if (f.kind === 'towerDown' || f.kind === 'wreck') {
      for (let i = 0; i < 8; i++) { const p = new THREE.Mesh(new THREE.SphereGeometry(0.25 + Math.random() * 0.25, 8, 6), new THREE.MeshToonMaterial({ color: '#d8d0c4', gradientMap: ramp, transparent: true, opacity: 0.85 })); p.position.set((Math.random() - 0.5) * 1.2, 0.3 + Math.random() * 1.4, (Math.random() - 0.5) * 1.2); g.add(p); }
      e.life = 1.4; e.smoke = true;
    } else { arena.remove(g); return; }
    fxList.push(e);
  }

  // ---------- placement ghost + zone ----------
  const zoneTex = new THREE.CanvasTexture(document.createElement('canvas'));
  const zone = new THREE.Mesh(new THREE.PlaneGeometry(9.2, 16.8), new THREE.MeshBasicMaterial({ map: zoneTex, transparent: true, opacity: 0.9, depthWrite: false })); zone.rotation.x = -Math.PI / 2; zone.position.y = 0.04; zone.visible = false; arena.add(zone);
  let zoneKey = '';
  function drawZone(S, card) {
    const key = card + ':' + S.towers.map(t => (t.hp > 0 ? 1 : 0)).join('') + S.relics[0].join(); if (key === zoneKey) return; zoneKey = key;
    const cv = document.createElement('canvas'); cv.width = 92; cv.height = 168; const c = cv.getContext('2d');
    for (let j = 0; j < 168; j++) for (let i = 0; i < 92; i++) {
      const x = (i + 0.5) / 92 * 9.2 - 4.6, z = (j + 0.5) / 168 * 16.8 - 8.4;
      if (!zoneOk(S, 0, card, x, z)) { c.fillStyle = 'rgba(210,30,30,0.3)'; c.fillRect(i, j, 1, 1); }
    }
    zone.material.map = new THREE.CanvasTexture(cv); zone.material.map.magFilter = THREE.NearestFilter; zone.material.needsUpdate = true;
  }
  let ghost = null, ghostCard = null;
  function setGhost(S, card, x, z, ok) {
    if (!card) { if (ghost) { arena.remove(ghost); ghost = null; ghostCard = null; } zone.visible = false; return; }
    const c = CARDS[card];
    if (c.kind !== 'spell') { zone.visible = true; drawZone(S, card); } else zone.visible = false;
    if (ghostCard !== card) {
      if (ghost) arena.remove(ghost);
      if (c.kind === 'spell') { ghost = new THREE.Group(); const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: card === 'starfall' ? '#ffe680' : '#7aff8a', transparent: true, opacity: 0.9 })); ring.rotation.x = -Math.PI / 2; ring.scale.setScalar(c.radius); ghost.add(ring); }
      else if (c.kind === 'building') ghost = makeBuilding({ card, team: 0, x: 0, z: 0 }).obj;
      else { const e = makeUnit({ card, team: 0, lvl: 1, air: !!c.air, atkT: 0 }); ghost = e.obj; }
      ghost.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = 0.55; o.castShadow = false; } });
      arena.add(ghost); ghostCard = card;
    }
    ghost.position.set(x, c.kind === 'spell' ? 0.07 : deckY(x, z), z);
    ghost.traverse(o => { if (o.isMesh && o.material.color && !o.userData.outline) o.material.opacity = ok ? 0.6 : 0.25; });
  }
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), ndc = new THREE.Vector2(), hit = new THREE.Vector3();
  function pick(clientX, clientY) {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set((clientX - r.left) / r.width * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera); return ray.ray.intersectPlane(plane, hit) ? { x: hit.x, z: hit.z } : null;
  }

  // ---------- layout ----------
  let W = 0, H = 0, pr = Math.min(devicePixelRatio || 1, 2);
  function resize(w, h, top = 100, bottom = 190) {
    W = w; H = h; renderer.setPixelRatio(pr); renderer.setSize(w, h, false);
    renderer.domElement.style.width = w + 'px'; renderer.domElement.style.height = h + 'px';
    camera.aspect = w / h;
    // tuned on a 390 × 844 phone (top bar ~100 px, hand ~184 px); a narrower screen moves the camera back so the
    // arena's width still fits, a different band height shifts the look point
    const base = 390 / 844, k = Math.max(1, base / camera.aspect) * Math.max(1, (844 - 284) / Math.max(300, h - top - bottom) * (h / 844));
    const shift = ((bottom - top) - (184 - 100)) / h * 6;
    camera.position.set(0, 35 * k, 25.5 * k + shift); camera.lookAt(0, 0, 1.55 + shift);
    camera.updateProjectionMatrix();
  }
  const v3 = new THREE.Vector3();
  const project = (x, y, z) => { v3.set(x, y, z).project(camera); return { x: (v3.x + 1) / 2 * W, y: (1 - v3.y) / 2 * H, front: v3.z < 1 }; };

  // ---------- per-frame sync ----------
  let lastS = null;
  function sync(S, dt) {
    if (S !== lastS) { lastS = S; placeTowers(S); for (const [, e] of live) arena.remove(e.obj); live.clear(); for (const f of fxList) arena.remove(f.g); fxList.length = 0; fxSeen = 0; for (const [, o] of shotObj) arena.remove(o); shotObj.clear(); }
    const t = S.t;
    // units
    const seen = new Set();
    for (const u of S.units) {
      seen.add(u.id);
      let e = live.get(u.id); if (!e) { e = makeUnit(u); live.set(u.id, e); }
      const y = u.air ? 0 : deckY(u.x, u.z);
      e.obj.position.set(u.x, y, u.z); e.model.rotation.y = u.face;
      if (u.atkT !== e.atkT && u.atkT > t - 0.5) { e.atkT = u.atkT; const a = e.acts[ATTACK[u.card]]; a.reset(); a.play(); e.attacking = 0.5; }
      if (e.attacking > 0) { e.attacking -= dt; e.acts[e.cur] && e.cur !== ATTACK[u.card] && e.acts[e.cur].setEffectiveWeight(0.2); }
      else { setAnim(e, u.state === 'move' ? 'Running_A' : 'Idle'); if (e.acts[e.cur]) e.acts[e.cur].setEffectiveWeight(1); }
      e.mixer.update(dt * (u.stun > 0 ? 0 : 1));
      e.hp = u.hp / u.maxHp; e.lvl = u.lvl;
    }
    for (const [id, e] of live) if (!e.building && !seen.has(id)) {
      live.delete(id);
      for (const a of Object.values(e.acts)) a.stop(); const d = e.acts.Death_A; d.reset().play(); e.die = 1.4; dying.push(e);
    }
    // buildings
    for (const b of S.builds) { seen.add(b.id); let e = live.get(b.id); if (!e) { e = makeBuilding(b); live.set(b.id, e); } e.hp = b.hp / b.maxHp; }
    for (const [id, e] of live) if (e.building && !seen.has(id)) { live.delete(id); arena.remove(e.obj); }
    for (let i = dying.length - 1; i >= 0; i--) { const e = dying[i]; e.die -= dt; e.mixer.update(dt); if (e.die < 0.4) e.obj.position.y -= dt * 0.8; if (e.die <= 0) { arena.remove(e.obj); dying.splice(i, 1); } }
    // towers
    for (const tw of S.towers) { const o = towerObj.get(tw.id); if (o && tw.hp <= 0 && !o.down) { o.down = true; o.obj.scale.multiplyScalar(0.55); o.obj.position.y = -0.4; o.obj.traverse(m => { if (m.isMesh && m.material.color && !m.userData.outline) { m.material = m.material.clone(); m.material.color.multiplyScalar(0.45); } }); } }
    // shots
    const sids = new Set();
    for (const s of S.shots) {
      sids.add(s.id); let o = shotObj.get(s.id);
      if (!o) { const [gk, mk] = shotLook(s); o = new THREE.Mesh(shotGeo[gk], shotMat[mk]); o.castShadow = gk === 'stone'; arena.add(o); shotObj.set(s.id, o); }
      const k = Math.min(1, s.age / s.time), x = s.x + (s.tx - s.x) * k, z = s.z + (s.tz - s.z) * k;
      const y0 = s.kind === 'tower' ? 2.2 : 0.8, y = y0 + (0.5 - y0) * k + (s.lob ? Math.sin(k * Math.PI) * 2.2 : Math.sin(k * Math.PI) * 0.3);
      o.position.set(x, y, z); if (s.kind !== 'stone') o.lookAt(s.tx, 0.5, s.tz), o.rotateX(Math.PI / 2);
    }
    for (const [id, o] of shotObj) if (!sids.has(id)) { arena.remove(o); shotObj.delete(id); }
    // effects
    if (S.fx.length < fxSeen) fxSeen = 0;
    for (let i = fxSeen; i < S.fx.length; i++) addFx(S.fx[i], t);
    fxSeen = S.fx.length;
    for (let i = fxList.length - 1; i >= 0; i--) {
      const f = fxList[i], a = (t - f.t0) / f.life;
      if (a >= 1 || a < 0) { arena.remove(f.g); fxList.splice(i, 1); continue; }
      if (f.grow) f.g.scale.setScalar(1 + a * 1.5);
      f.g.traverse(m => { if (m.material && m.material.transparent) m.material.opacity = (1 - a) * 0.8; if (m.userData.fall) m.position.y = Math.max(0.2, m.position.y - dt * 5); });
      if (f.smoke) f.g.children.forEach(p => { p.position.y += dt * 0.8; p.scale.multiplyScalar(1 + dt * 0.6); });
    }
  }
  function bars(S) {
    // positions of the health bars on screen: towers always, units and buildings when hurt
    const out = [];
    for (const tw of S.towers) { if (tw.hp <= 0) continue; const o = towerObj.get(tw.id); const p = project(tw.x, o.top + 0.22, tw.z); out.push({ x: p.x, y: p.y, f: tw.hp / tw.maxHp, team: tw.team, w: tw.kind === 'castle' ? 64 : 46, n: Math.ceil(tw.hp) }); }
    for (const u of S.units) { const e = live.get(u.id); if (!e || u.hp >= u.maxHp) continue; const p = project(u.x, (u.air ? 0 : deckY(u.x, u.z)) + e.top + 0.12, u.z); out.push({ x: p.x, y: p.y, f: u.hp / u.maxHp, team: u.team, w: u.maxHp > 1000 ? 28 : 22, lvl: u.lvl }); }
    for (const b of S.builds) { const e = live.get(b.id); if (!e) continue; const p = project(b.x, e.top + 0.2, b.z); out.push({ x: p.x, y: p.y, f: b.hp / b.maxHp, team: b.team, w: 26 }); }
    return out;
  }
  function render() { renderer.render(scene, camera); }

  // ---------- card portraits ----------
  async function portraits(ids) {
    const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); r.setPixelRatio(2); r.setSize(120, 150); r.outputColorSpace = THREE.SRGBColorSpace;
    const out = {};
    for (const id of ids) {
      const c = CARDS[id], sc = new THREE.Scene(); sc.add(new THREE.HemisphereLight('#ffffff', '#88a', 1.8)); const d = new THREE.DirectionalLight('#fff1d6', 2.4); d.position.set(-3, 5, 6); sc.add(d);
      let o;
      if (c.kind === 'unit') { const e = makeUnit({ card: id, team: 0, lvl: 1, air: !!c.air, atkT: 0 }); arena.remove(e.obj); o = e.obj; const a = e.acts[ATTACK[id]]; a.reset().play(); e.mixer.update(0.35); e.model.rotation.y = 0.5; if (id === 'gang') { for (const dx of [-0.35, 0.35]) { const e2 = makeUnit({ card: id, team: 0, lvl: 1, atkT: 0 }); arena.remove(e2.obj); e2.obj.position.set(dx, 0, -0.3); e2.model.rotation.y = 0.5; o.add(e2.obj); } } }
      else if (c.kind === 'building') { o = makeBuilding({ card: id, team: 0, x: 0, z: 0 }).obj; arena.remove(o); }
      else { out[id] = null; continue; }
      o.position.set(0, 0, 0); sc.add(o);
      const box = new THREE.Box3().setFromObject(o), ce = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3()), h = Math.max(sz.y, sz.x * 1.2);
      const cam = new THREE.PerspectiveCamera(30, 120 / 150, 0.01, 100); cam.position.set(ce.x + h * 0.35, ce.y + h * 0.3, ce.z + h * 2.1); cam.lookAt(ce);
      r.render(sc, cam); out[id] = r.domElement.toDataURL();
    }
    r.dispose(); return out;
  }

  return { renderer, resize, sync, render, bars, pick, setGhost, portraits, project, setQuality(q) { pr = q; renderer.setPixelRatio(pr); renderer.setSize(W, H, false); renderer.domElement.style.width = W + 'px'; renderer.domElement.style.height = H + 'px'; } };

  // ---------- helpers (hoisted) ----------
  function groundTexture() {
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 2048; const g = cv.getContext('2d');
    g.fillStyle = PAL.grass; g.fillRect(0, 0, 1024, 2048);
    for (let i = 0; i < 9; i++) { g.fillStyle = i % 2 ? '#74cf4c' : '#66c240'; g.fillRect(i * 1024 / 9, 0, 1024 / 9, 2048); }
    let s = 7; const rnd = () => (s = (s * 9301 + 49297) % 233280) / 233280;
    for (let i = 0; i < 260; i++) { g.fillStyle = rnd() > 0.5 ? 'rgba(80,160,50,.25)' : 'rgba(150,220,100,.22)'; g.beginPath(); g.ellipse(rnd() * 1024, rnd() * 2048, 18 + rnd() * 40, 10 + rnd() * 20, rnd() * 3, 0, 7); g.fill(); }
    g.strokeStyle = 'rgba(60,130,40,.55)'; g.lineWidth = 2.4; g.lineCap = 'round';
    for (let i = 0; i < 2600; i++) { const x = rnd() * 1024, y = rnd() * 2048; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - 0.5) * 6, y - 8 - rnd() * 8); g.stroke(); }
    g.strokeStyle = 'rgba(190,240,140,.6)'; g.lineWidth = 1.6;
    for (let i = 0; i < 1400; i++) { const x = rnd() * 1024, y = rnd() * 2048; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - 0.5) * 5, y - 6 - rnd() * 6); g.stroke(); }
    const tx = (x) => (x + 4.6) / 9.2 * 1024, tz = (z) => (z + 8.4) / 16.8 * 2048, lw = 1.05 / 9.2 * 1024;
    for (const lx of BRIDGES) {
      const x0 = tx(lx), xt = tx(Math.sign(lx) * TOWERS.sideX), zt = TOWERS.sideZ;
      const path = (w, col) => { g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); g.moveTo(xt, tz(-zt)); g.bezierCurveTo(xt, tz(-5.2), x0, tz(-5.4), x0, tz(-4.6)); g.lineTo(x0, tz(4.6)); g.bezierCurveTo(x0, tz(5.4), xt, tz(5.2), xt, tz(zt)); g.stroke(); };
      path(lw + 12, PAL.pathEdge); path(lw, PAL.path);
      g.strokeStyle = 'rgba(170,140,90,.5)'; g.lineWidth = 6; g.setLineDash([60, 22]);
      for (const dx of [-lw * 0.22, lw * 0.22]) { g.beginPath(); g.moveTo(x0 + dx, tz(-4.4)); g.lineTo(x0 + dx, tz(4.4)); g.stroke(); }
      g.setLineDash([]);
    }
    const fl = ['#ffffff', '#ffd040', '#ff8ac0', '#a8c8ff'];
    for (let i = 0; i < 520; i++) { const x = rnd() * 1024, y = rnd() * 2048; if (BRIDGES.some(b => Math.abs(x - tx(b)) < lw * 0.8)) continue; g.fillStyle = fl[i % 4]; for (let k = 0; k < 5; k++) { g.beginPath(); g.arc(x + Math.cos(k * 1.26) * 3, y + Math.sin(k * 1.26) * 3, 2.4, 0, 7); g.fill(); } g.fillStyle = '#f2a12e'; g.beginPath(); g.arc(x, y, 1.6, 0, 7); g.fill(); }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
  }
  function buildRiver() {
    const bank = new THREE.Mesh(new THREE.BoxGeometry(9.4, 0.18, RIVER * 2 + 0.25), new THREE.MeshToonMaterial({ color: '#a8925f', gradientMap: ramp })); bank.position.y = -0.05; bank.receiveShadow = true; arena.add(bank);
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 128; const c = cv.getContext('2d');
    const gr = c.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, '#6cc0f0'); gr.addColorStop(0.25, PAL.water); gr.addColorStop(0.6, PAL.waterDeep); gr.addColorStop(1, '#4aa8e8'); c.fillStyle = gr; c.fillRect(0, 0, 512, 128);
    c.strokeStyle = 'rgba(255,255,255,.85)'; c.lineWidth = 3; for (let x = -20; x < 520; x += 34) { c.beginPath(); c.moveTo(x, 8); c.quadraticCurveTo(x + 9, 2, x + 18, 8); c.stroke(); c.beginPath(); c.moveTo(x + 10, 120); c.quadraticCurveTo(x + 19, 126, x + 28, 120); c.stroke(); }
    c.strokeStyle = 'rgba(220,245,255,.55)'; c.lineWidth = 2.2; for (let i = 0; i < 26; i++) { const x = (i * 97) % 512, y = 30 + (i * 37) % 70; c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + 8, y - 3, x + 16, y); c.stroke(); }
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = THREE.RepeatWrapping; tex.repeat.set(3, 1);
    const water = new THREE.Mesh(new THREE.PlaneGeometry(9.4, RIVER * 2 - 0.15), new THREE.MeshBasicMaterial({ map: tex })); water.rotation.x = -Math.PI / 2; water.position.y = 0.045; arena.add(water);
  }
}
