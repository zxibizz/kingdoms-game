// The 3D arena: three.js scene from KayKit models, drawn from the battle state (core.js). The view never changes the
// state: it reads it every frame and keeps one model per unit, building and tower.
//
// Speed (0.2.0, the owner: "animations and performance — I don't like them at all"; measured in a busy fight before:
// 515 draw calls, shader programs compiled mid-fight, multi-second stalls):
// - a character is one skinned mesh: its visible parts (body, head, helmet, weapon in the hand…) are merged at load
//   into one geometry on the character's skeleton (rigid parts bound fully to the bone they hang on), so a unit is
//   one draw + one outline;
// - units come from pools built at load and go back to them after death; effects and shots too;
// - every material is shown once in a hidden frame at load (shader programs compile there, not in a fight);
// - static scenery (props, border, bridges) is merged into a few meshes by material;
// - units and shots cast blob shadows (a soft disc); the shadow map holds only the buildings and is redrawn only
//   when one appears, falls or goes;
// - the sim runs at 30 steps a second: units, health bars and shots are drawn between the last two steps (alpha).
// Animation: locomotion blends idle/walk/run by speed with foot-matched rate, the attack clip starts so that its
// impact frame lands on the sim's hit (it reads the unit's cooldown), units drop in when deployed, flash when hit,
// die with a fall, a sink and a puff; towers recoil when they shoot, smoke when hurt and crumble with dust and a
// camera shake; shots fly with trails and land with sparks; spells fall from the sky.
import { SPRITES, spriteCards, loadSprites, resetSprite, animateSprite, fallSprite } from './sprites.js';
import * as THREE from 'three';
import { GLTFLoader } from './vendor/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from './vendor/jsm/utils/SkeletonUtils.js';
import { mergeGeometries } from './vendor/jsm/utils/BufferGeometryUtils.js';
import { CARDS, BRIDGES, TOWERS, RIVER, STEP, DOWN_TIME, zoneOk, charging } from './core.js';

// colours since 0.4.0 (an art review against generated mock-ups): warm sun, limestone, turquoise water
const PAL = { grass: '#86c540', water: '#45b8ec', waterDeep: '#2287d0', waterEdge: '#9fe2ff', blue: '#3a80f0', red: '#f04838', outline: '#3a2414', outer: '#74b443', fence: '#f7f2e6' };
const US = 0.75;                                           // unit size (the owner found them too big)
// The three arenas (run.js themeOf picks one). grassTile: world units one grass tile covers; tint, outer: of the meadow
// inside and outside the fence; pathPx: the path tile's size on the 1024-wide path canvas (grey: how much of its colour is taken out);
// edge, rim: the path's dark outline; bank: the river bed's shore; deck: the bridge boards (none: the path's own stones)
const THEMES = {
  a: { grassTile: 5.6, tint: '#c4f0ff', outer: '#b2dccb', back: '#74b443', pathPx: 440, edge: '#9a6228', rim: '#dc9f48', pebbles: true, bank: '#c9b48a', deck: ['#c98a3e', '#dc9e4c', '#d29243', '#7a4a20'], kerb: '#a96c30' },
  b: { grassTile: 6.2, tint: '#ccecff', outer: '#aed2c8', back: '#63943a', pathPx: 290, grey: 0.92, edge: '#4f4a44', rim: '#8d857a', bank: '#948f86', kerb: '#aaa49a', stone: '#bcb6ac' },
  c: { grassTile: 6.2, tint: '#daf6ff', outer: '#c6e6d0', back: '#86b83c', pathPx: 330, edge: '#94652e', rim: '#d5a75e', bank: '#d6bd8a', deck: ['#eab766', '#f7cc80', '#f0c272', '#9c6a32'], kerb: '#c98f4a', stone: '#d9a35a' },
};
const PIC_CASTLE_W = 2.4, PIC_CASTLE_FWD = 0.45;              // the castle picture likewise
const PIC_TOWER_W = 1.25, PIC_TOWER_DROP = 0.03, PIC_TOWER_FWD = 0.26;   // the side tower picture: width (world units), its bottom edge below the ground, moved toward the camera onto its pad (the picture's bottom is the base's front)
const CAM_PITCH = Math.atan2(35, 23.95);                    // the battle camera looks down this much (the picture faces it)
const BS = 0.83;                                           // building size
const CHAR = { knight: 'knight', shield: 'knight', brute: 'barbarian', axe: 'barbarian', sieger: 'barbarian', cloudmage: 'mage', battlemage: 'mage', mender: 'mage', archer: 'huntress', prowler: 'rogue_hooded', gang: 'rogue', marksman: 'rogue', lich: 'skeleton_mage', revenant: 'skeleton_warrior', servant: 'skeleton_minion' };
const SCALE = { knight: 0.5, shield: 0.55, brute: 0.6, axe: 0.55, sieger: 0.7, cloudmage: 0.45, battlemage: 0.5, mender: 0.46, archer: 0.6, prowler: 0.47, gang: 0.4, marksman: 0.52, lich: 0.53, revenant: 0.5, servant: 0.36 };
const SHOW = {
  knight: ['1H_Sword', 'Badge_Shield'], shield: ['1H_Sword', 'Rectangle_Shield'], brute: ['1H_Axe', 'Barbarian_Round_Shield'], axe: ['1H_Axe'], sieger: ['2H_Axe'],
  cloudmage: ['1H_Wand'], battlemage: ['2H_Staff'], mender: ['Spellbook_open'], archer: ['1H_Crossbow'], prowler: ['Knife', 'Knife_Offhand'], gang: ['Knife'], marksman: ['2H_Crossbow'],
};
// the skeletons come with empty hands: their things are separate files, hung on the hand slots before the merge
const HOLD = { lich: [['Skeleton_Staff', 'handslotr']], revenant: [['Skeleton_Blade', 'handslotr'], ['Skeleton_Shield_Large_A', 'handslotl']], servant: [['Skeleton_Blade', 'handslotr']] };
// cards that share a model with another are told apart by size, by what they hold and by a tint of the whole figure
const TINT = { mender: '#e4ffe6', prowler: '#9c9cc0', sieger: '#ffdcb8', marksman: '#ffeec0' };
const GLOW = { mender: 0.2 };
// figures of our own (0.5.0: concept by Nano Banana 2 → mesh by Trellis 2 → rig and clips by Meshy, packed by
// tools/meshy-char): one skinned mesh with its own skeleton, clips and texture. The team colour is its blue-teal band (the
// huntress's sash): red for the red side, a clean blue for the blue one (swapHue 'own…'). hold: a KayKit thing from another file hung on a bone — [mesh, file, bone, position,
// rotation (deg), size against the KayKit original]
const OWN = { huntress: { hold: [['1H_Crossbow', 'rogue_hooded', 'mixamorigLeftHand', [0, 0.06, 0.02], [90, 180, 180], 1]], outline: 0.019 } };
// an archer shoots side-on, the bow arm to the target: the figure turns by this much (radians) while the attack clip plays
const AIM = { archer: -Math.PI / 2 };                              // a figure lit from within: the mender is the pale one among the mages
const BODY = /_(ArmLeft|ArmRight|Body|Head|Head_Hooded|LegLeft|LegRight|Cape|Helmet|Hat|Hood|Skull|Jaw|Eyes|Cloak)$/;
// attack clip and the moment of impact in it (seconds): from the weapon wrist's speed through the clip —
// the end of the swing (chop, slice), the release (throw), the end of the thrust (wand), the recoil (crossbow)
const ATTACK = {
  knight: ['1H_Melee_Attack_Slice_Diagonal', 0.40], shield: ['1H_Melee_Attack_Chop', 0.60], brute: ['1H_Melee_Attack_Chop', 0.60], axe: ['Throw', 0.68], cloudmage: ['Spellcast_Shoot', 0.30], battlemage: ['Spellcast_Shoot', 0.30], archer: ['Archery_Shot', 0.9], gang: ['1H_Melee_Attack_Chop', 0.60],
  sieger: ['2H_Melee_Attack_Chop', 0.85], mender: ['Spellcast_Shoot', 0.30], lich: ['Spellcast_Shoot', 0.30], revenant: ['1H_Melee_Attack_Slice_Diagonal', 0.40], servant: ['1H_Melee_Attack_Chop', 0.60], marksman: ['2H_Ranged_Shoot', 0.32], prowler: ['Dualwield_Melee_Attack_Chop', 0.88],
};
const BUILD = { catapult: 'building_tower_catapult', watchtower: 'building_tower_B', barracks: 'building_barracks' };
const BSCALE = { catapult: 0.85, watchtower: 0.8, barracks: 0.95 };
const INST = 96;                                           // most ground decals / status rings of one kind at once
const RUN_SPEED = 2.6, WALK_SPEED = 1.15;                   // world units a second at which the clips' feet match (at model scale 0.5)

