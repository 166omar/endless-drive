// Turns a downloaded car model into a phone-sized, badge-free .glb for Endless Drive.
//   node carbuild.mjs config.json
// Needs: npm i @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer sharp
//
// What it does, in order:
//   1. bakes every part into one space: metres, centred, wheels on y = 0, nose toward +z
//   2. removes badges (whole materials, texture rectangles, boxes in space) and paints them out of textures
//   3. finds the four wheels and gives each its own node (wheel_fl, wheel_fr, wheel_rl, wheel_rr)
//   4. simplifies, with the paint treated carefully so it stays smooth
//   5. makes materials phone-friendly and merges look-alikes; one paint material called "Body"
//
// Config (all names are regular expressions tested against material names):
//   src, out            file paths
//   length              real car length in metres (the def's L)
//   nose                "+z" | "-z" | "+x" | "-x": where the nose points in the SOURCE file (after y-up)
//   paint               materials that take the car colour
//   glass               see-through window materials            lampGlass  clear lamp covers
//   drop                materials to delete outright (badges, plates, ground planes, drivers)
//   uvCuts              { "material": [[u0,v0,u1,v1], ...] } delete triangles textured from those rectangles
//   boxCuts             [["material or *", [x0,x1],[y0,y1],[z0,z1]], ...] delete triangles inside (metres, baked space)
//   texBlank            { "material": { "rects": [[x,y,w,h],...], "fill": [r,g,b] } } paint over texture areas (pixels)
//   tyre                materials of the tyres (used to find the wheels)
//   wheelParts          materials that belong to the wheels (rims, discs); the tyre is added automatically
//   wheelPad            extra reach beyond the tyre radius/width when collecting wheel parts (default 0.0)
//   latheTyre           true: replace the tyres with clean generated ones
//   copyWheels          "right" | "left": make the other side's wheels mirror copies of this side's
//   mirrorWheels        "left" | "right": flip the wheels on that side (when they show their inner face)
//   simplify            { "material": ratio | [ratio, error] | "sloppy:TRIS" }   default ratio via "*"
//   lift                materials to move out along their normals (metres) so paint cannot poke through: { "mat": 0.006 }
//   mat                 { "material": { color:[r,g,b,a], metal, rough, emissive:[r,g,b], alpha:"BLEND|OPAQUE|MASK" } }
//   texSize             max texture size (default 1024)
//   steering            { node: "regex on the source node path", mat: "regex on material", box: [x0,x1,y0,y1,z0,z1], isl: true }
//                       the steering wheel (rim, spokes, hub; not the column or stalks) becomes its own node "steering_wheel",
//                       which the game turns with the steering and uses to place the driver's-seat camera. A triangle is
//                       taken when it passes every test given (box = baked space, metres). isl: take whole connected pieces
//                       whose centre is in the box (max size 0.5 m) instead of single triangles.
//                       FIND="steer|volant" node carbuild.mjs cfg.json lists parts whose node path or material matches, with their boxes.
import fs from 'fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld, prune, dedup, quantize, textureCompress, compactPrimitive } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const cfg = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const rx = (v) => (v == null ? null : new RegExp(Array.isArray(v) ? v.map((s) => '(?:' + s + ')').join('|') : v));
const R = { paint: rx(cfg.paint), glass: rx(cfg.glass), lampGlass: rx(cfg.lampGlass), drop: rx(cfg.drop), tyre: rx(cfg.tyre), wheelParts: rx(cfg.wheelParts) };
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(cfg.src);
const root = doc.getRoot();
await doc.transform(weld());
const buffer = root.listBuffers()[0];

