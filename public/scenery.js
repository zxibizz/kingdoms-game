// What stands round the field, per theme: the fence (3D, one mesh and its outline) and the drawn scenery outside it —
// pictures facing the battle camera, all of a theme's in one mesh with their soft shadows, plus the mill's sails.
import * as THREE from 'three';
import { mergeGeometries } from './vendor/jsm/utils/BufferGeometryUtils.js';
import { DECOR } from './decor.js';

const FX = 4.75, FZ = 8.55;   // the fence's line

// ---------- where things stand ----------
// [frame, x, z, width]: z is where the picture's bottom edge meets the ground; nothing reaches inside the fence
// (|x| - width / 2 > 4.75 at the sides, z < -8.55 behind the red castle)
const group = (x, z, parts) => parts.map(([item, dx, dz, w]) => [item, x + dx, z + dz, w]);
function layout(theme) {
  const out = [];
  // the three kinds of tree clumps, about 1.9 across
  const clumps = {
    a: [[['fir', -0.42, 0.1, 0.95], ['fir2', 0.48, 0.3, 0.76], ['fir', 0.22, -0.4, 0.86]], [['oak', -0.3, -0.1, 1.15], ['fir2', 0.52, 0.35, 0.74]], [['fir', 0.3, 0, 1], ['fir2', -0.5, 0.35, 0.78]]],
    b: [[['pine', -0.42, 0.1, 0.92], ['pine2', 0.48, 0.3, 0.76], ['pine', 0.22, -0.4, 0.84]], [['rocks', -0.2, 0.25, 1.15], ['pine', 0.3, -0.3, 0.9]], [['pine', 0.3, 0, 0.98], ['pine2', -0.5, 0.35, 0.8]]],
    c: [[['cherry', -0.2, -0.1, 1.45], ['bush', 0.55, 0.4, 0.66]], [['cherry2', 0.15, 0, 1.4], ['shroom', -0.62, 0.35, 0.5]], [['cherry', 0.05, -0.15, 1.5], ['cherry2', -0.35, 0.45, 0.9]]],
  }[theme];
  const trees = (x, z, k) => out.push(...group(x, z, clumps[k]));
  // behind the red castle
  trees(-0.75, -9.6, 0); trees(0.75, -9.7, 2); trees(-5.8, -9.45, 2); trees(5.8, -9.45, 0);
  // down both sides
  trees(-5.8, -6.4, 0); trees(-5.8, -1.4, 1); trees(-5.8, 7.2, 2);
  trees(5.8, -6.2, 2); trees(5.8, -1.6, 0); trees(5.8, 4.9, 1);
  const put = (...list) => out.push(...list);
  if (theme === 'a') put(
    ['thatch', -3.5, -9.35, 1.25], ['hay', -2.2, -9.5, 1.05], ['house', 2.05, -9.4, 1.15],
    ['house', -5.35, -3.4, 1.1], ['hay', -5.45, 2.1, 1.15], ['thatch', -5.35, 4.8, 1.15],
    ['well', 5.3, -3.75, 0.88], ['thatch', 5.35, 2.55, 1.15], ['house', 5.35, 7.45, 1.1]);
  if (theme === 'b') put(
    ['hut', -3.5, -9.35, 1.2], ['rocks', -2.15, -9.45, 1.1], ['banner', 2.0, -9.25, 0.62], ['tower', 3.55, -9.45, 1.05],
    ['hut', -5.35, -3.4, 1.1], ['rock', -5.3, 2.0, 0.7], ['tower', -5.35, 4.8, 0.95],
    ['banner', 5.15, -3.75, 0.6], ['rock', 5.6, -3.2, 0.7], ['hut', 5.35, 2.55, 1.1], ['rocks', 5.45, 7.4, 1.25]);
  if (theme === 'c') put(
    ['shroomRed', -3.5, -9.3, 1.35], ['bush', -2.3, -9.3, 0.85], ['shroomOrange', 2.05, -9.35, 1.2],
    ['shroomOrange', -5.4, -3.4, 1.2], ['bush', -5.3, 1.7, 0.9], ['shroom', -5.75, 2.4, 0.75], ['shroomRed', -5.45, 4.8, 1.25],
    ['shroom', 5.3, -3.75, 0.9], ['shroomRed', 5.45, 2.55, 1.25], ['shroomOrange', 5.45, 7.45, 1.2]);
  return out;
}
const MILL_AT = { a: [3.55, -9.55, 1.0], c: [3.55, -9.55, 0.95] };