export async function createView(host, { onProgress } = {}) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.id = 'gl';
  host.prepend(renderer.domElement);
  const scene = new THREE.Scene(); scene.background = new THREE.Color(PAL.outer);
  const camera = new THREE.PerspectiveCamera(28, 1, 1, 200);
  scene.add(new THREE.HemisphereLight('#d8eeff', '#7d8f48', 1.35));
  const sun = new THREE.DirectionalLight('#ffdcaa', 2.75); sun.position.set(-9, 16, 7); sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024); Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 13, bottom: -13, near: 1, far: 50 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.02; scene.add(sun);
  const shadowsDirty = () => { renderer.shadowMap.needsUpdate = true; };

  // ---------- materials (one program each) ----------
  const ramp = (() => { const t = new THREE.DataTexture(new Uint8Array([118, 170, 218, 255]), 4, 1, THREE.RedFormat); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; return t; })();
  const toonCache = new Map();
  const toon = (m, recolor) => {
    const key = (m.map ? 'tex:' + (m.map.name || m.name || m.map.uuid) : m.color.getHexString()) + (recolor || '');   // KayKit: one atlas per pack, the same name in every file → one material
    if (toonCache.has(key)) return toonCache.get(key);
    const map = m.map ? (recolor ? swapHue(m.map, recolor) : m.map) : null; if (map) map.colorSpace = THREE.SRGBColorSpace;
    const n = new THREE.MeshToonMaterial({ map, color: m.map ? new THREE.Color('#fff') : m.color.clone(), gradientMap: ramp });
    toonCache.set(key, n); return n;
  };
  // the outline: back faces pushed out along the normal; the thickness is a uniform, so all outlines share programs
  const outlineMats = new Map();
  const outlineMat = (th) => {
    if (outlineMats.has(th)) return outlineMats.get(th);
    const m = new THREE.MeshBasicMaterial({ color: PAL.outline, side: THREE.BackSide });
    const u = { value: th };
    m.onBeforeCompile = (sh) => { sh.uniforms.outlineTh = u; sh.vertexShader = 'uniform float outlineTh;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed += normalize(normal) * outlineTh;'); };
    m.customProgramCacheKey = () => 'outline';
    outlineMats.set(th, m); return m;
  };
  // outline geometry: the mesh's own vertices with normals averaged over vertices at the same place, so hard edges
  // do not split the outline into spikes and gaps
  const smoothCache = new Map();
  function smoothed(geo) {
    if (smoothCache.has(geo)) return smoothCache.get(geo);
    const g = geo.clone(), pos = g.attributes.position, nor = g.attributes.normal; if (!nor) { smoothCache.set(geo, geo); return geo; }
    const acc = new Map(), key = (i) => `${Math.round(pos.getX(i) * 1e3)},${Math.round(pos.getY(i) * 1e3)},${Math.round(pos.getZ(i) * 1e3)}`;
    for (let i = 0; i < pos.count; i++) { const k = key(i), a = acc.get(k) || [0, 0, 0]; a[0] += nor.getX(i); a[1] += nor.getY(i); a[2] += nor.getZ(i); acc.set(k, a); }
    const n = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) { const a = acc.get(key(i)), l = Math.hypot(a[0], a[1], a[2]) || 1; n[i * 3] = a[0] / l; n[i * 3 + 1] = a[1] / l; n[i * 3 + 2] = a[2] / l; }
    g.setAttribute('normal', new THREE.BufferAttribute(n, 3)); smoothCache.set(geo, g); return g;
  }
  function outlineOf(mesh, th) {
    const mat = outlineMat(th); let o;
    if (mesh.isSkinnedMesh) { o = new THREE.SkinnedMesh(smoothed(mesh.geometry), mat); o.bind(mesh.skeleton, mesh.bindMatrix); } else o = new THREE.Mesh(smoothed(mesh.geometry), mat);
    o.userData.outline = true; o.castShadow = false; o.receiveShadow = false; o.position.copy(mesh.position); o.quaternion.copy(mesh.quaternion); o.scale.copy(mesh.scale);
    return o;
  }
  function addOutline(root, th) { const list = []; root.traverse(o => { if (o.isMesh && !o.userData.outline) list.push(o); }); for (const m of list) m.parent.add(outlineOf(m, th)); }
  function prep(root, { outline = 0.02, recolor = null, shadow = true } = {}) {
    root.traverse(o => { if (!o.isMesh) return; o.material = toon(Array.isArray(o.material) ? o.material[0] : o.material, recolor); o.castShadow = shadow; o.receiveShadow = true; });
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
      if (team === 'ownred' || team === 'ownblue') {   // own figures: the team colour is the band of blue-teal (a sash), made red or a clean blue
        const hue = mx === mn ? 0 : mx === r ? 60 * (((g - b) / (mx - mn)) % 6) : mx === g ? 60 * ((b - r) / (mx - mn) + 2) : 60 * ((r - g) / (mx - mn) + 4);
        if (sat > 0.25 && v > 0.12 && hue >= 175 && hue <= 228) { const k = Math.min(1, v * 1.25); if (team === 'ownred') { p[i] = 255 * k; p[i + 1] = 60 * k; p[i + 2] = 45 * k; } else { p[i] = 40 * k; p[i + 1] = 110 * k; p[i + 2] = 255 * k; } }
      }
      if (team === 'warm') {   // buildings: grey stone → warm limestone (dark #967a60 … light #ffecbe), team colours a little richer and lighter
        if (sat < 0.16 && v > 0.22) { const k = Math.min(1, (v - 0.22) / 0.62) ** 0.8; p[i] = 150 + (255 - 150) * k; p[i + 1] = 122 + (236 - 122) * k; p[i + 2] = 96 + (190 - 96) * k; }
        else if (sat > 0.4) { const avg = (r + g + b) / 3, l = 1.18; p[i] = Math.min(255, (avg + (r - avg) * 1.1) * l); p[i + 1] = Math.min(255, (avg + (g - avg) * 1.1) * l); p[i + 2] = Math.min(255, (avg + (b - avg) * 1.1) * l); }
      }
    }
    cx.putImageData(d, 0, 0); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.flipY = tex.flipY; hueCache.set(key, t); return t;
  }
  function strip(g) {
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'skinIndex', 'skinWeight'].includes(k)) g.deleteAttribute(k);
    if (g.attributes.skinIndex && !(g.attributes.skinIndex.array instanceof Uint16Array)) g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(Uint16Array.from(g.attributes.skinIndex.array), 4));
    if (g.attributes.skinWeight && !(g.attributes.skinWeight.array instanceof Float32Array)) { const a = g.attributes.skinWeight; const f = new Float32Array(a.count * 4); for (let i = 0; i < a.count; i++) for (let c = 0; c < 4; c++) f[i * 4 + c] = a.getComponent(i, c); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(f, 4)); }
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    return g.index ? g.toNonIndexed() : g;
  }

  // ---------- loading ----------
  const loader = new GLTFLoader(); const gl = {};
  const drawn = await loadSprites(THREE, spriteCards(new URLSearchParams(location.search)));   // the units drawn as sprites
  // 3D figures only for the cards without an atlas (?units=3d, or one that failed to load): with all of them drawn no
  // character file, clip or held thing is fetched
  const modelled = Object.keys(CHAR).filter(card => !drawn[card]), models = new Set(modelled.map(card => CHAR[card]));
  // files needed for what is in them, not for their figure: the revenant's has clips only it has, and an own figure's held things
  const extra = models.size ? ['skeleton_warrior', ...[...models].flatMap(m => (OWN[m]?.hold || []).map(h => h[1]))] : [];
  const charFiles = [...new Set([...(models.size ? ['anims'] : []), ...models, ...extra])].map(f => `chars/${f}.glb`);
  const kit = ['building_tower_A_blue', 'building_tower_A_red', 'building_castle_blue', 'building_castle_red', 'building_tower_catapult_blue', 'building_tower_catapult_red', 'building_tower_B_blue', 'building_tower_B_red', 'building_barracks_blue', 'building_barracks_red', 'building_bridge_B', 'rock_single_A', 'cloud_small', 'waterlily_B', 'barrel', 'crate_A_big', 'sack', 'building_home_A_yellow', 'building_home_B_yellow', 'building_home_B_red', 'building_home_A_green', 'building_well_yellow', 'building_grain', 'building_windmill_yellow', 'trees_A_large', 'trees_B_large'].map(n => `kit/${n}.gltf`);
  const held = [...new Set(modelled.flatMap(card => (HOLD[card] || []).map(h => h[0])))].map(n => `skel/${n}.gltf`);
  const all = [...charFiles, ...held, ...kit]; let done = 0;
  const T0 = performance.now(), tl = (n) => { (window.__loadT = window.__loadT || []).push([n, Math.round(performance.now() - T0)]); };
  const progress = (k) => onProgress && onProgress(k);
  await Promise.all(all.map(f => new Promise((res, rej) => loader.load(`assets/${f}`, g => { gl[f] = g; done++; progress(done / all.length * 0.6); res(); }, undefined, rej))));
  tl('files');
  const clips = ['anims', 'skeleton_warrior'].flatMap(f => gl[`chars/${f}.glb`]?.animations || []);   // the second file brings the clips only it has
  const clip = (n) => clips.find(c => c.name === n);
  const kitObj = (n, opts = {}) => prep(gl[`kit/${n}.gltf`].scene.clone(true), { recolor: /^building_/.test(n) ? 'warm' : null, ...opts });   // buildings and bridges in warm limestone
  // a kit model with its parts merged by material, plus one outline each: towers and buildings in 2–4 draws, not 8–14.
  // Clones share geometry; materials are shared too until a tower falls (then it clones its own, darkened)
  const kitTpl = new Map();
  function kitMerged(n) {
    if (!kitTpl.has(n)) {
      const src = kitObj(n, { outline: 0 }); src.updateMatrixWorld(true);
      const byMat = new Map(); src.traverse(o => { if (!o.isMesh) return; const g = o.geometry.clone(); g.applyMatrix4(o.matrixWorld); (byMat.get(o.material) || byMat.set(o.material, []).get(o.material)).push(strip(g)); });
      const grp = new THREE.Group();
      for (const [mat, geos] of byMat) { const m = new THREE.Mesh(mergeGeometries(geos, false), mat); m.castShadow = m.receiveShadow = true; grp.add(m); grp.add(outlineOf(m, 0.02)); }
      kitTpl.set(n, grp);
    }
    return kitTpl.get(n).clone();
  }

  // ---------- one skinned mesh per character look ----------
  const m4 = new THREE.Matrix4(), skins = new Map();   // skins: the model's own material by card, before the team colours
  function mergedCharacter(card, team) {
    const src = SkeletonUtils.clone(gl[`chars/${CHAR[card]}.glb`].scene);
    for (const [file, slot] of HOLD[card] || []) { let bone = null; src.traverse(o => { if (o.isBone && o.name.replace(/[._]/g, '') === slot) bone = o; }); const w = gl[`skel/${file}.gltf`].scene.clone(true); w.traverse(o => { o.userData.held = true; }); bone.add(w); }
    src.updateMatrixWorld(true);
    const keep = SHOW[card] || [], body = [], rigid = [];
    src.traverse(o => { if (!o.isMesh) return; if (o.isSkinnedMesh) { if (BODY.test(o.name)) body.push(o); } else if (BODY.test(o.name) || keep.includes(o.name) || o.userData.held) rigid.push(o); });
    const base = body[0], skel = base.skeleton, inv = new THREE.Matrix4().copy(base.matrixWorld).invert();
    const geos = [];
    for (const b of body) { const g = b.geometry.clone(); m4.multiplyMatrices(inv, b.matrixWorld); g.applyMatrix4(m4); geos.push(strip(g)); }
    for (const r of rigid) {
      const g = r.geometry.clone(); m4.multiplyMatrices(inv, r.matrixWorld); g.applyMatrix4(m4);
      let bone = r.parent; while (bone && !bone.isBone) bone = bone.parent;
      const j = Math.max(0, skel.bones.indexOf(bone)), n = g.attributes.position.count;
      const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4); for (let i = 0; i < n; i++) { si[i * 4] = j; sw[i * 4] = 1; }
      g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
      geos.push(strip(g));
    }
    const mesh = new THREE.SkinnedMesh(mergeGeometries(geos, false), toon(base.material, team)); mesh.name = 'body'; skins.set(card, base.material);
    base.parent.add(mesh); mesh.position.copy(base.position); mesh.quaternion.copy(base.quaternion); mesh.scale.copy(base.scale);
    mesh.updateMatrixWorld(true); mesh.bind(skel, base.matrixWorld.clone());
    const drop = []; src.traverse(o => { if (o.isMesh && o !== mesh) drop.push(o); }); for (const o of drop) o.parent.remove(o);
    mesh.castShadow = false; mesh.receiveShadow = true; mesh.frustumCulled = false;
    const ol = outlineOf(mesh, 0.035); ol.frustumCulled = false; mesh.parent.add(ol);
    return src;
  }
  const heldMat = new Map();   // the KayKit material of the thing an own figure holds, by card (userData does not survive a clone)
  function ownCharacter(card, team) {
    const o = OWN[CHAR[card]], src = SkeletonUtils.clone(gl[`chars/${CHAR[card]}.glb`].scene);
    let body = null; src.traverse(n => { if (n.isSkinnedMesh) body = n; });
    skins.set(card, body.material); body.name = 'body'; body.material = toon(body.material, 'own' + team);
    body.castShadow = false; body.receiveShadow = true; body.frustumCulled = false;
    const ol = outlineOf(body, o.outline); ol.frustumCulled = false; body.parent.add(ol);
    src.updateMatrixWorld(true);
    for (const [name, file, boneName, pos, rot, size] of o.hold) {
      let bone = null, orig = null; src.traverse(n => { if (n.isBone && n.name === boneName) bone = n; });
      const f = gl[`chars/${file}.glb`].scene; f.updateMatrixWorld(true); f.traverse(n => { if (n.name === name) orig = n; });
      const w = new THREE.Mesh(orig.geometry, toon(orig.material, team)); w.name = 'held'; heldMat.set(card, orig.material);
      const ws = new THREE.Vector3().setFromMatrixScale(orig.matrixWorld).x, bs = new THREE.Vector3().setFromMatrixScale(bone.matrixWorld).x;
      w.scale.setScalar(ws / bs * size); w.position.fromArray(pos).divideScalar(bs); w.rotation.set(...rot.map(d => d * Math.PI / 180));
      w.castShadow = false; bone.add(w); bone.add(outlineOf(w, 0.02));
    }
    return src;
  }
  // the red side's figure is the blue one with the other colours: the same geometry (and outline), another texture
  const charTemplates = {};
  for (const card of Object.keys(CHAR)) {
    if (drawn[card]) continue;
    const own = OWN[CHAR[card]], blue = charTemplates[card + ':blue'] = (own ? ownCharacter : mergedCharacter)(card, 'blue'), red = charTemplates[card + ':red'] = SkeletonUtils.clone(blue);
    red.traverse(o => { if (o.name === 'body') o.material = toon(skins.get(card), own ? 'ownred' : 'red'); if (o.name === 'held') o.material = toon(heldMat.get(card), 'red'); });
  }
  progress(0.7); tl('characters');

  // ---------- the arena ----------
  const arena = new THREE.Group(); scene.add(arena);
  // the meadow: a painted grass tile per theme, repeated at full resolution; paths and broad light and shade on a
  // transparent layer over it. All three themes are loaded here (a fight is set up at once), the path tiles as canvases
  const themeArt = {};
  await Promise.all(Object.entries(THEMES).map(async ([key, T]) => {
    const [grass, img] = await Promise.all([new THREE.TextureLoader().loadAsync(`assets/arena/grass-${key}.webp`), new THREE.ImageLoader().loadAsync(`assets/arena/path-${key}.webp`)]);
    grass.colorSpace = THREE.SRGBColorSpace; grass.wrapS = grass.wrapT = THREE.RepeatWrapping; grass.anisotropy = 8;
    const grassAt = (w, h) => { const t = grass.clone(); t.repeat.set(w / T.grassTile, h / T.grassTile); t.needsUpdate = true; return t; };
    const tile = document.createElement('canvas'); tile.width = tile.height = T.pathPx; const c = tile.getContext('2d'); c.drawImage(img, 0, 0, T.pathPx, T.pathPx);
    if (T.grey) { c.globalCompositeOperation = 'saturation'; c.globalAlpha = T.grey; c.fillStyle = '#808080'; c.fillRect(0, 0, T.pathPx, T.pathPx); c.globalCompositeOperation = 'multiply'; c.globalAlpha = 1; c.fillStyle = '#e4e2e0'; c.fillRect(0, 0, T.pathPx, T.pathPx); }
    themeArt[key] = { ground: grassAt(9.2, 16.8), outer: grassAt(70, 70), tile };
  }));
  // side towers drawn as pictures (Nano Banana 2, painted from the game camera's angle): a plane facing the camera, its
  // own light painted in; the KayKit tower under it stays invisible and only casts the shadow
  const PIC = { side: { w: PIC_TOWER_W, fwd: PIC_TOWER_FWD }, castle: { w: PIC_CASTLE_W, fwd: PIC_CASTLE_FWD } };
  for (const [kind, file] of [['side', 'tower'], ['castle', 'castle']]) {
    const tex = await Promise.all(['blue', 'red'].map(c => new THREE.TextureLoader().loadAsync(`assets/arena/${file}_${c}.webp`)));
    for (const t of tex) { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; }
    PIC[kind].mats = tex.map(t => new THREE.MeshBasicMaterial({ map: t, color: new THREE.Color(1.1, 1.1, 1.1), transparent: true, alphaTest: 0.08 }));
  }
  const proxyMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  function towerPicture(o, team, s, kind) {
    const P = PIC[kind];
    o.traverse(x => { if (!x.isMesh || x.userData.flag) return; if (x.userData.outline) { x.visible = false; x.userData.hidden = true; } else { x.userData.orig = x.material; x.material = proxyMat; } });   // kept for the ruin
    const img = P.mats[team].map.image, h = P.w * img.height / img.width;
    const g = new THREE.PlaneGeometry(P.w, h); g.translate(0, h / 2 - PIC_TOWER_DROP, 0);
    const pic = new THREE.Mesh(g, P.mats[team]); pic.rotation.order = 'YXZ'; pic.rotation.y = team === 1 ? Math.PI : 0; pic.rotation.x = -CAM_PITCH;
    pic.position.z = (team === 1 ? -1 : 1) * P.fwd / s;   /* the red towers are turned round */ pic.scale.setScalar(1 / s); pic.castShadow = false; pic.receiveShadow = false; pic.userData.pic = true; o.add(pic); pic.userData.h = h; pic.userData.fwd = P.fwd; return pic;
  }
  const meadow = (map, color = '#ffffff') => new THREE.MeshToonMaterial({ map, color, gradientMap: ramp });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(9.2, 16.8), meadow(themeArt.a.ground, THEMES.a.tint));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; arena.add(ground);
  const paths = new THREE.Mesh(new THREE.PlaneGeometry(9.2, 16.8), new THREE.MeshToonMaterial({ map: groundTexture(), transparent: true, depthWrite: false, gradientMap: ramp }));
  paths.rotation.x = -Math.PI / 2; paths.position.y = 0.004; paths.receiveShadow = true; arena.add(paths);
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(70, 70), meadow(themeArt.a.outer, THEMES.a.outer)); outer.rotation.x = -Math.PI / 2; outer.position.y = -0.02; outer.receiveShadow = true; arena.add(outer);
  const bankMat = new THREE.MeshToonMaterial({ color: THEMES.a.bank, gradientMap: ramp });
  buildRiver();
  // static scenery: built as usual, then merged by material into a few meshes (plus one outline each)
  const statics = new THREE.Group();
  // the border: a white picket fence — pointed pickets on two rails, the corners a thicker post (merged: one draw + outline)
  {
    const fm = new THREE.MeshToonMaterial({ color: PAL.fence, vertexColors: true, gradientMap: ramp }), geos = [];
    let sd = 3; const rnd = () => (sd = (sd * 9301 + 49297) % 233280) / 233280;
    const paint = (g, k) => { g = g.index ? g.toNonIndexed() : g; const n = g.attributes.position.count, col = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const top = g.attributes.normal.getY(i) > 0.5 ? 1.04 : 1; col.fill(k * top, i * 3, i * 3 + 3); } g.setAttribute('color', new THREE.BufferAttribute(col, 3)); geos.push(g); };
    const picket = (x, z, along) => {
      const h = 0.3 + rnd() * 0.03, k = 0.93 + rnd() * 0.07;
      const b = new THREE.BoxGeometry(along ? 0.075 : 0.045, h, along ? 0.045 : 0.075); b.translate(x, h / 2, z); paint(b, k);
      const t = new THREE.ConeGeometry(0.053, 0.07, 4); t.rotateY(Math.PI / 4); if (!along) t.rotateY(Math.PI / 2); t.scale(along ? 1 : 0.6, 1, along ? 0.6 : 1); t.translate(x, h + 0.035, z); paint(t, k);
    };
    const rail = (x0, x1, fixed, along, y) => { const len = x1 - x0, g = new THREE.BoxGeometry(along ? len : 0.035, 0.045, along ? 0.035 : len); g.translate(along ? (x0 + x1) / 2 : fixed + 0.03 * Math.sign(fixed), y, along ? fixed + 0.03 * Math.sign(fixed) : (x0 + x1) / 2); paint(g, 0.9); };
    const side = (x0, x1, fixed, along) => { for (let a = x0; a <= x1 + 1e-6; a += 0.17) picket(along ? a : fixed, along ? fixed : a, along); rail(x0, x1, fixed, along, 0.09); rail(x0, x1, fixed, along, 0.22); };
    side(-4.75, 4.75, -8.55, true); side(-4.75, 4.75, 8.55, true); side(-8.55, 8.55, -4.75, false); side(-8.55, 8.55, 4.75, false);
    for (const x of [-4.75, 4.75]) for (const z of [-8.55, 8.55]) { const p = new THREE.BoxGeometry(0.13, 0.4, 0.13); p.translate(x, 0.2, z); paint(p, 0.97); const c = new THREE.ConeGeometry(0.1, 0.1, 4); c.rotateY(Math.PI / 4); c.translate(x, 0.45, z); paint(c, 0.97); }
    const fence = new THREE.Mesh(mergeGeometries(geos, false), fm); fence.castShadow = fence.receiveShadow = true; arena.add(fence); arena.add(outlineOf(fence, 0.008));
  }
  const bridges = [];
  for (const x of BRIDGES) {
    const br = kitObj('building_bridge_B', { outline: 0 }); br.rotation.y = Math.PI / 6;
    const b = new THREE.Group(); b.add(br); b.position.set(x, 0, 0); b.scale.set(1.3 * 2, 1.3, 1.3); b.updateMatrixWorld(true);
    const bb = new THREE.Box3().setFromObject(b); b.position.y += 0.32 - bb.max.y; b.updateMatrixWorld(true); bridges.push(b);
  }
  const P = [
    // the field is all playable (units and buildings go anywhere): only flat rocks and the river's lilies inside the fence;
    // outside, footprints clear the fence (large trees are ~1.9 across, so |x| 5.8; houses ~1.1)
    ['rock_single_A', -0.9, 2.2, 1.6, 0.4], ['rock_single_A', 1.1, -2.6, 1.4, 1.1], ['rock_single_A', 3.9, 0.9, 1.4, 2],
    ['waterlily_B', -0.6, 0.15, 1.2, 0], ['waterlily_B', 1.3, -0.25, 1, 1], ['waterlily_B', 3.9, 0.2, 1, 2],
    // a sunny village outside: behind the red castle (what the camera shows of it) and down both sides
    ['building_home_A_yellow', -3.5, -9.55, 1.15, 0.4], ['building_grain', -2.1, -9.7, 0.9, 0], ['building_home_B_yellow', 1.95, -9.6, 1.1, -0.3],
    ['trees_A_large', -0.75, -9.6, 1.0, 0.2], ['trees_B_large', 0.75, -9.7, 1.0, 1.4], ['trees_B_large', -5.8, -9.5, 1.0, 0.8], ['trees_A_large', 5.8, -9.5, 1.0, 2.1],
    ['trees_A_large', -5.8, -6.4, 1.0, 1], ['building_home_B_red', -5.3, -3.6, 1.0, Math.PI / 2], ['trees_B_large', -5.8, -1.4, 1.0, 0.3], ['building_grain', -5.75, 2.0, 1.0, 0],
    ['building_home_A_green', -5.25, 4.6, 1.0, Math.PI / 2], ['trees_B_large', -5.8, 7.2, 1.0, 2],
    ['trees_B_large', 5.8, -6.2, 1.0, 0.6], ['building_well_yellow', 5.2, -3.9, 1.0, 0], ['trees_A_large', 5.8, -1.6, 1.0, 1.7], ['building_home_A_yellow', 5.25, 2.4, 1.0, -Math.PI / 2],
    ['trees_A_large', 5.8, 4.9, 1.0, 0.9], ['building_home_B_yellow', 5.3, 7.3, 1.0, -Math.PI / 2],
    ['barrel', -2.9, -9.05, 1.4, 0], ['crate_A_big', 5.1, 0.6, 1.3, 0.4], ['sack', -4.25, -9.05, 1.4, 0.3], ['barrel', 5.15, 3.4, 1.4, 0.5],
  ];
  const shore = [], shoreStatics = new THREE.Group();   // the rocks along the river: not in the stone outpost
  { let sd = 11; const rnd = () => (sd = (sd * 9301 + 49297) % 233280) / 233280;
    for (const side of [-1, 1]) for (let x = -4.45; x < 4.5; x += 0.42 + rnd() * 0.3) { if (BRIDGES.some(b => Math.abs(x - b) < 0.95)) continue; shore.push(['rock_single_A', x, side * (RIVER + 0.02 + rnd() * 0.08), 0.55 + rnd() * 0.45, rnd() * 6]); } }
  for (const [list, into] of [[P, statics], [shore, shoreStatics]]) for (const [n, x, z, s, r] of list) { const o = kitObj(n, { outline: 0 }); o.position.set(x, n === 'waterlily_B' ? 0.05 : 0, z); o.scale.setScalar(s); o.rotation.y = r; into.add(o); }
  // the windmill behind the red castle, kept out of the merge: its sails turn
  const mill = kitObj('building_windmill_yellow', { outline: 0 }); mill.position.set(3.55, 0, -9.75); mill.scale.setScalar(1.2); mill.rotation.y = -0.35; arena.add(mill);
  let millFan = null; const millParts = []; mill.traverse(o => { if (o.isMesh) millParts.push(o); if (/top_fan/.test(o.name)) millFan = o; });
  for (const m of millParts) { const ol = outlineOf(m, 0.02); if (m === millFan) { ol.position.set(0, 0, 0); ol.quaternion.identity(); ol.scale.set(1, 1, 1); m.add(ol); } else m.parent.add(ol); }   // the sails' outline turns with them
  statics.updateMatrixWorld(true); shoreStatics.updateMatrixWorld(true);
  // deck height under the bridges, sampled once while the bridges are still separate meshes
  const ray = new THREE.Raycaster(), deck = new Map();
  const deckKey = (x, z) => `${Math.round(x * 10)},${Math.round(z * 10)}`;
  for (let xi = -36; xi <= 36; xi++) for (let zi = -16; zi <= 16; zi++) {
    const x = xi / 10, z = zi / 10; if (!BRIDGES.some(b => Math.abs(x - b) < 1)) continue;
    ray.set(new THREE.Vector3(x, 6, z), new THREE.Vector3(0, -1, 0)); const h = ray.intersectObjects(bridges, true);
    deck.set(deckKey(x, z), h.length ? Math.max(0, h[0].point.y) : 0);
  }
  const deckY = (x, z) => (Math.abs(z) > 1.6 ? 0 : deck.get(deckKey(x, z)) || 0);
  function mergeScenery(src, into) {
    const byMat = new Map();
    src.traverse(o => { if (!o.isMesh) return; const g = o.geometry.clone(); g.applyMatrix4(o.matrixWorld); (byMat.get(o.material) || byMat.set(o.material, []).get(o.material)).push(strip(g)); });
    for (const [mat, geos] of byMat) { const m = new THREE.Mesh(mergeGeometries(geos, false), mat); m.castShadow = m.receiveShadow = true; into.add(m); into.add(outlineOf(m, 0.02)); }
  }
  const rocks = new THREE.Group(); arena.add(rocks); mergeScenery(statics, arena); mergeScenery(shoreStatics, rocks);

  // the bridges are drawn per theme over the kit's (unseen) ones: the deck follows deckY — flat over the water, sloping
  // to the banks — so units stand on it; the raised kerbs are where the kit's side walls were (|dx| 0.4)
  const trimMat = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: ramp }), dress = {};
  // a bar lying along z: its top follows top(z), `thick` deep (never under the ground); uv(x, z) on the top face
  function slab(x0, x1, z0, z1, top, thick, uv = () => [0, 0]) {
    const pos = [], uvs = [], n = Math.max(1, Math.round((z1 - z0) / 0.1));
    const quad = (...v) => { for (const i of [0, 1, 2, 0, 2, 3]) { pos.push(...v[i]); uvs.push(...uv(v[i][0], v[i][2])); } };
    const low = (z) => Math.max(-0.02, top(z) - thick);
    for (let i = 0; i < n; i++) {
      const a = z0 + (z1 - z0) * i / n, b = z0 + (z1 - z0) * (i + 1) / n, ya = top(a), yb = top(b), la = low(a), lb = low(b);
      quad([x0, ya, a], [x0, yb, b], [x1, yb, b], [x1, ya, a]);
      quad([x0, la, a], [x0, lb, b], [x0, yb, b], [x0, ya, a]);
      quad([x1, lb, b], [x1, la, a], [x1, ya, a], [x1, yb, b]);
    }
    quad([x1, low(z0), z0], [x0, low(z0), z0], [x0, top(z0), z0], [x1, top(z0), z0]);
    quad([x0, low(z1), z1], [x1, low(z1), z1], [x1, top(z1), z1], [x0, top(z1), z1]);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.computeVertexNormals(); return g;
  }
  const tinted = (g, hex, k = 1) => { g = g.index ? g.toNonIndexed() : g; const c = new THREE.Color(hex).multiplyScalar(k), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3); g.deleteAttribute('uv'); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g; };
  function deckMap(key) {
    const T = THEMES[key]; let cv = themeArt[key].tile;
    if (T.deck) {
      const [c0, c1, c2, seam] = T.deck; cv = document.createElement('canvas'); cv.width = 64; cv.height = 256; const c = cv.getContext('2d');
      for (let j = 0; j < 16; j++) { c.fillStyle = [c0, c1, c2][j % 3]; c.fillRect(0, j * 16, 64, 16); c.fillStyle = seam; c.fillRect(0, j * 16 + 13, 64, 3); c.fillStyle = 'rgba(255,235,180,.35)'; c.fillRect(0, j * 16, 64, 2); c.fillStyle = seam; c.beginPath(); c.arc(7, j * 16 + 7, 1.7, 0, 7); c.arc(57, j * 16 + 7, 1.7, 0, 7); c.fill(); }
    }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t;
  }
  for (const [key, T] of Object.entries(THEMES)) {
    const decks = [], trim = [], stoneW = T.pathPx / (1024 / 9.2);
    for (const bx of BRIDGES) {
      const mid = (z) => Math.max(0.012, deckY(bx, z)), lip = (z) => Math.max(0.03, deckY(bx + 0.4, z));
      const uv = T.deck ? (x, z) => [(x - bx + 0.55) / 1.1, z / 2.24] : (x, z) => [x / stoneW, z / stoneW];
      for (const [x0, x1, top] of [[-0.55, -0.36, lip], [-0.36, 0.36, mid], [0.36, 0.55, lip]]) decks.push(slab(bx + x0, bx + x1, -1.25, 1.25, top, 0.1, uv));
      for (const s of [-1, 1]) {
        const bar = (from, to, z0, z1, top, thick, hex, k) => trim.push(tinted(slab(...[bx + s * from, bx + s * to].sort((a, b) => a - b), z0, z1, top, thick), hex, k));
        bar(0.52, 0.59, -1.28, 1.28, (z) => lip(z) + 0.02, 0.12, T.kerb);   // the frame
        if (key === 'b') for (let i = 0; i < 6; i++) bar(0.54, 0.65, -1.11 + i * 0.37 + 0.012, -1.11 + (i + 1) * 0.37 - 0.012, (z) => lip(z) + 0.09, 0.22, T.stone, i % 2 ? 0.92 : 1.05);   // a low parapet of blocks
        if (key === 'c') {   // a low rail on posts
          bar(0.565, 0.6, -1.0, 1.0, (z) => lip(z) + 0.11, 0.035, T.stone);
          for (const z of [-1.02, -0.35, 0.35, 1.02]) { const post = new THREE.CylinderGeometry(0.038, 0.045, 0.2, 8), knob = new THREE.SphereGeometry(0.047, 8, 6), x = bx + s * 0.583, y = lip(z); post.translate(x, y + 0.04, z); knob.translate(x, y + 0.15, z); trim.push(tinted(post, T.stone, 0.85), tinted(knob, T.stone, 1.1)); }
        }
      }
    }
    if (key === 'b') {   // the outpost's embankment: stone blocks along both banks, between the bridges
      const gaps = [-4.65, ...BRIDGES.flatMap(b => [b - 0.55, b + 0.55]), 4.65];
      for (const side of [-1, 1]) for (let i = 0; i < gaps.length; i += 2) {
        const len = gaps[i + 1] - gaps[i], n = Math.max(1, Math.round(len / 0.46));
        for (let j = 0; j < n; j++) { const g = new THREE.BoxGeometry(len / n - 0.025, 0.14, 0.22); g.translate(gaps[i] + (j + 0.5) * len / n, 0.035, side * (RIVER + 0.03)); trim.push(tinted(g, T.stone, [1, 0.9, 1.07][(i + j) % 3])); }
      }
    }
    const grp = dress[key] = new THREE.Group(); grp.visible = key === 'a'; arena.add(grp);
    for (const [geos, mat] of [[decks, meadow(deckMap(key))], [trim, trimMat]]) { const m = new THREE.Mesh(mergeGeometries(geos, false), mat); m.castShadow = m.receiveShadow = true; grp.add(m); grp.add(outlineOf(m, 0.018)); }
  }
  let dressed = 'a';
  function dressArena(key) {
    if (key === dressed) return;
    themeArt[dressed].ground.dispose(); themeArt[dressed].outer.dispose(); dressed = key;   // the GPU keeps one theme's grass
    const T = THEMES[key];
    ground.material.map = themeArt[key].ground; ground.material.color.set(T.tint); outer.material.map = themeArt[key].outer; outer.material.color.set(T.outer); scene.background.set(T.back); bankMat.color.set(T.bank);
    for (const k in dress) dress[k].visible = k === key;
    rocks.visible = key !== 'b'; shadowsDirty();
  }

  // ---------- towers (one per sim tower) ----------
  const towerObj = new Map();
  // a team pennant on every tower: a pole and a cloth that waves in the vertex shader (one program, one draw a tower)
  const flagU = { value: 0 };
  const flagGeo = (() => {
    const cloth = new THREE.PlaneGeometry(0.46, 0.26, 10, 1), pos = cloth.attributes.position;
    for (let i = 0; i < pos.count; i++) { const x = pos.getX(i) + 0.23, y = pos.getY(i); pos.setXYZ(i, x + 0.015, 0.5 + y * (1 - 0.7 * x / 0.46), 0); }
    const pole = new THREE.CylinderGeometry(0.02, 0.025, 0.66, 6); pole.translate(0, 0.33, 0);
    const knob = new THREE.SphereGeometry(0.04, 8, 6); knob.translate(0, 0.67, 0);
    const paint = (g, c) => { g = g.index ? g.toNonIndexed() : g; const n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set(c, i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k); return g; };
    return mergeGeometries([paint(cloth, [1, 1, 1]), paint(pole, [0.32, 0.24, 0.16]), paint(knob, [1.6, 1.25, 0.5])], false);
  })();
  const flagMat = (col) => {
    const m = new THREE.MeshToonMaterial({ color: col, vertexColors: true, side: THREE.DoubleSide, gradientMap: ramp });
    m.onBeforeCompile = (sh) => { sh.uniforms.flagT = flagU; sh.vertexShader = 'uniform float flagT;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n float fk = max(0.0, position.x - 0.02) * 2.2; transformed.z += sin(flagT * 7.0 - position.x * 11.0) * 0.07 * fk; transformed.y += sin(flagT * 5.0 - position.x * 9.0) * 0.015 * fk;'); };
    m.customProgramCacheKey = () => 'flag'; return m;
  };
  const flagMats = [flagMat(PAL.blue), flagMat(PAL.red)];
  function placeTowers(S) {
    for (const [, o] of towerObj) arena.remove(o.obj);
    towerObj.clear();
    for (const t of S.towers) {
      // the march's defences (march.js): a bow tower is the painted side tower, the others KayKit buildings in red
      const col = t.team === 0 ? 'blue' : 'red', kitOf = { castle: 'building_castle', cannon: 'building_tower_catapult', frost: 'building_tower_B', garrison: 'building_barracks' }, n = `${kitOf[t.kind] || 'building_tower_A'}_${col}`;
      const o = kitMerged(n); const s = (t.kind === 'castle' ? 1.05 : t.kind === 'garrison' ? 1.0 : 1.15) * BS;
      const painted = t.kind === 'castle' || t.kind === 'side' || t.kind === 'bow';
      const pic = painted ? towerPicture(o, t.team, s, t.kind === 'castle' ? 'castle' : 'side') : null;
      if (t.kind === 'frost') o.traverse(x => { if (x.isMesh && !x.userData.outline) { x.material = x.material.clone(); x.material.color.lerp(new THREE.Color('#8fd8ff'), 0.7); } });   // frost: icy stone
      o.position.set(t.x, 0, t.z); o.scale.setScalar(s); o.rotation.y = t.team === 1 ? Math.PI : 0; arena.add(o); o.updateMatrixWorld(true);
      const bb = new THREE.Box3().setFromObject(pic || o);
      const fl = new THREE.Mesh(flagGeo, flagMats[t.team]); fl.position.y = bb.max.y / s - 0.12 / s; fl.scale.setScalar(1.25 / s * (t.kind === "castle" ? 1.15 : 1)); fl.rotation.y = 0.2; fl.castShadow = true; fl.userData.flag = true; o.add(fl); if (pic) fl.visible = false;   // the picture has its own finial
      const topDz = pic ? pic.userData.fwd - (pic.userData.h - PIC_TOWER_DROP) * Math.sin(CAM_PITCH) : 0;   // the picture leans back: its top is behind the tower
      towerObj.set(t.id, { obj: o, pic, s, top: bb.max.y, topDz, down: 0, atkT: t.atkT ?? -9, recoil: 0, smokeT: 0, flag: fl });
    }
    shadowsDirty();
  }

  // ---------- pools ----------
  const blobTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(0,0,0,.5)'); g.addColorStop(0.7, 'rgba(0,0,0,.25)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
  const blobMat = new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false });
  const blobGeo = new THREE.PlaneGeometry(1, 1); blobGeo.rotateX(-Math.PI / 2);
  // the ground decal under a unit — soft shadow, team ring, gold ring at level 3 — one textured quad (one draw)
  const decalMats = {};
  const decalMat = (team, ring, air) => {   // ring: '' | 's' silver (level 2) | 'g' gold (level 3)
    const key = team + ':' + ring + ':' + air; if (decalMats[key]) return decalMats[key];
    const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
    const g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(0,0,0,.5)'); g.addColorStop(0.6, 'rgba(0,0,0,.28)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128);
    if (!air) { x.lineWidth = 9; x.strokeStyle = team === 0 ? PAL.blue : PAL.red; x.beginPath(); x.arc(64, 64, 34, 0, 7); x.stroke(); if (ring) { x.lineWidth = 5; x.strokeStyle = ring === 'g' ? '#f2c12e' : '#e8eef6'; x.beginPath(); x.arc(64, 64, 45, 0, 7); x.stroke(); } }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return (decalMats[key] = new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }));
  };
  const decalInst = {};
  for (const [k, team, ring, air] of [['0', 0, '', false], ['1', 1, '', false], ['0s', 0, 's', false], ['1s', 1, 's', false], ['0g', 0, 'g', false], ['1g', 1, 'g', false], ['a', 0, '', true]]) { const m = new THREE.InstancedMesh(blobGeo, decalMat(team, ring, air), INST); m.count = 0; m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.renderOrder = -1; arena.add(m); decalInst[k] = m; }
  const dObj = new THREE.Object3D();
  // status rings round a unit's feet — a shield (cyan), speed (yellow), a challenge (red): one instanced mesh, coloured per ring
  const ST = { shield: new THREE.Color('#6fe0ff'), fast: new THREE.Color('#ffd23c'), taunt: new THREE.Color('#ff5340'), ice: new THREE.Color('#dff4ff') };
  const statusGeo = new THREE.RingGeometry(0.86, 1, 30); statusGeo.rotateX(-Math.PI / 2);
  const statusInst = new THREE.InstancedMesh(statusGeo, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.95, depthWrite: false }), INST);
  statusInst.count = 0; statusInst.frustumCulled = false; statusInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage); statusInst.setColorAt(0, ST.shield); arena.add(statusInst);
  // a unit's state as a look: [colour the figure is multiplied by, glow added] — frozen, slowed, unseen
  const LOOK = { ice: [new THREE.Color('#8fd0ff'), new THREE.Color(0.1, 0.3, 0.55)], chill: [new THREE.Color('#c4dcff'), new THREE.Color(0, 0.1, 0.32)], dark: [new THREE.Color('#55556a'), new THREE.Color(0, 0, 0)], burn: [new THREE.Color('#ffd0a0'), new THREE.Color(0.42, 0.14, 0)] };
  const unitPool = new Map();
  function newUnitEntity(card, teamIdx) {
    const sprite = drawn[card] ? SPRITES[card] : null;
    let body, model;
    if (sprite) ({ model, body } = drawn[card](teamIdx));
    else {
      model = SkeletonUtils.clone(charTemplates[card + ':' + (teamIdx === 0 ? 'blue' : 'red')]);
      model.traverse(o => { if (o.isSkinnedMesh) { o.frustumCulled = false; if (o.name === 'body') body = o; } });
      body.material = body.material.clone(); body.material.emissive = new THREE.Color('#000');
    }
    const g = new THREE.Group(); g.add(model);
    const blob = new THREE.Mesh(blobGeo, decalMat(teamIdx, '', !!CARDS[card].air)); blob.position.y = 0.03; blob.visible = false; g.add(blob);   // shown only on ghosts: in a fight the decals are instanced
    let cloud = null;
    if (CARDS[card].air && !sprite) { cloud = kitObj('cloud_small', { outline: 0.03, shadow: false }); cloud.scale.setScalar(0.42 * US); cloud.position.y = 1.2 * US; g.add(cloud); }
    const unit = { kind: 'unit', key: card + ':' + teamIdx, card, team: teamIdx, obj: g, model, body, blob, cloud, sprite, acts: {}, air: !!CARDS[card].air, base: new THREE.Color((!sprite && TINT[card]) || '#ffffff'), glow: (!sprite && GLOW[card]) || 0, em: new THREE.Color(0) };
    g.visible = false; arena.add(g);
    if (sprite) { resetSprite(unit, teamIdx ? 0 : Math.PI); return unit; }
    const mixer = unit.mixer = new THREE.AnimationMixer(model), acts = unit.acts;
    for (const n of ['Idle', 'Running_A', 'Walking_A', ATTACK[card][0], 'Death_A', ...(CARDS[card].revives ? ['Death_C_Skeletons', 'Death_C_Skeletons_Resurrect'] : [])]) acts[n] = mixer.clipAction(OWN[CHAR[card]] ? gl[`chars/${CHAR[card]}.glb`].animations.find(c => c.name === n) : clip(n));
    for (const n of ['Death_C_Skeletons', 'Death_C_Skeletons_Resurrect']) if (acts[n]) { acts[n].setLoop(THREE.LoopOnce, 1); acts[n].clampWhenFinished = true; }
    const atk = acts[ATTACK[card][0]]; atk.setLoop(THREE.LoopOnce, 1); atk.clampWhenFinished = false;
    acts.Death_A.setLoop(THREE.LoopOnce, 1); acts.Death_A.clampWhenFinished = true;
    return unit;
  }
  // how high a flyer's figure stands: a model rides a separate cloud, a drawn one has it in the picture
  const airY = (e) => e.air ? (e.sprite ? e.sprite.lift : 1.62) * US : 0;
  function takeUnit(u) {
    const key = u.card + ':' + u.team, list = unitPool.get(key) || unitPool.set(key, []).get(key);
    const e = list.pop() || newUnitEntity(u.card, u.team);
    const s = SCALE[u.card] * US * (u.lvl >= 3 ? 1.08 : 1);
    e.model.scale.setScalar(s); e.model.position.y = airY(e);
    e.decal = (e.air ? 'a' : u.team + (u.lvl >= 3 ? 'g' : u.lvl === 2 ? 's' : '')); e.decalS = e.air ? 0.55 : 0.75 * Math.max(1, s / 0.375);
    e.obj.visible = true; e.obj.scale.setScalar(1); e.em.setScalar(e.glow); e.body.material.emissive.copy(e.em); e.body.material.color.copy(e.base); e.tint = ''; e.downOn = false; e.fxT = 0;
    for (const a of Object.values(e.acts)) a.stop();
    if (!e.sprite) for (const n of ['Idle', 'Running_A', 'Walking_A']) { e.acts[n].reset().play(); e.acts[n].setEffectiveWeight(n === 'Idle' ? 1 : 0); }
    if (e.sprite) resetSprite(e, u.face);
    else e.mixer.update(Math.random() * 0.5);
    Object.assign(e, { id: u.id, x: u.x, z: u.z, px: u.x, pz: u.z, rx: u.x, rz: u.z, rface: u.face, hp: u.hp, flash: 0, deploy: 0.45, die: 0, attacking: 0, cycleCd: 9, atkT: u.atkT, pulseT: u.pulseT, loco: 0, stunT: 0, lastSp: 0, poofed: false, u, top: (e.sprite ? e.sprite.top : 1.75) * s + airY(e) });
    return e;
  }
  function animateModel(e, u, dt) {
    // locomotion: idle ↔ walk ↔ run by the unit's real speed, feet matched to it
    const sp = e.lastSp, scale = SCALE[u.card] * US / 0.5;
    const moving = u.state === 'move' && sp > 0.05;
    e.loco += ((moving ? 1 : 0) - e.loco) * Math.min(1, dt * 10);
    const run = Math.min(1, Math.max(0, (sp / scale - WALK_SPEED) / (RUN_SPEED - WALK_SPEED)));
    e.acts.Walking_A.timeScale = Math.max(0.5, sp / scale / WALK_SPEED); e.acts.Running_A.timeScale = Math.max(0.6, sp / scale / RUN_SPEED);
    // the attack: the clip starts so that its impact frame lands on the sim's hit
    const [clipName, impact] = ATTACK[u.card], atk = e.acts[clipName];
    const speedUp = Math.max(1, (impact + 0.15) / Math.max(0.3, (u.rateNow || u.rate) * 0.85)), lead = impact / speedUp;   // rateNow: Frenzied, haste and slow change the pace
    if (u.state === 'attack' && u.stun <= 0) {
      if (u.cd <= lead && u.cd > 0 && e.cycleCd > lead) { atk.reset(); atk.timeScale = speedUp; atk.play(); atk.time = Math.max(0, impact - u.cd * speedUp); e.attacking = (atk.getClip().duration - atk.time) / speedUp; }
      else if (u.atkT !== e.atkT && e.attacking <= 0) { atk.reset(); atk.timeScale = speedUp; atk.play(); atk.time = impact; e.attacking = (atk.getClip().duration - impact) / speedUp; }   // a first swing with no lead: from the impact frame
    }
    e.cycleCd = u.cd; e.atkT = u.atkT;
    const w = e.attacking > 0 ? Math.min(1, e.attacking * 6, (atk.time * 8)) : 0;
    if (e.attacking > 0) e.attacking -= dt; else if (atk.isRunning()) atk.stop();
    atk.setEffectiveWeight(w);
    if (AIM[u.card]) e.model.rotation.y = e.rface + AIM[u.card] * w;
    e.acts.Idle.setEffectiveWeight((1 - e.loco) * (1 - w)); e.acts.Walking_A.setEffectiveWeight(e.loco * (1 - run) * (1 - w)); e.acts.Running_A.setEffectiveWeight(e.loco * run * (1 - w));
  }
  function releaseUnit(e) { e.obj.visible = false; for (const a of Object.values(e.acts)) a.stop(); unitPool.get(e.key).push(e); }
  const buildPool = new Map();
  function takeBuilding(b) {
    const col = b.team === 0 ? 'blue' : 'red', key = b.card + ':' + col, list = buildPool.get(key) || buildPool.set(key, []).get(key);
    let e = list.pop();
    if (!e) { const o = kitMerged(`${BUILD[b.card]}_${col}`); const s = BSCALE[b.card] * BS; o.scale.setScalar(s); arena.add(o); o.updateMatrixWorld(true); const bb = new THREE.Box3().setFromObject(o); e = { kind: 'build', key, obj: o, s, top: bb.max.y - bb.min.y }; }
    e.obj.visible = true; e.obj.position.set(b.x, 0, b.z); e.obj.rotation.y = b.team === 1 ? Math.PI : 0; e.obj.scale.setScalar(e.s * 0.3);
    Object.assign(e, { id: b.id, deploy: 0.4, atkT: b.atkT ?? -9, recoil: 0, b });
    shadowsDirty(); return e;
  }
  function releaseBuilding(e) { e.obj.visible = false; buildPool.get(e.key).push(e); shadowsDirty(); }

  // shots: one instanced mesh per kind (body), one for trails, one for their shadows
  const shotGeo = { arrow: new THREE.CylinderGeometry(0.025, 0.025, 0.5, 5), stone: new THREE.IcosahedronGeometry(0.13, 0), orb: new THREE.SphereGeometry(0.11, 10, 8), axe: new THREE.BoxGeometry(0.24, 0.05, 0.16), trail: new THREE.ConeGeometry(0.06, 0.9, 6, 1, true) };
  shotGeo.arrow.rotateX(Math.PI / 2); shotGeo.trail.rotateX(-Math.PI / 2); shotGeo.trail.translate(0, 0, -0.55);
  const shotMat = { arrow: new THREE.MeshBasicMaterial({ color: '#5a3a1a' }), stone: new THREE.MeshToonMaterial({ color: '#9a9a94', gradientMap: ramp }), orb: new THREE.MeshBasicMaterial({ color: '#d6c0ff' }), axe: new THREE.MeshToonMaterial({ color: '#c8ccd6', gradientMap: ramp }) };
  const shotInst = {}, CAP = 64;
  const inst = (geo, mat) => { const m = new THREE.InstancedMesh(geo, mat, CAP); m.count = 0; m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); arena.add(m); return m; };
  for (const k of ['arrow', 'stone', 'orb', 'axe']) shotInst[k] = inst(shotGeo[k], shotMat[k]);
  const trailInst = inst(shotGeo.trail, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.5, depthWrite: false })); trailInst.setColorAt(0, new THREE.Color('#fff'));
  const shotBlobInst = inst(blobGeo, blobMat);
  const ORBS = ['cloudmage', 'battlemage', 'chain', 'charge', 'mender', 'lich'];
  const shotKind = (s) => (s.lob ? 'stone' : ORBS.includes(s.kind) ? 'orb' : s.kind === 'axe' ? 'axe' : 'arrow');
  const shotSize = (s) => (s.kind === 'charge' ? 2 : s.kind === 'marksman' ? 1.7 : s.kind === 'lich' ? 1.25 : 1);
  const so = new THREE.Object3D(), trailCol = { arrow: new THREE.Color('#ffffff'), orb: new THREE.Color('#b48cff'), axe: new THREE.Color('#ffffff'), stone: new THREE.Color('#e8e2d6') };

  // effects: pooled pieces (rings, discs, sparks, puffs, stars)
  const ringFxGeo = new THREE.RingGeometry(0.9, 1, 40); ringFxGeo.rotateX(-Math.PI / 2);
  const discGeo = new THREE.CircleGeometry(1, 40); discGeo.rotateX(-Math.PI / 2);
  const puffGeo = new THREE.IcosahedronGeometry(1, 1), sparkGeo = new THREE.OctahedronGeometry(0.1, 0);
  const starGeo = (() => { const s = new THREE.Shape(); for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.07 : 0.17, a = i / 10 * Math.PI * 2 - Math.PI / 2; i ? s.lineTo(Math.cos(a) * r, Math.sin(a) * r) : s.moveTo(Math.cos(a) * r, Math.sin(a) * r); } return new THREE.ExtrudeGeometry(s, { depth: 0.04, bevelEnabled: false }); })();
  const fxMats = {};
  const fxMat = (key, color, opacity = 1, toonish = false) => fxMats[key] || (fxMats[key] = toonish ? new THREE.MeshToonMaterial({ color, gradientMap: ramp, transparent: true, opacity }) : new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
  // particles (puffs, sparks, stars): one instanced mesh per kind; they shrink out instead of fading
  class Particles {
    constructor(geo, mat, cap = 160) { this.mesh = new THREE.InstancedMesh(geo, mat, cap); this.mesh.count = 0; this.mesh.frustumCulled = false; this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.cap = cap; this.list = []; this.tmp = new THREE.Object3D(); this.col = new THREE.Color(); arena.add(this.mesh); if (mat.vertexColors === false && mat.isMeshBasicMaterial) this.mesh.setColorAt(0, this.col.set('#fff')); }
    add(p) {   // full: drop the oldest plain particle; one with an ending (a falling star's impact) is kept, or ended now
      if (this.list.length >= this.cap) { const i = this.list.findIndex(q => !q.onEnd); if (i >= 0) this.list.splice(i, 1); else { const q = this.list.shift(); q.onEnd(); } }
      p.t = 0; p.ry = Math.random() * 6; this.list.push(p); }
    update(dt) {
      const o = this.tmp; let n = 0;
      for (let i = this.list.length - 1; i >= 0; i--) {
        const p = this.list[i]; p.t += dt; const a = p.t / p.life;
        if (a >= 1) { if (p.onEnd) p.onEnd(); this.list.splice(i, 1); continue; }
        if (p.vx !== undefined) { p.x += p.vx * dt; p.z += p.vz * dt; }
        if (p.vy !== undefined) { p.y += p.vy * dt; if (p.g) p.vy -= p.g * dt; }
        let x = p.x, y = p.y, z = p.z;
        if (p.fall) { const k = a * a * a; x = p.fall.tx - 1.2 * (1 - k); y = p.fall.y0 * (1 - k) + 0.2; z = p.fall.tz - 0.6 * (1 - k); }
        if (p.orbit) { const ang = p.t * 9; x = p.orbit.cx + Math.cos(ang) * p.orbit.r; z = p.orbit.cz + Math.sin(ang) * p.orbit.r; }
        p.ry += (p.spin || 0) * dt;
        const grow = p.grow ? 1 + p.grow * a : 1, fade = p.shrink === false ? 1 : 1 - a * a;
        o.position.set(x, y, z); o.rotation.set(p.face ? -0.9 : 0, p.ry, 0); o.scale.setScalar(Math.max(0.001, p.size * grow * fade)); o.updateMatrix();
        this.mesh.setMatrixAt(n, o.matrix); if (this.mesh.instanceColor && p.color) this.mesh.setColorAt(n, this.col.set(p.color)); n++;
      }
      this.mesh.count = n; this.mesh.instanceMatrix.needsUpdate = true; if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    }
    clear() { this.list.length = 0; this.mesh.count = 0; }
  }
  const pieces = [], piecePool = new Map();
  function piece(geo, mat) {
    const key = geo.uuid + mat.uuid, list = piecePool.get(key) || piecePool.set(key, []).get(key);
    const m = list.pop() || (() => { const n = new THREE.Mesh(geo, mat.clone()); n.userData.key = key; n.userData.base = mat.opacity; arena.add(n); return n; })();
    m.visible = true; m.position.set(0, 0, 0); m.rotation.set(0, 0, 0); m.scale.setScalar(1); m.material.opacity = m.userData.base; return m;
  }
  const addPiece = (m, o) => { if (pieces.length >= 20) { const old = pieces.shift(); freePiece(old); } pieces.push({ m, t: 0, ...o }); };
  const freePiece = (p) => { p.m.visible = false; piecePool.get(p.m.userData.key).push(p.m); };
  const P_PUFF = new Particles(puffGeo, new THREE.MeshToonMaterial({ color: '#e8e2d6', gradientMap: ramp }), 160);
  const P_DUST = new Particles(puffGeo, new THREE.MeshToonMaterial({ color: '#d8c8a8', gradientMap: ramp }), 160);
  const P_SMOKE = new Particles(puffGeo, new THREE.MeshToonMaterial({ color: '#6a6a70', gradientMap: ramp }), 80);
  const P_SPARK = new Particles(sparkGeo, new THREE.MeshBasicMaterial({ color: '#ffffff' }), 200);
  const P_STAR = new Particles(starGeo, new THREE.MeshBasicMaterial({ color: '#ffffff' }), 60);
  const P_FIRE = new Particles(puffGeo, new THREE.MeshBasicMaterial({ color: '#ffa030' }), 80);
  const PARTS = [P_PUFF, P_DUST, P_SMOKE, P_SPARK, P_STAR, P_FIRE];
  const puffMat = P_PUFF, dustMat = P_DUST, smokeMat = P_SMOKE;
  function puffs(x, y, z, n, size, sys = P_PUFF, spread = 0.5, rise = 0.8, life = 0.9) {
    for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2 + Math.random(), r = spread * Math.random(); sys.add({ x: x + Math.cos(a) * r, y: y + Math.random() * 0.3, z: z + Math.sin(a) * r, size: size * (0.6 + Math.random() * 0.6), life: life * (0.8 + Math.random() * 0.4), vx: Math.cos(a) * spread, vz: Math.sin(a) * spread, vy: rise, grow: 0.9 }); }
  }
  function sparks(x, y, z, color = '#fff6b0', n = 5) {
    for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, u = 1.5 + Math.random() * 1.5; P_SPARK.add({ x, y, z, size: 1, color, life: 0.3, vx: Math.cos(a) * u, vz: Math.sin(a) * u, vy: 1 + Math.random() * 2, g: 8, spin: 10 }); }
  }
  function ringFx(x, z, r, color, life = 0.5, from = 0.4, to = 1.2, y = 0.06) { const m = piece(ringFxGeo, fxMat('ring' + color, color, 0.9)); m.position.set(x, y, z); addPiece(m, { life, r0: r * from, r1: r * to, fade: true }); }
  function discFx(x, z, r, color, life = 0.6, y = 0.055) { const m = piece(discGeo, fxMat('disc' + color, color, 0.35)); m.position.set(x, y, z); m.scale.setScalar(r); addPiece(m, { life, fade: true }); }
  function starfallFx(x, z, r) {
    discFx(x, z, r, '#fff4b0', 1.0); ringFx(x, z, r, '#ffe680', 1.0, 1, 1);
    for (let i = 0; i < 7; i++) {
      const tx = x + (Math.random() - 0.5) * r * 1.4, tz = z + (Math.random() - 0.5) * r * 1.4;
      P_STAR.add({ x: tx, y: 4, z: tz, size: 1.3, color: '#fff2a0', shrink: false, face: true, life: 0.45 + i * 0.05, fall: { tx, tz, y0: 4.5 + i * 0.35 }, spin: 12, onEnd: () => { sparks(tx, 0.3, tz, '#fff6b0', 4); ringFx(tx, tz, 0.45, '#ffe680', 0.35); } });
    }
  }
  function blessingFx(x, z, r) {
    discFx(x, z, r, '#9aff9a', 1.0); ringFx(x, z, r, '#7aff8a', 0.9, 0.3, 1.05);
    for (let i = 0; i < 10; i++) { const a = Math.random() * Math.PI * 2, d = Math.random() * r; P_SPARK.add({ x: x + Math.cos(a) * d, y: 0.2, z: z + Math.sin(a) * d, size: 1.2, color: '#c8ffc8', life: 0.9, vy: 1.6, spin: 4 }); }
  }
  const ICY = '#bfe9ff', FIRE = '#ff8a2a', LIFE = '#7aff8a';
  function coldsnapFx(x, z, r, life = 3) {
    discFx(x, z, r, ICY, life); ringFx(x, z, r, '#eaf8ff', 0.7, 0.2, 1.05);
    for (let i = 0; i < 12; i++) { const a = Math.random() * Math.PI * 2, d = Math.random() * r; P_SPARK.add({ x: x + Math.cos(a) * d, y: 1.6 + Math.random(), z: z + Math.sin(a) * d, size: 1.3, color: '#eaf8ff', life: 0.7, vy: -2.2, spin: 6 }); }
  }
  function blastFx(x, z, r) { ringFx(x, z, r, FIRE, 0.5, 0.2, 1.1); discFx(x, z, r * 0.8, '#ffd27a', 0.35); puffs(x, 0.3, z, 7, 0.24, P_FIRE, r * 0.7, 0.9, 0.55); puffs(x, 0.4, z, 4, 0.2, smokeMat, r * 0.5, 1.2, 0.9); sparks(x, 0.5, z, '#ffc060', 9); shake = Math.max(shake, 0.14); }
  function rise(x, y, z, color, n = 5, spread = 0.3) { for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, d = Math.random() * spread; P_SPARK.add({ x: x + Math.cos(a) * d, y: y + Math.random() * 0.3, z: z + Math.sin(a) * d, size: 1.6, color, life: 0.7, vy: 1.5, spin: 4 }); } }
  // burning and icy ground: a disc that lives as long as the sim's zone does, with sparks rising from it
  const zoneFx = new Map();
  function syncZones(S, dt) {
    const seen = new Set();
    for (const zn of S.zones) {
      seen.add(zn.id); let f = zoneFx.get(zn.id);
      if (!f) { const fire = zn.kind === 'fire', m = piece(discGeo, fxMat('zone' + zn.kind, fire ? FIRE : ICY, fire ? 0.55 : 0.5)); m.position.set(zn.x, 0.05, zn.z); m.scale.setScalar(zn.r); f = { m, t: 0 }; zoneFx.set(zn.id, f); }
      f.m.material.opacity = f.m.userData.base * Math.min(1, zn.t * 2) * (0.8 + 0.2 * Math.sin(now * 9));
      if (dt > 0 && zn.kind === 'fire' && Math.random() < dt * 5) puffs(zn.x + (Math.random() - 0.5) * zn.r, 0.15, zn.z + (Math.random() - 0.5) * zn.r, 1, 0.13, P_FIRE, 0.1, 1.1, 0.5);
      if (dt > 0 && (f.t -= dt) <= 0) { f.t = 0.09; const a = Math.random() * Math.PI * 2, d = Math.random() * zn.r; P_SPARK.add({ x: zn.x + Math.cos(a) * d, y: 0.1, z: zn.z + Math.sin(a) * d, size: 1.2, color: zn.kind === 'fire' ? (Math.random() < 0.5 ? '#ffd060' : '#ff7a2a') : '#eaf8ff', life: 0.6, vy: zn.kind === 'fire' ? 1.8 : 0.5, spin: 5 }); }
    }
    for (const [id, f] of zoneFx) if (!seen.has(id)) { freePiece(f); zoneFx.delete(id); }
  }
  let shake = 0;

  // ---------- placement ghost + zone ----------
  const zone = new THREE.Mesh(new THREE.PlaneGeometry(9.2, 16.8), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.9, depthWrite: false })); zone.rotation.x = -Math.PI / 2; zone.position.y = 0.04; zone.visible = false; arena.add(zone);
  const zoneTextures = new Map(); let zoneKey = '';
  function drawZone(S, card) {
    // the zone depends on the towers standing, the relics and the buildings on the field (their circles are blocked)
    const key = (S.march ? S.march.name : 'duel') + ':' + card.id + (card.seal === 'drop' ? '+drop' : '') + ':' + S.towers.map(t => (t.hp > 0 ? 1 : 0)).join('') + S.relics[0].join() + ':' + S.builds.map(b => b.x.toFixed(2) + ',' + b.z.toFixed(2)).join(';'); if (key === zoneKey) return; zoneKey = key;
    if (!zoneTextures.has(key)) {
      if (zoneTextures.size >= 24) { for (const [k, t] of zoneTextures) if (zone.material.map !== t) { t.dispose(); zoneTextures.delete(k); } }
      const cv = document.createElement('canvas'); cv.width = 92; cv.height = 168; const c = cv.getContext('2d');
      for (let j = 0; j < 168; j++) for (let i = 0; i < 92; i++) { const x = (i + 0.5) / 92 * 9.2 - 4.6, z = (j + 0.5) / 168 * 16.8 - 8.4; if (!zoneOk(S, 0, card, x, z)) { c.fillStyle = 'rgba(210,30,30,0.3)'; c.fillRect(i, j, 1, 1); } }
      const t = new THREE.CanvasTexture(cv); t.magFilter = THREE.NearestFilter; zoneTextures.set(key, t);
    }
    zone.material.map = zoneTextures.get(key); zone.material.needsUpdate = true;
  }
  const ghosts = new Map(), ghostMats = new Map(); let ghost = null;
  const ghostOf = (m) => { if (!ghostMats.has(m)) { const g = m.clone(); g.transparent = true; g.opacity = 0.55; g.depthWrite = false; ghostMats.set(m, g); } return ghostMats.get(m); };
  function ghostFor(card) {
    if (ghosts.has(card)) return ghosts.get(card);
    const c = CARDS[card]; let g;
    if (c.kind === 'spell') { g = new THREE.Group(); const ring = new THREE.Mesh(ringFxGeo, new THREE.MeshBasicMaterial({ color: card === 'starfall' ? '#ffe680' : card === 'coldsnap' ? ICY : '#7aff8a', transparent: true, opacity: 0.9, depthWrite: false })); ring.scale.setScalar(c.radius); g.add(ring); arena.add(g); }
    else if (c.kind === 'building') { g = kitObj(`${BUILD[card]}_blue`, { outline: 0 }); g.scale.setScalar(BSCALE[card] * BS); g.traverse(o => { if (o.isMesh) { o.material = ghostOf(o.material); o.castShadow = false; } }); arena.add(g); }
    // the unit ghost's ground disc gets its own material copy: the ghost fades it, the field's decals must not fade
    else { const e = newUnitEntity(card, 0); g = e.obj; e.blob.material = decalMat(0, '', !!e.air).clone(); e.blob.visible = true; e.model.scale.setScalar(SCALE[card] * US); if (e.air) e.model.position.y = airY(e); e.acts.Idle?.play(); e.mixer?.update(0.2); e.model.traverse(o => { if (o.isSprite) { o.material.transparent = true; o.material.depthWrite = false; o.material.alphaTest = 0.08; } else if (o.isMesh && !o.userData.outline) o.material = ghostOf(o.material); if (o.userData.outline) o.visible = false; }); }
    g.visible = false; ghosts.set(card, g); return g;
  }
  function setGhost(S, card, x, z, ok) {   // card: the hand card (its seal can widen the zone) or just an id
    if (!card) { if (ghost) ghost.visible = false; ghost = null; zone.visible = false; return; }
    if (typeof card === 'string') card = { id: card };
    const c = CARDS[card.id], g = ghostFor(card.id);
    if (ghost && ghost !== g) ghost.visible = false; ghost = g; g.visible = true;
    if (c.kind !== 'spell') { zone.visible = true; drawZone(S, card); } else zone.visible = false;
    g.position.set(x, c.kind === 'spell' ? 0.07 : deckY(x, z), z);
    g.traverse(o => { if ((o.isMesh || o.isSprite) && o.material.transparent && !o.userData.outline) o.material.opacity = ok ? 0.6 : 0.25; });
  }
  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), ndc = new THREE.Vector2(), hit = new THREE.Vector3();
  function pick(clientX, clientY) {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set((clientX - r.left) / r.width * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera); return ray.ray.intersectPlane(plane, hit) ? { x: hit.x, z: hit.z } : null;
  }

  // ---------- layout ----------
  let W = 0, H = 0, pr = Math.min(devicePixelRatio || 1, 2);
  const camBase = new THREE.Vector3(), camLook = new THREE.Vector3();
  function resize(w, h, top = 100, bottom = 190) {
    W = w; H = h; renderer.setPixelRatio(pr); renderer.setSize(w, h, false);
    renderer.domElement.style.width = w + 'px'; renderer.domElement.style.height = h + 'px';
    camera.aspect = w / h;
    // tuned on a 390 × 844 phone (top bar ~100 px, hand ~184 px); a narrower screen moves the camera back
    const base = 390 / 844, k = Math.max(1, base / camera.aspect) * Math.max(1, (844 - 284) / Math.max(300, h - top - bottom) * (h / 844));
    const shift = ((bottom - top) - (184 - 100)) / h * 6;
    camBase.set(0, 35 * k, 25.5 * k + shift); camLook.set(0, 0, 1.55 + shift);
    camera.position.copy(camBase); camera.lookAt(camLook); camera.updateProjectionMatrix();
  }
  const v3 = new THREE.Vector3();
  const project = (x, y, z) => { v3.set(x, y, z).project(camera); return { x: (v3.x + 1) / 2 * W, y: (1 - v3.y) / 2 * H }; };

  // ---------- per-frame sync ----------
  let lastS = null, lastT = -1, now = 0, fxSeen = 0;
  const live = new Map(), dying = [], lastShot = new Map();
  const turnTo = (a, b, k, max) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; d *= k; return a + Math.max(-max, Math.min(max, d)); };
  let groundKey = 'a:duel';
  function reset(S) {
    lastS = S; lastT = S.t; placeTowers(S);
    const theme = THEMES[S.theme] ? S.theme : 'a', gk = theme + ':' + (S.march ? 'march:' + S.march.name : 'duel');
    if (gk !== groundKey) { groundKey = gk; dressArena(theme); paths.material.map.dispose(); paths.material.map = groundTexture(S.march, theme); paths.material.needsUpdate = true; }
    for (const [, f] of zoneFx) freePiece(f); zoneFx.clear(); statusInst.count = 0;
    for (const [, e] of live) e.kind === 'unit' ? releaseUnit(e) : releaseBuilding(e); live.clear();
    for (const e of dying) releaseUnit(e); dying.length = 0;
    for (const k in decalInst) decalInst[k].count = 0;
    lastShot.clear(); for (const k in shotInst) shotInst[k].count = 0; trailInst.count = 0; shotBlobInst.count = 0;
    for (const p of pieces) freePiece(p); pieces.length = 0; for (const ps of PARTS) ps.clear(); fxSeen = (S.fxBase || 0) + S.fx.length; shake = 0;
  }
  // Units for this fight's two decks are made before it starts (two plays of every card, the summoned ones too), so
  // none is built in the middle of it. Any other need still works: takeUnit makes one on the spot.
  function prepare(S) {
    const need = new Map(), add = (card, team, n) => { const k = card + ':' + team; need.set(k, Math.max(need.get(k) || 0, n)); };
    (S.decks || []).forEach((d, team) => {
      for (const c of d) {
        const k = CARDS[c.id]; if (!k) continue;
        if (k.kind === 'unit') add(c.id, team, (k.count || 1) * (c.seal === 'twin' ? 4 : 2));
        if (c.id === 'lich') add('servant', team, 6);
        if (c.id === 'barracks') add(c.lvl >= 3 && c.evo === 'b' ? 'knight' : 'gang', team, 6);
        if (c.id === 'watchtower' && c.lvl >= 3 && c.evo === 'b') add('archer', team, 4);
      }
      if ((S.relics[team] || []).includes('fallenGang')) add('gang', team, 6);
    });
    if (S.march) for (const id of S.march.guards) add(id, 1, 6);   // the march: the garrisons' guards
    for (const [k, n] of need) { const [card, team] = k.split(':'), list = unitPool.get(k) || unitPool.set(k, []).get(k); while (list.length < n) list.push(newUnitEntity(card, +team)); }
  }
  // alpha: how far between the last two sim steps the frame is (0..1); dt: real seconds (0 in pause)
  function sync(S, dt, alpha = 1) {
    if (S !== lastS) { reset(S); prepare(S); }
    now += dt;
    const steps = Math.max(0, Math.round((S.t - lastT) / STEP)); lastT = S.t;   // sim steps run since the last frame (several on a slow frame)
    const seen = new Set();
    // units
    for (const u of S.units) {
      seen.add(u.id);
      let e = live.get(u.id);
      if (!e) { e = takeUnit(u); live.set(u.id, e); }
      if (steps > 0) {   // draw between the step before the last and the last: with k steps, that one lies (k-1)/k of the way
        const q = (steps - 1) / steps, ox = e.x, oz = e.z; e.px = ox + (u.x - ox) * q; e.pz = oz + (u.z - oz) * q; e.x = u.x; e.z = u.z;
        e.lastSp = Math.hypot(u.x - ox, u.z - oz) / (steps * STEP);
      }
      e.rx = e.px + (e.x - e.px) * alpha; e.rz = e.pz + (e.z - e.pz) * alpha;
      const y = e.air ? 0 : deckY(e.rx, e.rz);
      e.rface = turnTo(e.rface, u.face, Math.min(1, dt * 12), 0.52); if (!e.sprite) e.model.rotation.y = e.rface;   // eased, at most 30° a frame
      let dy = 0;
      if (e.deploy > 0) {
        e.deploy = Math.max(0, e.deploy - dt); const k = 1 - e.deploy / 0.45;
        dy = (1 - easeOutBounce(k)) * 1.6; e.obj.scale.setScalar(0.6 + 0.4 * Math.min(1, k * 1.6));
        if (e.deploy === 0) { puffs(e.rx, y + 0.05, e.rz, 4, 0.12, dustMat, 0.35, 0.3, 0.5); ringFx(e.rx, e.rz, 0.5, u.team === 0 ? PAL.blue : PAL.red, 0.4, 0.3, 1.3, y + 0.06); }
      }
      if (u.swims && Math.abs(e.rz) < RIVER + 0.3 && !BRIDGES.some(b => Math.abs(e.rx - b) < 0.7)) dy += Math.cos(e.rz / (RIVER + 0.3) * Math.PI / 2) * 0.75;   // the prowler leaps the river
      e.obj.position.set(e.rx, y + dy, e.rz);
      if (u.down > 0 || e.downOn) { if (downed(e, u, dt, y)) continue; }
      if (u.hp < e.hp - 0.5) e.flash = 0.12;
      e.hp = u.hp; e.u = u;
      if (e.flash > 0) { e.flash -= dt; const f = Math.max(0, e.flash / 0.12) * 0.9, m = e.em; e.body.material.emissive.setRGB(Math.max(m.r, f), Math.max(m.g, f), Math.max(m.b, f)); }
      (e.sprite ? animateSprite : animateModel)(e, u, dt);
      // stun: a frozen pose and stars round the head
      status(e, u, dt, y);
      if (u.stun > 0 && !(u.frozen > 0) && now - e.stunT > 0.35) { e.stunT = now; P_STAR.add({ x: e.rx, y: y + e.top + 0.1, z: e.rz, size: 0.6, color: '#ffe680', shrink: false, life: 0.35, orbit: { cx: e.rx, cz: e.rz, r: 0.18 }, spin: 6 }); }
      e.mixer?.update(dt * (u.stun > 0 ? 0.05 : 1));
    }
    { const dc = {}; for (const k in decalInst) dc[k] = 0;
      const put = (e, fade) => { if (!e.decal) return; const m = decalInst[e.decal], n = dc[e.decal]; if (n >= INST) return; dObj.position.set(e.rx, (e.air ? 0 : deckY(e.rx, e.rz)) + 0.03, e.rz); dObj.scale.setScalar(e.decalS * e.obj.scale.x * fade); dObj.updateMatrix(); m.setMatrixAt(n, dObj.matrix); dc[e.decal] = n + 1; };
      for (const [, e] of live) if (e.kind === 'unit') { const d = e.decal; if (e.u.stealth) e.decal = 'a'; put(e, 1); e.decal = d; }   // unseen: a shadow, no team ring
      for (const e of dying) put(e, Math.max(0, Math.min(1, e.die / 0.35)));   // the shadow stays while the body falls, shrinks as it sinks
      for (const k in dc) { decalInst[k].count = dc[k]; decalInst[k].instanceMatrix.needsUpdate = true; } }
    { // status rings: units first, then buildings with plating left
      let n = 0; const ring = (x, y, z, r, col) => { if (n >= INST) return; dObj.position.set(x, y + 0.045, z); dObj.scale.setScalar(r); dObj.updateMatrix(); statusInst.setMatrixAt(n, dObj.matrix); statusInst.setColorAt(n++, col); };
      for (const [, e] of live) {
        if (e.kind === 'build') { if (e.b.blocks > 0) ring(e.b.x, 0, e.b.z, 0.72, ST.shield); continue; }
        const u = e.u; if (u.down > 0) continue; let r = e.decalS * 0.56; const y = e.air ? 0 : deckY(e.rx, e.rz);
        if (u.blocks > 0 || (u.ek === 'knight:a' && u.hits % 3 === 2)) { ring(e.rx, y, e.rz, r, ST.shield); r += 0.09; }
        if (u.haste > 0 || u.wind > 0 || charging(u) || (u.ek === 'knight:b' && u.hp < u.maxHp * 0.6)) { ring(e.rx, y, e.rz, r, ST.fast); r += 0.09; }
        if (u.ek === 'shield:b') { ring(e.rx, y, e.rz, r, ST.taunt); if (dt > 0 && now - (e.tauntT || 0) > 1.1) { e.tauntT = now; ringFx(e.rx, e.rz, 2.5, '#ff5340', 0.9, 0.15, 1, y + 0.05); } }   // the challenge: a red ring, and a wave out to its reach
      }
      for (const tw of S.towers) if (tw.hp > 0 && tw.frozen > 0) ring(tw.x, 0, tw.z, tw.r + 0.45, ST.ice);
      for (const b of S.builds) if (b.frozen > 0) ring(b.x, 0, b.z, b.r + 0.4, ST.ice);
      statusInst.count = n; statusInst.instanceMatrix.needsUpdate = true; statusInst.instanceColor.needsUpdate = true; }
    for (const [id, e] of live) if (e.kind === 'unit' && !seen.has(id)) {
      live.delete(id);
      for (const a of Object.values(e.acts)) a.stop(); e.acts.Death_A?.reset().play(); e.die = 1.0; if (!e.sprite) e.model.rotation.y = e.rface; e.body.material.emissive.setScalar(e.glow); e.body.material.color.copy(e.base); if (e.sprite) e.body.material.opacity = 1;
      dying.push(e);
    }
    for (let i = dying.length - 1; i >= 0; i--) {
      const e = dying[i]; e.die -= dt;
      if (e.sprite) fallSprite(e, Math.min(1, (1 - e.die) * 2.5));
      else e.mixer.update(dt);
      if (e.die < 0.35) { e.obj.position.y -= dt * 1.2; if (!e.poofed) { e.poofed = true; puffs(e.obj.position.x, e.obj.position.y + 0.2, e.obj.position.z, 5, 0.14, puffMat, 0.25, 0.6, 0.6); } }
      if (e.die <= 0) { releaseUnit(e); dying.splice(i, 1); }
    }
    // buildings
    for (const b of S.builds) {
      seen.add(b.id); let e = live.get(b.id); if (!e) { e = takeBuilding(b); live.set(b.id, e); }
      if (e.deploy > 0) { e.deploy = Math.max(0, e.deploy - dt); const k = 1 - e.deploy / 0.4; e.obj.scale.setScalar(e.s * (0.3 + 0.7 * easeOutBack(k))); if (e.deploy === 0) { puffs(b.x, 0.1, b.z, 6, 0.18, dustMat, 0.6, 0.4, 0.7); shadowsDirty(); } }
      else if (b.atkT !== undefined && b.atkT !== e.atkT) { e.atkT = b.atkT; e.recoil = 0.18; }
      if (e.recoil > 0) { e.recoil -= dt; const k = Math.max(0, e.recoil / 0.18); e.obj.scale.set(e.s * (1 + 0.06 * k), e.s * (1 - 0.08 * k), e.s * (1 + 0.06 * k)); }
      e.b = b;
    }
    syncZones(S, dt);
    for (const tw of S.towers) if (tw.frozen > 0 && dt > 0 && Math.random() < dt * 6) { const o = towerObj.get(tw.id); if (o) P_SPARK.add({ x: tw.x + (Math.random() - 0.5) * 0.9, y: o.top * (0.3 + Math.random() * 0.6), z: tw.z + (Math.random() - 0.5) * 0.9, size: 1.2, color: '#eaf8ff', life: 0.6, vy: -0.6, spin: 5 }); }
    for (const [id, e] of live) if (e.kind === 'build' && !seen.has(id)) { live.delete(id); puffs(e.obj.position.x, 0.3, e.obj.position.z, 8, 0.22, puffMat, 0.6, 0.8, 0.9); releaseBuilding(e); }
    // towers: recoil, smoke when hurt, crumble when down
    flagU.value = now; if (millFan) millFan.rotation.z = now * 0.6;
    for (const tw of S.towers) {
      const o = towerObj.get(tw.id); if (!o) continue;
      if (tw.hp <= 0) {
        if (o.down === 0) { o.down = 1; o.flag.visible = false; if (o.pic) o.pic.material = o.pic.material.clone(); puffs(tw.x, 0.6, tw.z, 14, 0.35, dustMat, 1.2, 1.0, 1.3); sparks(tw.x, 1.2, tw.z, '#ffd080', 8); shake = Math.max(shake, tw.kind === 'castle' ? 0.5 : 0.3); }
        if (o.down > 0) {
          o.down = Math.max(0, o.down - dt * 1.4); const k = 1 - o.down; if (dt > 0) shadowsDirty();   // the shadow follows the crumble (0.7 s)
          o.obj.scale.set(o.s * (1 + 0.15 * k), o.s * (1 - 0.6 * easeInCubic(k)), o.s * (1 + 0.15 * k)); o.obj.position.y = -0.25 * k; o.obj.rotation.z = Math.sin(k * 9) * 0.04 * (1 - k);
          if (o.pic) o.pic.material.opacity = 1 - easeInCubic(k);   // the picture fades as it sinks; the kit tower's stump is the ruin
          if (o.down === 0) { if (o.pic) { o.pic.visible = false; o.obj.traverse(m => { if (m.userData.orig) m.material = m.userData.orig; if (m.userData.hidden) m.visible = true; }); } o.obj.traverse(m => { if (m.isMesh && !m.userData.outline && !m.userData.flag) { m.material = m.material.clone(); m.material.color.multiplyScalar(0.45); } }); shadowsDirty(); o.down = -1; }
        }
        continue;
      }
      if (tw.atkT !== undefined && tw.atkT !== o.atkT) { o.atkT = tw.atkT; o.recoil = 0.2; }
      if (o.recoil > 0) { o.recoil -= dt; const k = Math.max(0, o.recoil / 0.2); o.obj.scale.set(o.s * (1 + 0.03 * k), o.s * (1 - 0.04 * k), o.s * (1 + 0.03 * k)); }
      const hurt = 1 - tw.hp / tw.maxHp;
      if (hurt > 0.45 && dt > 0 && now - o.smokeT > 0.9 - hurt * 0.5) { o.smokeT = now; puffs(tw.x + (Math.random() - 0.5) * 0.5, o.top * 0.8, tw.z + (Math.random() - 0.5) * 0.5, 1, 0.16 + hurt * 0.1, smokeMat, 0.1, 0.9, 1.4); }
    }
    // shots: drawn between steps too
    const counts = { arrow: 0, stone: 0, orb: 0, axe: 0 }; let tn = 0, bn = 0;
    const sids = new Set();
    for (const s of S.shots) {
      sids.add(s.id); const kind = shotKind(s); if (counts[kind] >= CAP || tn >= CAP) continue;   // trails and shadows share one cap
      const age = Math.min(s.time, s.age + (alpha - 1) * STEP), k = Math.max(0, Math.min(1, age / s.time));
      const y0 = s.kind === 'tower' || s.kind === 'catapult' || s.kind === 'watchtower' ? topOf(s.from) : 0.8, arc = s.lob ? 2.4 : s.home ? 0.9 : 0.35;
      const at = (q) => [s.x + (s.tx - s.x) * q, y0 + (0.5 - y0) * q + Math.sin(q * Math.PI) * arc, s.z + (s.tz - s.z) * q];
      const [x, y, z] = at(k), [nx, ny, nz] = at(Math.min(1, k + 0.04));
      so.position.set(x, y, z); so.scale.setScalar(shotSize(s)); so.lookAt(nx, ny, nz); if (kind === 'stone' || kind === 'axe') so.rotateX(now * 14); so.updateMatrix();
      shotInst[kind].setMatrixAt(counts[kind]++, so.matrix);
      so.scale.setScalar(s.pierce ? 2.2 : 1); so.lookAt(nx, ny, nz); so.updateMatrix(); trailInst.setMatrixAt(tn, so.matrix); trailInst.setColorAt(tn++, trailCol[kind]);
      so.position.set(x, 0.03, z); so.rotation.set(0, 0, 0); so.scale.setScalar(0.3); so.updateMatrix(); shotBlobInst.setMatrixAt(bn++, so.matrix);
      lastShot.set(s.id, { x, y, z, kind });
    }
    for (const k in counts) { shotInst[k].count = counts[k]; shotInst[k].instanceMatrix.needsUpdate = true; }
    trailInst.count = tn; trailInst.instanceMatrix.needsUpdate = true; trailInst.instanceColor.needsUpdate = true;
    shotBlobInst.count = bn; shotBlobInst.instanceMatrix.needsUpdate = true;
    for (const [id, l] of lastShot) if (!sids.has(id)) {
      sparks(l.x, Math.max(0.3, l.y), l.z, l.kind === 'orb' ? '#d6c0ff' : '#fff6b0', l.kind === 'stone' ? 7 : 3);
      if (l.kind === 'stone') puffs(l.x, 0.15, l.z, 4, 0.16, dustMat, 0.5, 0.4, 0.6);
      lastShot.delete(id);
    }
    // the sim's events
    // events are read by their running number (the sim keeps only the last 200 in S.fx)
    if (S.fxBase + S.fx.length < fxSeen) fxSeen = 0;
    for (let i = Math.max(0, fxSeen - S.fxBase); i < S.fx.length; i++) {
      const f = S.fx[i];
      if (f.kind === 'starfall') starfallFx(f.x, f.z, f.r);
      else if (f.kind === 'blessing') blessingFx(f.x, f.z, f.r);
      else if (f.kind === 'hit') sparks(f.x, 0.6, f.z);
      else if (f.kind === 'block') { sparks(f.x, 0.7, f.z, '#bfe6ff', 6); ringFx(f.x, f.z, 0.45, '#6fe0ff', 0.3, 0.5, 1.2); }
      else if (f.kind === 'coldsnap') coldsnapFx(f.x, f.z, f.r, f.life || 3);
      else if (f.kind === 'blast') blastFx(f.x, f.z, f.r);
      else if (f.kind === 'heal') { ringFx(f.x, f.z, f.r, f.ward ? '#6fe0ff' : LIFE, 0.6, 0.15, 1); rise(f.x, 0.2, f.z, '#c8ffc8', 4, f.r * 0.6); }
      else if (f.kind === 'summon' || f.kind === 'reap') { puffs(f.x, 0.15, f.z, 5, 0.13, puffMat, 0.3, 0.7, 0.6); ringFx(f.x, f.z, 0.5, '#b8ff9a', 0.4, 0.3, 1.2); if (f.kind === 'reap') rise(f.x, 0.3, f.z, '#b8ff9a', 8); }
      else if (f.kind === 'thorn') sparks(f.x, 0.6, f.z, '#ff9a8a', 5);
      else if (f.kind === 'leech') { rise(f.x, 0.4, f.z, '#5dff7a', 5, 0.25); ringFx(f.x, f.z, 0.42, '#5dff7a', 0.35, 0.4, 1.1); }
      else if (f.kind === 'loot') { for (let k = 0; k < 3; k++) P_STAR.add({ x: f.x + (k - 1) * 0.18, y: 0.6, z: f.z, size: 0.8, color: '#7fd4ff', shrink: false, face: true, life: 0.7, vy: 1.6, spin: 8 }); }
      else if (f.kind === 'crit') { sparks(f.x, 0.7, f.z, '#fff27a', 12); ringFx(f.x, f.z, 0.6, '#fff27a', 0.3, 0.3, 1.2); }
      else if (f.kind === 'slam') { ringFx(f.x, f.z, 1.3, '#ffffff', 0.5, 0.2, 1.1); puffs(f.x, 0.2, f.z, 8, 0.2, dustMat, 0.9, 0.5, 0.8); shake = Math.max(shake, 0.2); }
      else if (f.kind === 'swing') ringFx(f.x, f.z, f.r, '#ffffff', 0.4, 0.3, 1);
      else if (f.kind === 'shard') { sparks(f.x, 0.7, f.z, '#eaf8ff', 10); ringFx(f.x, f.z, 0.6, ICY, 0.35, 0.3, 1.2); }
      else if (f.kind === 'fall') puffs(f.x, 0.1, f.z, 5, 0.13, dustMat, 0.35, 0.3, 0.6);
      else if (f.kind === 'rise') { ringFx(f.x, f.z, 0.6, '#b8ff9a', 0.5, 0.2, 1.2); rise(f.x, 0.2, f.z, '#b8ff9a', 7); }
      else if (f.kind === 'pierce') { for (let k = 1; k <= 6; k++) sparks(f.x + (f.tx - f.x) * k / 6, 0.6, f.z + (f.tz - f.z) * k / 6, '#ffffff', 2); }
    }
    fxSeen = S.fxBase + S.fx.length;
    for (let i = pieces.length - 1; i >= 0; i--) {
      const p = pieces[i]; p.t += dt; const a = p.t / p.life;
      if (a >= 1) { if (p.onEnd) p.onEnd(); freePiece(p); pieces.splice(i, 1); continue; }
      const m = p.m;
      if (p.vx !== undefined) { m.position.x += p.vx * dt; m.position.z += p.vz * dt; }
      if (p.vy !== undefined) { m.position.y += p.vy * dt; if (p.g) p.vy -= p.g * dt; }
      if (p.grow) m.scale.multiplyScalar(1 + p.grow * dt);
      if (p.r0 !== undefined) m.scale.setScalar(p.r0 + (p.r1 - p.r0) * easeOutCubic(a));
      if (p.fall) { const k = easeInCubic(a); m.position.set(p.fall.tx - 1.2 * (1 - k), p.fall.y0 * (1 - k) + 0.2, p.fall.tz - 0.6 * (1 - k)); }
      if (p.orbit) { const ang = p.t * 9; m.position.x = p.orbit.cx + Math.cos(ang) * p.orbit.r; m.position.z = p.orbit.cz + Math.sin(ang) * p.orbit.r; }
      if (p.spin) m.rotation.y += p.spin * dt;
      if (p.fade) m.material.opacity = m.userData.base * (1 - a * a);
    }
    for (const ps of PARTS) ps.update(dt);
    // camera shake
    if (shake > 0 && dt > 0) { shake = Math.max(0, shake - dt); const k = shake * 0.35; camera.position.set(camBase.x + (Math.random() - 0.5) * k, camBase.y + (Math.random() - 0.5) * k, camBase.z + (Math.random() - 0.5) * k); camera.lookAt(camLook); }
    else if (!camera.position.equals(camBase)) { camera.position.copy(camBase); camera.lookAt(camLook); }
  }
  // A revenant between its lives: falls apart, lies, then pulls itself together — on the same model (the sim keeps the
  // unit, `down` counts the seconds left). Returns true while the usual animation must not run.
  function downed(e, u, dt, y) {
    if (e.sprite) {   // a drawn unit lies down and gets up again
      if (u.down > 0 && !e.downOn) { e.flash = 0; e.em.setScalar(e.glow); e.body.material.emissive.copy(e.em); e.body.material.color.copy(e.base); e.tint = ''; }
      e.hp = u.hp; e.u = u; e.downOn = u.down > 0;
      fallSprite(e, Math.max(0, Math.min(1, (DOWN_TIME - u.down) / (DOWN_TIME * 0.4), u.down / (DOWN_TIME * 0.6))));
      if (!e.downOn) e.attacking = 0;
      return e.downOn;
    }
    const fall = e.acts.Death_C_Skeletons, up = e.acts.Death_C_Skeletons_Resurrect, T1 = DOWN_TIME * 0.4;
    if (u.down > 0 && !e.downOn) { e.downOn = 1; for (const a of Object.values(e.acts)) a.stop(); fall.reset(); fall.timeScale = fall.getClip().duration / T1; fall.setEffectiveWeight(1); fall.play(); e.em.setScalar(e.glow); e.body.material.emissive.copy(e.em); e.body.material.color.copy(e.base); e.tint = ''; }
    if (e.downOn === 1 && u.down <= DOWN_TIME - T1) { e.downOn = 2; fall.stop(); up.reset(); up.timeScale = up.getClip().duration / (DOWN_TIME - T1); up.setEffectiveWeight(1); up.play(); }
    if (!(u.down > 0)) { e.downOn = false; fall.stop(); up.stop(); for (const n of ['Idle', 'Running_A', 'Walking_A']) { e.acts[n].reset().play(); e.acts[n].setEffectiveWeight(n === 'Idle' ? 1 : 0); } e.hp = u.hp; e.u = u; e.attacking = 0; return false; }
    e.hp = u.hp; e.u = u; e.mixer.update(dt); return true;
  }
  // what a unit's state looks like: a tint of the figure (frozen, slowed, unseen) and sparks (burning, the run-up's dust)
  function status(e, u, dt, y) {
    const key = u.frozen > 0 ? 'ice' : u.stealth ? 'dark' : u.burn ? 'burn' : u.slow > 0 ? 'chill' : '';
    if (e.sprite?.veil) e.body.material.opacity = u.stealth ? 0.55 : 1;   // unseen: dark and half there
    if (key !== e.tint) { e.tint = key; const c = e.body.material.color.copy(e.base); e.em.setScalar(e.glow); if (key) { c.multiply(LOOK[key][0]); e.em.add(LOOK[key][1]); } if (!(e.flash > 0)) e.body.material.emissive.copy(e.em); }
    if (dt <= 0 || (e.fxT -= dt) > 0) return;
    e.fxT = 0.14;
    if (u.burn) puffs(e.rx, y + 0.5, e.rz, 1, 0.12, P_FIRE, 0.15, 1.3, 0.45);
    if (u.frozen > 0 && Math.random() < 0.4) P_SPARK.add({ x: e.rx + (Math.random() - 0.5) * 0.4, y: y + 0.2 + Math.random() * 0.8, z: e.rz + (Math.random() - 0.5) * 0.4, size: 1, color: '#eaf8ff', life: 0.5, vy: -0.4, spin: 5 });
    if (charging(u) && u.state === 'move') puffs(e.rx, y + 0.05, e.rz, 2, 0.13, dustMat, 0.25, 0.3, 0.5);
  }
  function topOf(id) { const o = towerObj.get(id); if (o) return o.top * 0.92; const b = live.get(id); return b && b.kind === 'build' ? b.top * 0.9 : 2.2; }
  function bars(S) {
    // health bars: towers always, units and buildings when hurt (units at their drawn, interpolated place)
    const out = [];
    for (const tw of S.towers) { if (tw.hp <= 0) continue; const o = towerObj.get(tw.id); const p = project(tw.x, o.top + (o.topDz ? 0.25 : 0.62), tw.z + (o.topDz || 0)); /* above the pennant (or the picture's top) */ out.push({ x: p.x, y: p.y, f: tw.hp / tw.maxHp, team: tw.team, w: tw.kind === 'castle' ? 64 : 46, n: 1 }); }
    for (const [, e] of live) {
      if (e.kind === 'unit') { const u = e.u; if (u.hp >= u.maxHp || u.down > 0) continue; const p = project(e.rx, e.obj.position.y + e.top + 0.12, e.rz); out.push({ x: p.x, y: p.y, f: u.hp / u.maxHp, team: u.team, w: u.maxHp > 1000 ? 28 : 22 }); }
      else { const b = e.b; const p = project(b.x, e.top + 0.2, b.z); out.push({ x: p.x, y: p.y, f: b.hp / b.maxHp, team: b.team, w: 26 }); }
    }
    return out;
  }
  function render() { renderer.render(scene, camera); }

  // ---------- warm-up: every material in one hidden frame, pools filled ----------
  progress(0.8); tl('arena');
  {
    const units = [], blds = [], shots = [];
    const shown = new Set();   // one figure of every model file and side is drawn here (its texture goes to the GPU); units are made per fight (prepare)
    for (const card of Object.keys(CHAR)) { const look = drawn[card] ? 'drawn ' + card : CHAR[card]; if (shown.has(look)) continue; shown.add(look); for (const t of [0, 1]) { const e = newUnitEntity(card, t); e.obj.visible = true; e.obj.position.set(0, 0, 0); e.acts.Idle?.play(); units.push(e); } }
    for (const card of Object.keys(BUILD)) for (const t of [0, 1]) blds.push(takeBuilding({ card, team: t, x: 0, z: 0, id: -1 }));
    for (const k in shotInst) { shotInst[k].count = 1; shotInst[k].setMatrixAt(0, new THREE.Matrix4()); } trailInst.count = 1; shotBlobInst.count = 1; for (const k in decalInst) { decalInst[k].count = 1; decalInst[k].setMatrixAt(0, new THREE.Matrix4()); } statusInst.count = 1; statusInst.setMatrixAt(0, new THREE.Matrix4());
    shown.clear(); for (const card of Object.keys(CARDS)) { const look = drawn[card] ? 'drawn ' + card : CHAR[card]; if (CARDS[card].token || shown.has(look)) continue; if (look) shown.add(look); ghostFor(card).visible = true; }   // the other ghosts are made when first dragged: same programs and textures
    puffs(0, 0, 0, 2, 0.1); puffs(0, 0, 0, 2, 0.1, dustMat); puffs(0, 0, 0, 2, 0.1, smokeMat); puffs(0, 0, 0, 2, 0.1, P_FIRE);
    for (const c of ['#fff6b0', '#bfe6ff', '#d6c0ff', '#ffd080']) sparks(0, 0, 0, c, 6);
    starfallFx(0, 0, 1); blessingFx(0, 0, 1); coldsnapFx(0, 0, 1, 0.1); blastFx(0, 0, 1); syncZones({ zones: [{ id: -1, kind: 'fire', x: 0, z: 0, r: 1, t: 1 }, { id: -2, kind: 'ice', x: 0, z: 0, r: 1, t: 1 }] }, 0); for (const c of ['#6fe0ff', '#ffffff', '#b8ff9a', '#fff27a', '#5dff7a', ICY, LIFE]) ringFx(0, 0, 1, c); ringFx(0, 0, 1, '#ff5340'); ringFx(0, 0, 1, PAL.blue); ringFx(0, 0, 1, PAL.red); ringFx(0, 0, 1, '#ffe680'); ringFx(0, 0, 1, '#7aff8a');
    for (const ps of PARTS) ps.update(0.001);
    placeTowers({ towers: [{ id: -9, team: 0, kind: 'side', x: 0, z: 0 }, { id: -8, team: 1, kind: 'castle', x: 0, z: 0 }] });
    zone.visible = true; drawZone({ towers: [], builds: [], relics: [[]] }, { id: 'knight' });
    camera.position.set(0, 30, 20); camera.lookAt(0, 0, 0); camera.aspect = 1; camera.updateProjectionMatrix();
    tl('pools'); renderer.setSize(64, 64, false); shadowsDirty(); renderer.compile(scene, camera); renderer.render(scene, camera); tl('compile');
    // a burned tower's darker copy is made at the fall: compile it now too
    for (const [, o] of towerObj) o.obj.traverse(x => { if (x.isMesh && !x.userData.outline && !x.userData.flag && !x.userData.pic) { x.material = (x.userData.orig || x.material).clone(); x.material.color.multiplyScalar(0.45); } });   // the ruin is the kit tower under the picture
    renderer.render(scene, camera);
    for (const e of units) { e.obj.visible = false; for (const a of Object.values(e.acts)) a.stop(); (unitPool.get(e.key) || unitPool.set(e.key, []).get(e.key)).push(e); }
    for (const e of blds) releaseBuilding(e);
    for (const k in shotInst) shotInst[k].count = 0; trailInst.count = 0; shotBlobInst.count = 0; for (const k in decalInst) decalInst[k].count = 0; statusInst.count = 0; shake = 0;
    for (const [, f] of zoneFx) freePiece(f); zoneFx.clear();
    for (const [, g] of ghosts) g.visible = false;
    for (const p of pieces) freePiece(p); pieces.length = 0; for (const ps of PARTS) ps.clear();
    for (const [, o] of towerObj) arena.remove(o.obj); towerObj.clear();
    zone.visible = false;
  }
  progress(1); tl('warm');

  function census() { const c = {}; scene.traverse(o => { if (!o.isMesh) return; let v = true; for (let p = o; p; p = p.parent) if (!p.visible) { v = false; break; } if (!v) return; const k = o.userData.key ? 'piece' : o.isSkinnedMesh ? (o.userData.outline ? 'unitOutline' : 'unitBody') : o.geometry === blobGeo ? 'blob' : o.isInstancedMesh ? 'particles' : o.userData.outline ? 'outline' : 'other'; c[k] = (c[k] || 0) + 1; }); return c; }
  return { census, renderer, resize, sync, render, bars, pick, setGhost, project, setQuality(q) { pr = q; renderer.setPixelRatio(pr); renderer.setSize(W, H, false); renderer.domElement.style.width = W + 'px'; renderer.domElement.style.height = H + 'px'; } };

  // ---------- helpers (hoisted) ----------
  function easeOutBounce(x) { const n = 7.5625, d = 2.75; if (x < 1 / d) return n * x * x; if (x < 2 / d) return n * (x -= 1.5 / d) * x + 0.75; if (x < 2.5 / d) return n * (x -= 2.25 / d) * x + 0.9375; return n * (x -= 2.625 / d) * x + 0.984375; }
  function easeOutBack(x) { const c = 1.70158, c3 = c + 1; return 1 + c3 * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); }
  function easeOutCubic(x) { return 1 - Math.pow(1 - x, 3); }
  function easeInCubic(x) { return x * x * x; }
  function groundTexture(march = null, theme = 'a') {
    // over the painted grass: broad soft light and shade (breaks up the tile's repeat), then the paths — the theme's
    // covering with a dark outline and a soft shadow on the grass, pebbles on the sand. Transparent everywhere else
    const T = THEMES[theme], cv = document.createElement('canvas'); cv.width = 1024; cv.height = 2048; const g = cv.getContext('2d');
    let s = 7; const rnd = () => (s = (s * 9301 + 49297) % 233280) / 233280;
    const blob = (x, y, r, col) => { const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, col); gr.addColorStop(1, col.replace(/[\d.]+\)$/, '0)')); g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
    for (let i = 0; i < 46; i++) blob(rnd() * 1024, rnd() * 2048, 160 + rnd() * 220, rnd() > 0.5 ? 'rgba(255,248,170,.07)' : 'rgba(40,90,20,.09)');
    const tx = (x) => (x + 4.6) / 9.2 * 1024, tz = (z) => (z + 8.4) / 16.8 * 2048, lw = 1.05 / 9.2 * 1024;
    // the roads: the march's, corners rounded (an arc at each bend), or the duel's two lanes from the towers over the bridges
    const roads = march
      ? march.roads.map(({ pts }) => (dy) => {
        g.moveTo(tx(pts[0][0]), tz(pts[0][1]) + dy);
        for (let i = 1; i < pts.length - 1; i++) g.arcTo(tx(pts[i][0]), tz(pts[i][1]) + dy, tx(pts[i + 1][0]), tz(pts[i + 1][1]) + dy, 90);
        const e = pts[pts.length - 1]; g.lineTo(tx(e[0]), tz(e[1]) + dy);
      })
      : BRIDGES.map(lx => (dy) => {
        const x0 = tx(lx), xt = tx(Math.sign(lx) * TOWERS.sideX), zt = TOWERS.sideZ;
        g.moveTo(xt, tz(-zt) + dy); g.bezierCurveTo(xt, tz(-5.2) + dy, x0, tz(-5.4) + dy, x0, tz(-4.6) + dy); g.lineTo(x0, tz(4.6) + dy); g.bezierCurveTo(x0, tz(5.4) + dy, xt, tz(5.2) + dy, xt, tz(zt) + dy);
      });
    const layer = (w, style, dy = 0, blur = 0) => { g.filter = blur ? `blur(${blur}px)` : 'none'; g.strokeStyle = style; g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round'; for (const road of roads) { g.beginPath(); road(dy); g.stroke(); } };
    layer(lw + 36, 'rgba(40,80,20,.30)', 6, 8); layer(lw + 16, T.edge, 0, 0.8); layer(lw + 6, T.rim, 0, 0.8); layer(lw - 4, g.createPattern(themeArt[theme].tile, 'repeat'));
    g.filter = 'none';
    if (march && T.pebbles) for (const r of march.roads) for (let i = 0; i < r.len * 26; i++) {
      const sAt = rnd() * r.len; let k = 1; while (k < r.pts.length - 1 && r.cum[k] < sAt) k++;
      const [ax, az] = r.pts[k - 1], [bx, bz] = r.pts[k], f = (sAt - r.cum[k - 1]) / (r.cum[k] - r.cum[k - 1] || 1), off = (rnd() - 0.5) * 0.8 * lw;
      const px = tx(ax + (bx - ax) * f), py = tz(az + (bz - az) * f), len = Math.hypot(bx - ax, bz - az) || 1;
      g.fillStyle = rnd() > 0.5 ? 'rgba(160,118,66,.35)' : 'rgba(255,244,210,.5)'; g.beginPath(); g.ellipse(px + off * -(bz - az) / len, py + off * (bx - ax) / len, 1.5 + rnd() * 2.5, 1.2 + rnd() * 1.8, rnd() * 3, 0, 7); g.fill();
    }
    const onPath = (x, y) => { const z = (y / 2048) * 16.8 - 8.4; return Math.abs(z) < 4.7 && BRIDGES.some(b => Math.abs(x - tx(b)) < lw * 0.42); };
    for (let i = 0; !march && T.pebbles && i < 900; i++) { const x = rnd() * 1024, y = rnd() * 2048; if (!onPath(x, y)) continue; g.fillStyle = rnd() > 0.5 ? 'rgba(160,118,66,.35)' : 'rgba(255,244,210,.5)'; g.beginPath(); g.ellipse(x, y, 1.5 + rnd() * 2.5, 1.2 + rnd() * 1.8, rnd() * 3, 0, 7); g.fill(); }
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
  }
  function buildRiver() {
    // light blue water: light at the banks, deep in the middle, foam along the stones, glints drifting with the flow
    const bank = new THREE.Mesh(new THREE.BoxGeometry(9.4, 0.18, RIVER * 2 + 0.25), bankMat); bank.position.y = -0.05; bank.receiveShadow = true; arena.add(bank);
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 128; const c = cv.getContext('2d');
    const gr = c.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, PAL.waterEdge); gr.addColorStop(0.18, PAL.water); gr.addColorStop(0.5, PAL.waterDeep); gr.addColorStop(0.82, PAL.water); gr.addColorStop(1, PAL.waterEdge); c.fillStyle = gr; c.fillRect(0, 0, 512, 128);
    let s = 5; const rnd = () => (s = (s * 9301 + 49297) % 233280) / 233280;
    c.fillStyle = 'rgba(255,255,255,.9)';
    for (let x = -10; x < 522; x += 14 + rnd() * 10) { c.beginPath(); c.ellipse(x, 4 + rnd() * 3, 9 + rnd() * 6, 3 + rnd() * 2, 0, 0, 7); c.fill(); c.beginPath(); c.ellipse(x + 7, 124 - rnd() * 3, 9 + rnd() * 6, 3 + rnd() * 2, 0, 0, 7); c.fill(); }
    c.strokeStyle = 'rgba(220,245,255,.6)'; c.lineWidth = 2.4; c.lineCap = 'round';
    for (let i = 0; i < 30; i++) { const x = rnd() * 512, y = 22 + rnd() * 84, w = 10 + rnd() * 18; c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + w / 2, y - 3, x + w, y); c.stroke(); }
    c.fillStyle = 'rgba(255,255,255,.95)';
    for (let i = 0; i < 22; i++) { const x = rnd() * 512, y = 20 + rnd() * 88, r = 2 + rnd() * 2.5; c.beginPath(); c.moveTo(x, y - r * 1.8); c.lineTo(x + r * 0.5, y); c.lineTo(x, y + r * 1.8); c.lineTo(x - r * 0.5, y); c.fill(); c.beginPath(); c.moveTo(x - r * 1.8, y); c.lineTo(x, y + r * 0.4); c.lineTo(x + r * 1.8, y); c.lineTo(x, y - r * 0.4); c.fill(); }
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = THREE.RepeatWrapping; tex.repeat.set(3, 1); tex.anisotropy = 4;
    const water = new THREE.Mesh(new THREE.PlaneGeometry(9.4, RIVER * 2 - 0.15), new THREE.MeshBasicMaterial({ map: tex })); water.rotation.x = -Math.PI / 2; water.position.y = 0.045; arena.add(water);
    water.onBeforeRender = () => { tex.offset.x = (performance.now() / 1000 * 0.035) % 1; };
  }
}