// ---- 1) bake ---------------------------------------------------------------------------------
const parts = []; // { mat, name, pos, nor, uv, idx }
const mul = (m, v, w) => [m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12] * w, m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13] * w, m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14] * w];
const scene = root.listScenes()[0];
const walk = (node, path = '') => {
  path += '/' + node.getName();
  const mesh = node.getMesh();
  if (mesh && !(cfg.dropNodes && rx(cfg.dropNodes).test(node.getName()))) {
    const M = node.getWorldMatrix();
    const det = M[0] * (M[5] * M[10] - M[6] * M[9]) - M[4] * (M[1] * M[10] - M[2] * M[9]) + M[8] * (M[1] * M[6] - M[2] * M[5]);
    for (const p of mesh.listPrimitives()) {
      const mat = p.getMaterial();
      if (!mat || p.getMode() !== 4) continue;
      if (R.drop && R.drop.test(mat.getName())) continue;
      const P = p.getAttribute('POSITION'), N = p.getAttribute('NORMAL'), U = p.getAttribute('TEXCOORD_0');
      const n = P.getCount();
      const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = U ? new Float32Array(n * 2) : null;
      for (let i = 0; i < n; i++) {
        const a = mul(M, P.getElement(i, []), 1); pos.set(a, i * 3);
        if (N) { const b = mul(M, N.getElement(i, []), 0); const l = Math.hypot(...b) || 1; nor.set([b[0] / l, b[1] / l, b[2] / l], i * 3); }
        if (U) uv.set(U.getElement(i, []), i * 2);
      }
      let idx = p.getIndices() ? new Uint32Array(p.getIndices().getArray()) : Uint32Array.from({ length: n }, (_, i) => i);
      if (det < 0) for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
      parts.push({ mat, name: mat.getName(), node: path, pos, nor, uv, idx, hasNor: !!N });
    }
  }
  node.listChildren().forEach((ch) => walk(ch, path));
};
scene.listChildren().forEach((ch) => walk(ch));
if (!parts.length) throw new Error('no meshes found');

// normalise: nose to +z, real length, centred, lowest point at y = 0
const noseRot = { '+z': 0, '-z': Math.PI, '+x': -Math.PI / 2, '-x': Math.PI / 2 }[cfg.nose || '+z'];
const cs = Math.cos(noseRot), sn = Math.sin(noseRot);
for (const p of parts) for (const arr of [p.pos, p.nor]) for (let i = 0; i < arr.length; i += 3) { const x = arr[i], z = arr[i + 2]; arr[i] = x * cs + z * sn; arr[i + 2] = -x * sn + z * cs; }
const bounds = (list) => { const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]; for (const p of list) for (let t = 0; t < p.idx.length; t++) { const i = p.idx[t] * 3; for (let k = 0; k < 3; k++) { const v = p.pos[i + k]; if (v < mn[k]) mn[k] = v; if (v > mx[k]) mx[k] = v; } } return { mn, mx }; };
{
  const b = bounds(parts), k = cfg.length / (b.mx[2] - b.mn[2]);
  const c = [(b.mn[0] + b.mx[0]) / 2, b.mn[1], (b.mn[2] + b.mx[2]) / 2];
  for (const p of parts) for (let i = 0; i < p.pos.length; i += 3) for (let j = 0; j < 3; j++) p.pos[i + j] = (p.pos[i + j] - c[j]) * k;
  const nb = bounds(parts);
  console.log('size after scaling (w h l):', (nb.mx[0] - nb.mn[0]).toFixed(2), (nb.mx[1] - nb.mn[1]).toFixed(2), (nb.mx[2] - nb.mn[2]).toFixed(2));
}
const triCentroid = (p, t) => { const c = [0, 0, 0]; for (let j = 0; j < 3; j++) { const i = p.idx[t + j] * 3; c[0] += p.pos[i] / 3; c[1] += p.pos[i + 1] / 3; c[2] += p.pos[i + 2] / 3; } return c; };
const filterTris = (p, keepFn) => { const keep = []; for (let t = 0; t < p.idx.length; t += 3) if (keepFn(t)) keep.push(p.idx[t], p.idx[t + 1], p.idx[t + 2]); const removed = (p.idx.length - keep.length) / 3; p.idx = new Uint32Array(keep); return removed; };

