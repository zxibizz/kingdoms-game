import * as THREE from 'three';

export const ARCHER_SIZE = 2.72;
const STEPS = [1, 0, 2, 0];

// Rows face the camera, then turn clockwise on the board to face away.
// Columns: ready, two steps, aim, release. All feet align at pixel 121.
export async function archerArt() {
  const blue = await new THREE.TextureLoader().loadAsync('assets/chars/archer.webp');
  const canvas = document.createElement('canvas');
  canvas.width = blue.image.width; canvas.height = blue.image.height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(blue.image, 0, 0);
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height), p = image.data;
  for (let i = 0; i < p.length; i += 4) {
    const r = p[i], g = p[i + 1], b = p[i + 2];
    // Red hood and sash, preserving the copper braid and leather.
    if (g > b * 1.35 && g > r * 0.84 && g > 25) {
      p[i] = g * 1.35; p[i + 1] = g * 0.36; p[i + 2] = g * 0.25;
    } else if (b > r * 1.4 && b > g * 1.22) {
      p[i] = b; p[i + 1] = g * 0.58; p[i + 2] = r;
    }
  }
  ctx.putImageData(image, 0, 0);
  const maps = [blue, new THREE.CanvasTexture(canvas)];
  for (const map of maps) map.colorSpace = THREE.SRGBColorSpace;
  return team => {
    // Clones share the GPU image; only the UV transform is per actor.
    const map = maps[team].clone();
    const mat = new THREE.SpriteMaterial({ map, alphaTest: 0.22, transparent: false });
    mat.emissive = new THREE.Color(0);
    mat.onBeforeCompile = shader => {
      // Clear the raised bridge lip at the end of the ramp. Only bias depth,
      // keeping the foot pixel on the unit's projected ground position.
      shader.vertexShader = shader.vertexShader.replace('#include <logdepthbuf_vertex>',
        'vec4 nearer = projectionMatrix * (mvPosition + vec4(0.,0.,0.48,0.)); gl_Position.z = nearer.z * gl_Position.w / nearer.w;\n#include <logdepthbuf_vertex>');
      shader.uniforms.flash = { value: mat.emissive };
      shader.fragmentShader = 'uniform vec3 flash;\n' + shader.fragmentShader.replace(
        '#include <opaque_fragment>', 'outgoingLight += flash;\n#include <opaque_fragment>');
    };
    const body = new THREE.Sprite(mat);
    body.center.set(0.5, 7 / 128);
    body.scale.setScalar(ARCHER_SIZE);
    const model = new THREE.Group();
    model.add(body);
    setFrame(body, team ? 0 : Math.PI, 0);
    return { model, body };
  };
}

function setFrame(body, angle, frame) {
  const dir = Math.round(angle * 4 / Math.PI) & 7;
  const mirror = dir > 4;
  const map = body.material.map;
  map.repeat.set(mirror ? -0.2 : 0.2, 0.2);
  map.offset.set((frame + Number(mirror)) / 5, (4 - Math.min(dir, 8 - dir)) / 5);
}

export function animateArcher(e, u, dt) {
  if (u.stun > 0) return;
  if (u.atkT !== e.atkT) e.attacking = 0.15;
  e.atkT = u.atkT;
  const walking = u.state === 'move' && e.lastSp > 0.05;
  const aim = u.state === 'attack' && u.cd <= Math.min(0.36, (u.rateNow || u.rate) * 0.5);
  if (walking) e.stride = (e.stride + dt * e.lastSp * 1.6) % 1;
  const step = Math.floor(e.stride * 4);
  const frame = e.attacking > 0 ? 4 : aim ? 3 : walking ? STEPS[step] : 0;
  setFrame(e.body, e.rface, frame);
  e.body.position.y = walking ? 0.09 * Math.abs(Math.sin(2 * Math.PI * e.stride)) : 0;
  e.attacking = Math.max(0, e.attacking - dt);
}
