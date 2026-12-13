// The drawn units: one atlas per unit (tools/sprite-atlas.py) with a row per screen direction and a column per frame.
// No imports: view.js passes three.js in, and sketch/sprites.html draws the same frames on a 2D canvas.

export const LAYOUT = { cell: 128, cols: 16, rows: 8, foot: 121, stand: [0, 2], walk: [2, 8], attack: [10, 6] };   // [first column, count]

// size: the cell's side in world units before the unit's scale; top: the health bar's height, before the same scale;
// release: the column of the shot or the blow; stride: walk cycles per world unit; idle: seconds per standing cycle
// Flying units: hover is the seconds per cycle of the walking columns while it stands in the air (they sway), lift the
// height of the cell's foot row above the ground before the unit's size. veil: the figure fades while it is unseen.
export const SPRITES = {
  archer: { size: 3, top: 4.15, release: 13, stride: 1.6, idle: 1.2 },
  knight: { size: 3.27, top: 4.48, release: 13, stride: 1.75, idle: 1.2 },
  brute: { size: 2.88, top: 4.27, release: 13, stride: 1.68, idle: 1.5 },
  gang: { size: 3.41, top: 4.07, release: 13, stride: 2.12, idle: 1.0 },
  servant: { size: 3.40, top: 3.99, release: 13, stride: 2.34, idle: 1.0 },
  shield: { size: 3.21, top: 4.49, release: 13, stride: 1.61, idle: 1.4 },
  axe: { size: 3.01, top: 4.27, release: 13, stride: 1.75, idle: 1.2 },
  battlemage: { size: 3.00, top: 4.15, release: 13, stride: 1.90, idle: 1.2 },
  mender: { size: 3.00, top: 4.15, release: 13, stride: 2.12, idle: 1.4 },
  prowler: { size: 3.00, top: 4.19, release: 13, stride: 2.04, idle: 1.0, veil: true },
  marksman: { size: 3.00, top: 4.15, release: 13, stride: 1.84, idle: 1.4 },
  lich: { size: 3.10, top: 4.50, release: 13, stride: 1.75, idle: 1.5 },
  revenant: { size: 3.15, top: 4.31, release: 13, stride: 1.81, idle: 1.3 },
  sieger: { size: 2.70, top: 3.88, release: 13, stride: 1.51, idle: 1.5 },
  cloudmage: { size: 3.60, top: 4.98, release: 13, stride: 1.20, idle: 1.2, hover: 1.1, lift: 0.8 },
};

export const atlasUrl = card => `assets/chars/${card}.webp`;
// ?units=3d: every unit as a 3D model; ?<card>=3d: that one
export const spriteCards = query => query.get('units') === '3d' ? [] : Object.keys(SPRITES).filter(c => query.get(c) !== '3d');

// Blue is the team colour of every unit: the second side sees it red, everything else stays. The preview page repaints
// the atlas with recolor(); the arena does the same in the shader (RED_TEAM), so a unit has one texture for both sides.
export function recolor(image) {
  const canvas = document.createElement('canvas');
  canvas.width = image.width; canvas.height = image.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height), p = data.data;
  for (let i = 0; i < p.length; i += 4) {
    const r = p[i], g = p[i + 1], b = p[i + 2];
    if (b <= r || b <= g) continue;
    const min = Math.min(r, g), d = b - min;
    if (d < b * 0.35) continue;                        // greys and dark outlines
    const hue = 240 + 60 * (r - g) / d;
    if (hue < 200 || hue > 250) continue;
    p[i] = b; p[i + 1] = min; p[i + 2] = min;          // the same lightness and saturation, hue 0
  }
  ctx.putImageData(data, 0, 0);
  return canvas;
}

const RED_TEAM = `
vec3 toSrgb(vec3 c) { return mix(1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, c * 12.92, vec3(lessThanEqual(c, vec3(0.0031308)))); }
vec3 toLinear(vec3 c) { return mix(pow((c + 0.055) / 1.055, vec3(2.4)), c / 12.92, vec3(lessThanEqual(c, vec3(0.04045)))); }
vec3 redTeam(vec3 linear) {
  vec3 c = toSrgb(linear);
  if (c.b <= c.r || c.b <= c.g) return linear;
  float low = min(c.r, c.g), d = c.b - low;
  if (d < c.b * 0.35) return linear;
  float hue = 240.0 + 60.0 * (c.r - c.g) / d;
  if (hue < 200.0 || hue > 250.0) return linear;
  return toLinear(vec3(c.b, low, low));
}
`;

// The atlas row for a facing angle (0: down the screen, π/2: right). `prev` holds on a little past the border, so a
// unit walking between two directions does not flicker.
export function rowOf(angle, prev = null) {
  const a = angle * 4 / Math.PI;
  if (prev !== null) {
    const d = a - prev;
    if (Math.abs(d - 8 * Math.round(d / 8)) < 0.62) return prev;
  }
  return Math.round(a) & 7;
}

