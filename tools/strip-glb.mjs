// Strips a .glb: keeps only the named animation clips (or none) and drops the data nothing uses any more.
// node tools/strip-glb.mjs in.glb out.glb [Clip,Clip,...|-]
import { readFileSync, writeFileSync } from 'node:fs';

const [, , inp, out, keepArg = '-'] = process.argv;
const keep = keepArg === '-' ? new Set() : new Set(keepArg.split(','));
const buf = readFileSync(inp);
const jsonLen = buf.readUInt32LE(12), json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
const binStart = 20 + jsonLen + 8, binLen = buf.readUInt32LE(20 + jsonLen), bin = buf.subarray(binStart, binStart + binLen);

json.animations = (json.animations || []).filter(a => keep.has(a.name));
if (!json.animations.length) delete json.animations;

// accessors still referenced
const used = new Set();
const mark = (i) => { if (i !== undefined) used.add(i); };
for (const m of json.meshes || []) for (const p of m.primitives) { for (const a of Object.values(p.attributes)) mark(a); mark(p.indices); for (const t of p.targets || []) for (const a of Object.values(t)) mark(a); }
for (const s of json.skins || []) mark(s.inverseBindMatrices);
for (const a of json.animations || []) for (const s of a.samplers) { mark(s.input); mark(s.output); }
const views = new Set(); for (const i of used) views.add(json.accessors[i].bufferView);
for (const im of json.images || []) if (im.bufferView !== undefined) views.add(im.bufferView);

// rebuild the binary with only the kept views, 4-byte aligned
const viewMap = new Map(), parts = []; let off = 0;
json.bufferViews.forEach((v, i) => {
  if (!views.has(i)) return;
  const pad = (4 - (off % 4)) % 4; if (pad) { parts.push(Buffer.alloc(pad)); off += pad; }
  const bytes = bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength);
  viewMap.set(i, { ...v, buffer: 0, byteOffset: off }); parts.push(bytes); off += bytes.length;
});
const newViews = [], viewIdx = new Map(); for (const [i, v] of viewMap) { viewIdx.set(i, newViews.length); newViews.push(v); }
const accIdx = new Map(), newAcc = [];
json.accessors.forEach((a, i) => { if (used.has(i)) { accIdx.set(i, newAcc.length); newAcc.push({ ...a, bufferView: viewIdx.get(a.bufferView) }); } });
const ra = (i) => (i === undefined ? undefined : accIdx.get(i));
for (const m of json.meshes || []) for (const p of m.primitives) { for (const k of Object.keys(p.attributes)) p.attributes[k] = ra(p.attributes[k]); if (p.indices !== undefined) p.indices = ra(p.indices); for (const t of p.targets || []) for (const k of Object.keys(t)) t[k] = ra(t[k]); }
for (const s of json.skins || []) if (s.inverseBindMatrices !== undefined) s.inverseBindMatrices = ra(s.inverseBindMatrices);
for (const a of json.animations || []) for (const s of a.samplers) { s.input = ra(s.input); s.output = ra(s.output); }
for (const im of json.images || []) if (im.bufferView !== undefined) im.bufferView = viewIdx.get(im.bufferView);
json.accessors = newAcc; json.bufferViews = newViews;
const newBin = Buffer.concat(parts); const binPad = (4 - (newBin.length % 4)) % 4;
json.buffers = [{ byteLength: newBin.length + binPad }];
let js = Buffer.from(JSON.stringify(json), 'utf8'); const jsPad = (4 - (js.length % 4)) % 4; js = Buffer.concat([js, Buffer.alloc(jsPad, 0x20)]);
const total = 12 + 8 + js.length + 8 + newBin.length + binPad;
const head = Buffer.alloc(12); head.write('glTF', 0); head.writeUInt32LE(2, 4); head.writeUInt32LE(total, 8);
const jh = Buffer.alloc(8); jh.writeUInt32LE(js.length, 0); jh.write('JSON', 4);
const bh = Buffer.alloc(8); bh.writeUInt32LE(newBin.length + binPad, 0); bh.write('BIN\0', 4);
writeFileSync(out, Buffer.concat([head, jh, js, bh, newBin, Buffer.alloc(binPad)]));
console.log(out, (total / 1024).toFixed(0) + ' KB', 'clips:', (json.animations || []).map(a => a.name).join(',') || '-');