// ---- 2) badges -------------------------------------------------------------------------------
let cut = 0;
for (const [name, rects] of Object.entries(cfg.uvCuts || {})) for (const p of parts) {
  if (!new RegExp(name).test(p.name) || !p.uv) continue;
  cut += filterTris(p, (t) => { let u = 0, v = 0; for (let j = 0; j < 3; j++) { u += p.uv[p.idx[t + j] * 2] / 3; v += p.uv[p.idx[t + j] * 2 + 1] / 3; } u -= Math.floor(u); v -= Math.floor(v); return !rects.some(([a, b, c, d]) => u >= a && u <= c && v >= b && v <= d); });
}
for (const [name, xr, yr, zr] of cfg.boxCuts || []) for (const p of parts) {
  if (name !== '*' && !new RegExp(name).test(p.name)) continue;
  cut += filterTris(p, (t) => { const c = triCentroid(p, t); return !(c[0] >= xr[0] && c[0] <= xr[1] && c[1] >= yr[0] && c[1] <= yr[1] && c[2] >= zr[0] && c[2] <= zr[1]); });
}
// Connected pieces ("islands") of a part, joined wherever vertices share a position. A badge modelled in 3D
// is its own small island, so it can be found by where it sits and removed whole.
const islandsOf = (p) => {
  const n = p.pos.length / 3, par = new Int32Array(n).map((_, i) => i), seen = new Map();
  const f = (a) => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
  for (let i = 0; i < n; i++) { const k = Math.round(p.pos[i * 3] * 2000) + ',' + Math.round(p.pos[i * 3 + 1] * 2000) + ',' + Math.round(p.pos[i * 3 + 2] * 2000); if (seen.has(k)) par[f(i)] = f(seen.get(k)); else seen.set(k, i); }
  for (let t = 0; t < p.idx.length; t += 3) { par[f(p.idx[t])] = f(p.idx[t + 1]); par[f(p.idx[t])] = f(p.idx[t + 2]); }
  const isl = new Map();
  for (let t = 0; t < p.idx.length; t += 3) {
    const r = f(p.idx[t]); let o = isl.get(r); if (!o) isl.set(r, (o = { tris: [], mn: [1e9, 1e9, 1e9], mx: [-1e9, -1e9, -1e9] }));
    o.tris.push(t);
    for (let j = 0; j < 3; j++) { const i = p.idx[t + j] * 3; for (let k = 0; k < 3; k++) { const v = p.pos[i + k]; if (v < o.mn[k]) o.mn[k] = v; if (v > o.mx[k]) o.mx[k] = v; } }
  }
  return [...isl.values()].map((o) => ({ ...o, c: o.mn.map((v, k) => (v + o.mx[k]) / 2), s: o.mx.map((v, k) => v - o.mn[k]) }));
};
// ISLANDS="x0,x1,y0,y1,z0,z1[,maxSize]" lists the small pieces inside a box and stops (used to write islandCuts)
if (process.env.ISLANDS) {
  const [x0, x1, y0, y1, z0, z1, maxS = 0.5] = process.env.ISLANDS.split(',').map(Number);
  for (const p of parts) for (const o of islandsOf(p)) if (o.c[0] >= x0 && o.c[0] <= x1 && o.c[1] >= y0 && o.c[1] <= y1 && o.c[2] >= z0 && o.c[2] <= z1 && Math.max(...o.s) <= maxS)
    console.log(p.name.padEnd(26), String(o.tris.length).padStart(5), 'c', o.c.map((v) => v.toFixed(3)).join(' '), ' s', o.s.map((v) => v.toFixed(3)).join(' '));
  process.exit(0);
}
// islandCuts: [["material", x, y, z, reach?, maxSize?]] removes whole islands whose centre is within reach (default 0.03 m)
for (const [name, x, y, z, reach = 0.03, maxS = 0.6] of cfg.islandCuts || []) for (const p of parts) {
  if (name !== '*' && !new RegExp(name).test(p.name)) continue;
  const kill = new Set();
  for (const o of islandsOf(p)) if (Math.hypot(o.c[0] - x, o.c[1] - y, o.c[2] - z) <= reach && Math.max(...o.s) <= maxS) for (const t of o.tris) kill.add(t);
  if (kill.size) cut += filterTris(p, (t) => !kill.has(t));
}
if (cut) console.log('badge triangles removed:', cut);
for (const [name, o] of Object.entries(cfg.texBlank || {})) {
  const m = root.listMaterials().find((x) => new RegExp(name).test(x.getName()));
  const tex = m && (o.slot === 'emissive' ? m.getEmissiveTexture() : m.getBaseColorTexture());
  if (!tex) { console.log('texBlank: no texture on', name); continue; }
  const [r, g, b] = o.fill || [14, 14, 14];
  const overlays = o.rects.map(([x, y, w, h, f]) => ({ input: { create: { width: w, height: h, channels: 4, background: { r: f ? f[0] : r, g: f ? f[1] : g, b: f ? f[2] : b, alpha: 1 } } }, left: x, top: y })); // a rect may carry its own [r,g,b] as a 5th item
  tex.setImage(await sharp(Buffer.from(tex.getImage())).composite(overlays).png().toBuffer()).setMimeType('image/png');
}