// ---------- the drawn scenery ----------
// a textured quad from four corners (bottom left, bottom right, top right, top left) showing the frame [x, y, w, h]
function quad(corners, [x, y, w, h], W, H) {
  const g = new THREE.BufferGeometry();
  const u0 = x / W, u1 = (x + w) / W, v0 = 1 - (y + h) / H, v1 = 1 - y / H;
  g.setAttribute('position', new THREE.Float32BufferAttribute(corners.flat(), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([u0, v0, u1, v0, u1, v1, u0, v1], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

function buildDecor(theme, mat, pitch) {
  const A = DECOR[theme], cos = Math.cos(pitch), sin = Math.sin(pitch), mill = MILL_AT[theme];
  const list = layout(theme); if (mill) list.push(['mill', ...mill]);
  list.sort((a, b) => a[2] - b[2]);   // far to near: the pictures blend in this order
  const shade = [], pictures = [];
  for (const [item, x, z, w] of list) {
    const f = A.items[item], h = w * f[3] / f[2], top = h * cos, back = z - h * sin;
    // the soft spot under it, a little to the right as the other shadows fall
    const sx = x + w * 0.1, sz = z - w * 0.14, rx = w * 0.62, rz = w * 0.34;
    shade.push(quad([[sx - rx, 0.006, sz + rz], [sx + rx, 0.006, sz + rz], [sx + rx, 0.006, sz - rz], [sx - rx, 0.006, sz - rz]], A.items.shadow, A.w, A.h));
    pictures.push(quad([[x - w / 2, -0.01, z], [x + w / 2, -0.01, z], [x + w / 2, top, back], [x - w / 2, top, back]], f, A.w, A.h));
  }
  const root = new THREE.Group(), mesh = new THREE.Mesh(mergeGeometries([...shade, ...pictures], false), mat);
  for (const g of [...shade, ...pictures]) g.dispose();
  root.add(mesh);
  let sails = null;
  if (mill) {
    const [x, z, w] = mill, body = A.items.mill, s = A.items.sails, h = w * body[3] / body[2], size = w * s[2] / body[2];
    const up = (1 - A.hub[1]) * h, out = 0.05;   // along the picture from its foot, and out of it toward the camera
    const half = size / 2;
    sails = new THREE.Mesh(quad([[-half, -half, 0], [half, -half, 0], [half, half, 0], [-half, half, 0]], s, A.w, A.h), mat);
    sails.position.set(x + (A.hub[0] - 0.5) * w, up * cos + out * sin, z - up * sin + out * cos);
    sails.rotation.x = -pitch; sails.renderOrder = 1; root.add(sails);
  }
  return { root, sails };
}

// ---------- fences ----------
// a geometry in one colour (k: lighter or darker), ready to be merged
function tinted(g, hex, k = 1) {
  const out = g.index ? g.toNonIndexed() : g, c = new THREE.Color(hex).multiplyScalar(k), n = out.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  out.deleteAttribute('uv'); out.setAttribute('color', new THREE.BufferAttribute(a, 3)); return out;
}
// the four sides: from, to (along the side), where the side is, whether it runs along x
const SIDES = [[-FX, FX, -FZ, true], [-FX, FX, FZ, true], [-FZ, FZ, -FX, false], [-FZ, FZ, FX, false]];
const CORNERS = [-FX, FX].flatMap(x => [-FZ, FZ].map(z => [x, z]));
const box = (w, h, d, x, y, z) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); return g; };
const rand = (sd) => () => (sd = (sd * 9301 + 49297) % 233280) / 233280;

const FENCES = {
  // a white picket fence: pointed pickets on two rails, the corners a thicker post
  a(add) {
    const rnd = rand(3), white = '#f7f2e6';
    for (const [x0, x1, fixed, along] of SIDES) {
      for (let at = x0; at <= x1 + 1e-6; at += 0.17) {
        const x = along ? at : fixed, z = along ? fixed : at, h = 0.3 + rnd() * 0.03, k = 0.93 + rnd() * 0.07;
        add(box(along ? 0.075 : 0.045, h, along ? 0.045 : 0.075, x, h / 2, z), white, k);
        const t = new THREE.ConeGeometry(0.053, 0.07, 4); t.rotateY(Math.PI / 4); if (!along) t.rotateY(Math.PI / 2); t.scale(along ? 1 : 0.6, 1, along ? 0.6 : 1); t.translate(x, h + 0.035, z); add(t, white, k);
      }
      const len = x1 - x0, mid = (x0 + x1) / 2, off = fixed + 0.03 * Math.sign(fixed);
      for (const y of [0.09, 0.22]) add(box(along ? len : 0.035, 0.045, along ? 0.035 : len, along ? mid : off, y, along ? off : mid), white, 0.9);
    }
    for (const [x, z] of CORNERS) {
      add(box(0.13, 0.4, 0.13, x, 0.2, z), white, 0.97);
      const c = new THREE.ConeGeometry(0.1, 0.1, 4); c.rotateY(Math.PI / 4); c.translate(x, 0.45, z); add(c, white, 0.97);
    }
  },
  // a low wall of grey-beige blocks: a course of blocks, capstones over their seams, square posts
  b(add) {
    const rnd = rand(5), stone = '#c3baaa';
    const course = (x0, x1, fixed, along, y, h, d, len, shift) => {
      for (let a = x0 - shift; a < x1; a += len) {
        const from = Math.max(x0, a), to = Math.min(x1, a + len) - 0.028; if (to - from < 0.08) continue;
        const mid = (from + to) / 2, l = to - from, tall = h * (0.94 + rnd() * 0.12);
        add(box(along ? l : d, tall, along ? d : l, along ? mid : fixed, y + tall / 2, along ? fixed : mid), stone, 0.84 + rnd() * 0.26);
      }
    };
    for (const [x0, x1, fixed, along] of SIDES) {
      course(x0, x1, fixed, along, 0, 0.13, 0.15, 0.46, 0);
      course(x0, x1, fixed, along, 0.135, 0.085, 0.19, 0.46, 0.23);
      for (let i = 1, n = Math.round((x1 - x0) / 2.4); i < n; i++) {
        const at = x0 + (x1 - x0) * i / n, x = along ? at : fixed, z = along ? fixed : at;
        add(box(0.22, 0.27, 0.22, x, 0.135, z), stone, 0.95); add(box(0.26, 0.06, 0.26, x, 0.3, z), stone, 1.14);
      }
    }
    for (const [x, z] of CORNERS) { add(box(0.29, 0.34, 0.29, x, 0.17, z), stone, 0.95); add(box(0.34, 0.08, 0.34, x, 0.38, z), stone, 1.14); }
  },
  // a wattle fence: brown pegs with rods woven in and out between them
  c(add) {
    const rnd = rand(7), peg = '#a06a2e', knob = '#e0ad62', rods = ['#c98f45', '#b47a35', '#d29d50'];
    const stake = (x, z, r, h) => {
      const p = new THREE.CylinderGeometry(r * 0.9, r, h, 7); p.translate(x, h / 2, z); add(p, peg, 0.92 + rnd() * 0.16);
      const k = new THREE.SphereGeometry(r * 1.12, 7, 4, 0, Math.PI * 2, 0, Math.PI / 2); k.translate(x, h, z); add(k, knob, 1);
    };
    for (const [x0, x1, fixed, along] of SIDES) {
      const n = Math.round((x1 - x0) / 0.4), step = (x1 - x0) / n;
      for (let i = 1; i < n; i++) { const at = x0 + i * step; stake(along ? at : fixed, along ? fixed : at, 0.04, 0.29 + rnd() * 0.04); }
      rods.forEach((colour, j) => {
        const pts = [], m = n * 4;
        for (let i = 0; i <= m; i++) {
          const at = x0 + (x1 - x0) * i / m, weave = 0.038 * Math.sin(Math.PI * (i / 4 + j));
          pts.push(new THREE.Vector3(along ? at : fixed + weave, 0.065 + j * 0.075 + 0.008 * Math.sin(i * 1.7 + j), along ? fixed + weave : at));
        }
        add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), m, 0.036, 5), colour, 1);
      });
    }
    for (const [x, z] of CORNERS) stake(x, z, 0.09, 0.4);
  },
};