// The column for a unit's state: after the shot, then aiming up to it, then walking, else standing.
// anim: { attacking, after (seconds left and in all after the shot), stride (0..1), clock (seconds) }
export function columnOf(spec, anim, { aim, walking }) {
  const [a0, an] = LAYOUT.attack, step = (k, n) => Math.min(n - 1, Math.max(0, Math.floor(k * n)));
  if (anim.attacking > 0) return spec.release + step(1 - anim.attacking / anim.after, a0 + an - spec.release);
  if (aim !== null) return a0 + step(aim, spec.release - a0);
  if (walking || spec.hover) return LAYOUT.walk[0] + step(anim.stride, LAYOUT.walk[1]);
  return LAYOUT.stand[0] + Math.floor(anim.clock / spec.idle * LAYOUT.stand[1]) % LAYOUT.stand[1];
}

// the frame is a uniform of the unit's own material: the textures are shared, so the atlas goes to the GPU once
function setFrame(body, row, col) {
  body.material.userData.frame.set(col / LAYOUT.cols, (LAYOUT.rows - 1 - row) / LAYOUT.rows);
}

async function unitArt(THREE, card) {
  const spec = SPRITES[card];
  const map = await new THREE.TextureLoader().loadAsync(atlasUrl(card));
  map.colorSpace = THREE.SRGBColorSpace; map.repeat.set(1 / LAYOUT.cols, 1 / LAYOUT.rows);
  map.generateMipmaps = false; map.minFilter = THREE.LinearFilter;   // a cell is drawn near its own size: no mipmaps, a quarter less memory
  return team => {
    const mat = new THREE.SpriteMaterial({ map, alphaTest: 0.22, transparent: !!spec.veil });
    mat.emissive = new THREE.Color(0);
    mat.userData.frame = new THREE.Vector2();
    mat.onBeforeCompile = shader => {
      // Clear the raised bridge lip at the end of the ramp. Only bias depth,
      // keeping the foot pixel on the unit's projected ground position.
      shader.vertexShader = shader.vertexShader.replace('#include <logdepthbuf_vertex>',
        'vec4 nearer = projectionMatrix * (mvPosition + vec4(0.,0.,0.48,0.)); gl_Position.z = nearer.z * gl_Position.w / nearer.w;\n#include <logdepthbuf_vertex>');
      shader.uniforms.flash = { value: mat.emissive };
      shader.uniforms.frame = { value: mat.userData.frame };
      shader.vertexShader = 'uniform vec2 frame;\n' + shader.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv += frame;');
      shader.uniforms.red = { value: team };
      shader.fragmentShader = 'uniform vec3 flash;\nuniform float red;\n' + RED_TEAM + shader.fragmentShader
        .replace('#include <map_fragment>', 'vec4 texel = texture2D(map, vMapUv);\nif (red > 0.5) texel.rgb = redTeam(texel.rgb);\ndiffuseColor *= texel;')
        .replace('#include <opaque_fragment>', 'outgoingLight += flash;\n#include <opaque_fragment>');
    };
    const body = new THREE.Sprite(mat);
    body.center.set(0.5, (LAYOUT.cell - LAYOUT.foot) / LAYOUT.cell);
    body.scale.setScalar(spec.size);
    const model = new THREE.Group();
    model.add(body);
    return { model, body };
  };
}

// card → make(team) for every atlas that loaded; a unit without one stays a 3D model
export async function loadSprites(THREE, cards) {
  const made = {};
  await Promise.all(cards.map(async card => {
    try { made[card] = await unitArt(THREE, card); }
    catch (err) { console.warn(`No atlas for ${card}, using 3D`, err); }
  }));
  return made;
}

// 0: standing, 1: fallen (the death, and a unit that is down before it rises)
export function fallSprite(e, k) {
  e.body.material.rotation = k * 1.4;
  e.body.scale.y = e.sprite.size * (1 - k * 0.45);
}

// a new or reused figure, standing and facing `angle`
export function resetSprite(e, angle) {
  Object.assign(e, { row: rowOf(angle), stride: e.sprite.hover ? Math.random() : 0, clock: Math.random() * e.sprite.idle, attacking: 0, after: 0 });
  fallSprite(e, 0);
  e.body.material.opacity = 1;
  setFrame(e.body, e.row, e.sprite.hover ? LAYOUT.walk[0] : LAYOUT.stand[0]);
}

export function animateSprite(e, u, dt) {
  if (u.stun > 0) return;
  const spec = e.sprite, rate = u.rateNow || u.rate, lead = Math.min(0.36, rate * 0.5);
  if (u.atkT !== e.atkT || u.pulseT !== e.pulseT) e.attacking = e.after = Math.min(0.3, rate * 0.4);   // a shot, a blow or the mender's pulse
  e.atkT = u.atkT; e.pulseT = u.pulseT;
  const walking = u.state === 'move' && e.lastSp > 0.05;
  if (walking) e.stride = (e.stride + dt * e.lastSp * spec.stride) % 1;
  else if (spec.hover) e.stride = (e.stride + dt / spec.hover) % 1;
  e.clock += dt;
  const aim = u.state === 'attack' && u.cd <= lead ? 1 - u.cd / lead : null;
  e.row = rowOf(e.rface, e.row);
  setFrame(e.body, e.row, columnOf(spec, e, { aim, walking }));
  e.attacking = Math.max(0, e.attacking - dt);
}