// ---- 3) wheels -------------------------------------------------------------------------------
const WHEELS = ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr']; // +x is the car's left when the nose is +z
const wheelInfo = [];
if (R.tyre) {
  const tyres = parts.filter((p) => R.tyre.test(p.name));
  if (!tyres.length) throw new Error('tyre material not found: ' + cfg.tyre);
  const tb = bounds(tyres), zMid = (tb.mn[2] + tb.mx[2]) / 2;
  for (const [front, left] of [[1, 1], [1, 0], [0, 1], [0, 0]]) {
    const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
    for (const p of tyres) for (let t = 0; t < p.idx.length; t += 3) { const c = triCentroid(p, t); if ((c[0] > 0) != !!left || (c[2] > zMid) != !!front) continue; for (let j = 0; j < 3; j++) { const i = p.idx[t + j] * 3; for (let k = 0; k < 3; k++) { const v = p.pos[i + k]; if (v < mn[k]) mn[k] = v; if (v > mx[k]) mx[k] = v; } } }
    wheelInfo.push({ c: [(mn[0] + mx[0]) / 2, (mn[1] + mx[1]) / 2, (mn[2] + mx[2]) / 2], r: Math.max(mx[1] - mn[1], mx[2] - mn[2]) / 2, x0: mn[0], x1: mx[0] });
  }
  console.log('wheels:', wheelInfo.map((w, i) => `${WHEELS[i].slice(6)} r=${w.r.toFixed(3)} at x=${w.c[0].toFixed(2)} y=${w.c[1].toFixed(2)} z=${w.c[2].toFixed(2)} w=${(w.x1 - w.x0).toFixed(2)}`).join(' | '));
}
const pad = cfg.wheelPad || 0;
const wheelOf = (p, t) => {
  const isTyre = R.tyre.test(p.name);
  if (!isTyre && !(R.wheelParts && R.wheelParts.test(p.name))) return -1;
  const c = triCentroid(p, t);
  for (let w = 0; w < 4; w++) { const W = wheelInfo[w]; if (c[0] < W.x0 - pad - 0.02 || c[0] > W.x1 + pad + 0.02) continue; if (Math.hypot(c[1] - W.c[1], c[2] - W.c[2]) <= W.r + pad + (isTyre ? 0.02 : 0)) return w; }
  return -1;
};
if (process.env.FIND) {
  const re = new RegExp(process.env.FIND, 'i');
  for (const p of parts) if (re.test(p.node) || re.test(p.name)) { const b = bounds([p]); console.log(String(p.idx.length / 3).padStart(7), p.name.padEnd(22), p.node.slice(-60).padEnd(60), 'c', b.mn.map((v, k) => ((v + b.mx[k]) / 2).toFixed(2)).join(' '), ' s', b.mn.map((v, k) => (b.mx[k] - v).toFixed(2)).join(' ')); }
  process.exit(0);
}
// steering wheel: which triangles of a part belong to it
const ST = cfg.steering ? { node: rx(cfg.steering.node), mat: rx(cfg.steering.mat), box: cfg.steering.box, isl: cfg.steering.isl } : null;
const inBox6 = (c, b) => c[0] >= b[0] && c[0] <= b[1] && c[1] >= b[2] && c[1] <= b[3] && c[2] >= b[4] && c[2] <= b[5];
const steerSet = (p) => {
  if (!ST || (ST.node && !ST.node.test(p.node)) || (ST.mat && !ST.mat.test(p.name))) return null;
  if (!ST.box) return ST.node || ST.mat ? 'all' : null;
  const set = new Set();
  if (ST.isl) { for (const o of islandsOf(p)) if (inBox6(o.c, ST.box) && Math.max(...o.s) <= 0.5) for (const t of o.tris) set.add(t); }
  else for (let t = 0; t < p.idx.length; t += 3) if (inBox6(triCentroid(p, t), ST.box)) set.add(t);
  return set;
};
// groups[0] = body, groups[1..4] = wheels, groups[5] = steering wheel; each: Map(materialName -> part)
const groups = [new Map(), new Map(), new Map(), new Map(), new Map(), new Map()];
let steerTris = 0;
for (const p of parts) {
  const lists = [[], [], [], [], [], []], st = steerSet(p);
  for (let t = 0; t < p.idx.length; t += 3) { const g = st && (st === 'all' || st.has(t)) ? 5 : wheelInfo.length ? wheelOf(p, t) + 1 : 0; if (g === 5) steerTris++; lists[g].push(p.idx[t], p.idx[t + 1], p.idx[t + 2]); }
  lists.forEach((l, g) => { if (!l.length) return; const q = { ...p, idx: new Uint32Array(l) }; const k = p.name; if (!groups[g].has(k)) groups[g].set(k, []); groups[g].get(k).push(q); });
}