// ---------- the whole ring ----------
export async function createScenery({ ramp, outlineOf, pitch }) {
  const textures = {};
  await Promise.all(Object.keys(DECOR).map(async (k) => {
    const t = await new THREE.TextureLoader().loadAsync(`assets/arena/decor-${k}.webp`);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; textures[k] = t;
  }));
  const fenceMat = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: ramp });
  const root = new THREE.Group(), themes = {};
  for (const key of Object.keys(DECOR)) {
    const mat = new THREE.MeshBasicMaterial({ map: textures[key], color: new THREE.Color(1.1, 1.1, 1.1), transparent: true, alphaTest: 0.08 });
    const decor = buildDecor(key, mat, pitch), geos = [];
    FENCES[key]((g, colour, k) => geos.push(tinted(g, colour, k)));
    const fence = new THREE.Mesh(mergeGeometries(geos, false), fenceMat); fence.castShadow = fence.receiveShadow = true;
    for (const g of geos) g.dispose();
    const ring = new THREE.Group(); ring.add(fence, outlineOf(fence, 0.008), decor.root); ring.visible = false; root.add(ring);
    themes[key] = { ring, sails: decor.sails };
  }
  let worn = 'a'; themes[worn].ring.visible = true;
  return {
    root,
    // shows a theme's ring; what the last one held on the GPU is freed (three.js uploads it again if it comes back)
    dress(key) {
      if (key === worn) return;
      const old = themes[worn]; old.ring.visible = false;
      old.ring.traverse(o => { if (o.isMesh) o.geometry.dispose(); });
      textures[worn].dispose();
      worn = key; themes[worn].ring.visible = true;
    },
    spin(now) { const s = themes[worn].sails; if (s) s.rotation.z = now * 0.6; },
  };
}