// mirrorWheels: "left" | "right": some models copy a wheel to the other side without mirroring it, so one
// side shows the wheel's inner face. This flips those wheels about their own centre.
if (cfg.mirrorWheels) for (const w of cfg.mirrorWheels === 'left' ? [0, 2] : [1, 3]) {
  const cx = wheelInfo[w].c[0];
  for (const [k, list] of groups[w + 1]) groups[w + 1].set(k, list.map((q) => {
    const pos = new Float32Array(q.pos), nor = new Float32Array(q.nor), idx = new Uint32Array(q.idx);
    for (let i = 0; i < pos.length; i += 3) { pos[i] = 2 * cx - pos[i]; nor[i] = -nor[i]; }
    for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
    return { ...q, pos, nor, idx };
  }));
}

// copyWheels: "right" | "left": rebuild the other side's wheels as mirror images of this side's
// (for models whose wheels on one side are shaded inside-out).
if (cfg.copyWheels) for (const [from, to] of cfg.copyWheels === 'right' ? [[1, 0], [3, 2]] : [[0, 1], [2, 3]]) {
  const m = new Map();
  for (const [k, list] of groups[from + 1]) m.set(k, list.map((q) => {
    const pos = new Float32Array(q.pos), nor = new Float32Array(q.nor), idx = new Uint32Array(q.idx);
    for (let i = 0; i < pos.length; i += 3) { pos[i] = -pos[i]; nor[i] = -nor[i]; }
    for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
    return { ...q, pos, nor, idx };
  }));
  groups[to + 1] = m;
  const W = wheelInfo[from];
  wheelInfo[to] = { c: [-W.c[0], W.c[1], W.c[2]], r: W.r, x0: -W.x1, x1: -W.x0 };
}

// ---- helpers: make a primitive from a part, lathe tyre, simplifiers ---------------------------
const acc = (type, arr) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buffer);
const makePrim = (list) => {
  // join the pieces that share a material
  let nV = 0, nI = 0; for (const q of list) { nV += q.pos.length / 3; nI += q.idx.length; }
  const pos = new Float32Array(nV * 3), nor = new Float32Array(nV * 3), anyUv = list.some((q) => q.uv), uv = anyUv ? new Float32Array(nV * 2) : null, idx = new Uint32Array(nI);
  let vo = 0, io2 = 0;
  for (const q of list) { pos.set(q.pos, vo * 3); nor.set(q.nor, vo * 3); if (uv && q.uv) uv.set(q.uv, vo * 2); for (let i = 0; i < q.idx.length; i++) idx[io2 + i] = q.idx[i] + vo; vo += q.pos.length / 3; io2 += q.idx.length; }
  const prim = doc.createPrimitive().setMaterial(list[0].mat).setAttribute('POSITION', acc('VEC3', pos)).setAttribute('NORMAL', acc('VEC3', nor)).setIndices(acc('SCALAR', idx));
  if (uv) prim.setAttribute('TEXCOORD_0', acc('VEC2', uv));
  compactPrimitive(prim);
  return prim;
};
const tris = (prim) => prim.getIndices().getCount() / 3;
const lathe = (W) => {
  // profile points [radius, across]: bead, sidewall, rounded shoulder, tread, and back
  const { r: Rr } = W, w = (W.x1 - W.x0) / 2, ri = Rr * (cfg.rimRatio || 0.7), h = Rr - ri;
  const prof = [[ri, -0.86 * w], [ri + 0.12 * h, -0.97 * w], [ri + 0.45 * h, -w], [Rr - 0.3 * h, -0.985 * w], [Rr - 0.1 * h, -0.93 * w], [Rr - 0.02 * h, -0.84 * w], [Rr, -0.7 * w], [Rr, 0.7 * w], [Rr - 0.02 * h, 0.84 * w], [Rr - 0.1 * h, 0.93 * w], [Rr - 0.3 * h, 0.985 * w], [ri + 0.45 * h, w], [ri + 0.12 * h, 0.97 * w], [ri, 0.86 * w]];
  const SEG = 40, P = prof.length, pos = [], nor = [], idx = [];
  for (let s = 0; s <= SEG; s++) { const a = (s / SEG) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a); for (let j = 0; j < P; j++) { const [r, x] = prof[j], a0 = prof[Math.max(0, j - 1)], a1 = prof[Math.min(P - 1, j + 1)]; let nr = a1[1] - a0[1], nx = -(a1[0] - a0[0]); const l = Math.hypot(nr, nx) || 1; nr /= l; nx /= l; pos.push(W.c[0] + x, W.c[1] + r * ca, W.c[2] + r * sa); nor.push(nx, nr * ca, nr * sa); } }
  for (let s = 0; s < SEG; s++) for (let j = 0; j < P - 1; j++) { const a = s * P + j, b = a + P; idx.push(a, b, a + 1, a + 1, b, b + 1); }
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), uv: null, idx: new Uint32Array(idx) };
};
const simplifyPrim = (prim, spec, isPaint) => {
  if (spec == null || spec === 1) return;
  const idx = prim.getIndices(), pos = new Float32Array(prim.getAttribute('POSITION').getArray()), src = new Uint32Array(idx.getArray());
  let out;
  if (typeof spec === 'string' && spec.startsWith('sloppy:')) [out] = MeshoptSimplifier.simplifySloppy(src, pos, 3, null, Math.min(src.length, +spec.slice(7) * 3), 0.05);
  else {
    const [ratio, err] = Array.isArray(spec) ? spec : [spec, isPaint ? 0.01 : 0.02];
    const target = Math.floor((src.length / 3) * ratio) * 3;
    const nw = isPaint ? 1.0 : 0.4;
    [out] = MeshoptSimplifier.simplifyWithAttributes(src, pos, 3, new Float32Array(prim.getAttribute('NORMAL').getArray()), 3, [nw, nw, nw], null, target, err);
  }
  idx.setArray(new Uint32Array(out));
  compactPrimitive(prim);
};
const specFor = (name) => { const s = cfg.simplify || {}; for (const [k, v] of Object.entries(s)) if (k !== '*' && new RegExp(k).test(name)) return v; return s['*']; };

// ---- 4) + 5) build the new scene -------------------------------------------------------------
for (const s of root.listScenes()) for (const n of s.listChildren()) s.removeChild(n);
for (const n of root.listNodes()) n.dispose();
for (const m of root.listMeshes()) m.dispose();
for (const a of root.listAnimations()) a.dispose();
for (const s of root.listSkins()) s.dispose();

// materials first, so look-alikes merge before primitives are made
const stdName = (m) => m.getName();
for (const m of root.listMaterials()) {
  const n = m.getName();
  for (const e of m.listExtensions()) if (/transmission|specular|volume|ior|sheen|iridescence/.test(e.extensionName)) m.setExtension(e.extensionName, null);
  const isPaint = R.paint && R.paint.test(n);
  if (!isPaint) for (const e of m.listExtensions()) if (/clearcoat/.test(e.extensionName)) m.setExtension(e.extensionName, null);
  if (isPaint) { m.setMetallicFactor(0.3).setRoughnessFactor(0.22).setAlphaMode('OPAQUE'); if (!cfg.keepPaintTexture) m.setBaseColorTexture(null); const c = cfg.paintColor || [0.6, 0.02, 0.03]; m.setBaseColorFactor([c[0], c[1], c[2], 1]); }
  else if (R.glass && R.glass.test(n)) m.setAlphaMode('BLEND').setBaseColorFactor([0.03, 0.04, 0.05, 0.55]).setMetallicFactor(0).setRoughnessFactor(0.06).setBaseColorTexture(null).setDoubleSided(false);
  else if (R.lampGlass && R.lampGlass.test(n)) m.setAlphaMode('BLEND').setBaseColorFactor([0.75, 0.8, 0.85, 0.22]).setMetallicFactor(0).setRoughnessFactor(0.06).setDoubleSided(false);
  else if (R.tyre && R.tyre.test(n) && cfg.latheTyre) m.setBaseColorFactor([0.025, 0.025, 0.027, 1]).setMetallicFactor(0).setRoughnessFactor(0.92).setBaseColorTexture(null).setNormalTexture(null).setDoubleSided(true).setAlphaMode('OPAQUE');
  for (const [k, o] of Object.entries(cfg.mat || {})) if (new RegExp(k).test(n)) {
    if (o.color) m.setBaseColorFactor(o.color.length === 3 ? [...o.color, 1] : o.color);
    if (o.metal != null) m.setMetallicFactor(o.metal);
    if (o.rough != null) m.setRoughnessFactor(o.rough);
    if (o.emissive) m.setEmissiveFactor(o.emissive);
    if (o.alpha) m.setAlphaMode(o.alpha);
    if (o.noTexture) m.setBaseColorTexture(null);
    if (o.doubleSided != null) m.setDoubleSided(o.doubleSided);
  }
  // drop heavy extra maps phones do not need
  m.setOcclusionTexture(null);
  if (!cfg.keepNormalMaps) m.setNormalTexture(null);
  m.setMetallicRoughnessTexture(cfg.keepRoughnessMaps ? m.getMetallicRoughnessTexture() : null);
}
const texId = (t) => (t ? root.listTextures().indexOf(t) : -1);
const keyOf = (m) => (R.paint && R.paint.test(m.getName()) ? 'PAINT' : JSON.stringify([m.getBaseColorFactor().map((v) => +v.toFixed(2)), +m.getMetallicFactor().toFixed(1), +m.getRoughnessFactor().toFixed(1), m.getAlphaMode(), m.getEmissiveFactor().map((v) => +v.toFixed(2)), texId(m.getBaseColorTexture()), texId(m.getEmissiveTexture()), m.getDoubleSided(), m.listExtensions().map((e) => e.extensionName).sort()]));
const canon = new Map(), toCanon = new Map();
for (const m of root.listMaterials()) { const k = keyOf(m); if (!canon.has(k)) canon.set(k, m); toCanon.set(m, canon.get(k)); }
const paintMat = canon.get('PAINT');
if (paintMat) paintMat.setName('Body');
let un = 0;
for (const m of new Set(canon.values())) if (m !== paintMat && /logo|badge|emblem|brand|paint|body|coque/i.test(m.getName())) m.setName('part_' + un++);

const report = [];
let drawn = 0;
const buildNode = (name, map, wheel) => {
  const merged = new Map(); // canonical material -> pieces
  for (const [, list] of map) for (const q of list) { const cm = toCanon.get(q.mat); if (!merged.has(cm)) merged.set(cm, []); merged.get(cm).push({ ...q, mat: cm, src: q.name }); }
  const mesh = doc.createMesh(name);
  for (const [cm, list] of merged) {
    // simplify each source material on its own terms before they are joined under the merged material
    const bySrc = new Map(); for (const q of list) { if (!bySrc.has(q.src)) bySrc.set(q.src, []); bySrc.get(q.src).push(q); }
    for (const [srcName, l] of bySrc) {
      let prim;
      if (wheel && cfg.latheTyre && R.tyre.test(srcName)) prim = makePrim([{ ...lathe(wheel), mat: cm }]);
      else {
        prim = makePrim(l);
        const lift = Object.entries(cfg.lift || {}).find(([k]) => new RegExp(k).test(srcName));
        const before = tris(prim);
        if (before >= 40) simplifyPrim(prim, specFor(srcName), cm === paintMat);
        if (lift) { const P = prim.getAttribute('POSITION'), N = prim.getAttribute('NORMAL'); for (let i = 0; i < P.getCount(); i++) { const a = P.getElement(i, []), n = N.getElement(i, []); P.setElement(i, [a[0] + n[0] * lift[1], a[1] + n[1] * lift[1], a[2] + n[2] * lift[1]]); } }
      }
      if (!tris(prim)) continue;
      report.push([name, srcName, cm.getName(), tris(prim)]);
      drawn += tris(prim);
      mesh.addPrimitive(prim);
    }
  }
  if (!mesh.listPrimitives().length) return;
  scene.addChild(doc.createNode(name).setMesh(mesh));
};
buildNode('car', groups[0], null);
for (let w = 0; w < 4; w++) if (groups[w + 1].size) buildNode(WHEELS[w], groups[w + 1], wheelInfo[w]);
if (groups[5].size) {
  const b = bounds([...groups[5].values()].flat());
  console.log('steering wheel:', steerTris, 'tris, centre', b.mn.map((v, k) => ((v + b.mx[k]) / 2).toFixed(2)).join(' '), 'size', b.mn.map((v, k) => (b.mx[k] - v).toFixed(2)).join(' '), '(expect about 0.35-0.40 wide and tall, x = driver side)');
  buildNode('steering_wheel', groups[5], null);
} else if (ST) console.log('steering wheel: NOTHING matched');

await doc.transform(prune({ keepLeaves: false }), dedup(), quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12 }), textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [cfg.texSize || 1024, cfg.texSize || 1024], quality: 82 }));
if (process.env.REPORT) { const by = new Map(); for (const [node, src, , n] of report) { const k = (node === 'car' ? '' : 'W:') + src; by.set(k, (by.get(k) || 0) + n); } console.log([...by].sort((a, b) => b[1] - a[1]).slice(0, 24).map(([k, n]) => String(n).padStart(7) + ' ' + k).join('\n')); }
await io.write(cfg.out, doc);
console.log('DRAWN TRIS', drawn, '| materials', root.listMaterials().length, '| textures', root.listTextures().length, '|', (fs.statSync(cfg.out).size / 1048576).toFixed(2), 'MB ->', cfg.out);
