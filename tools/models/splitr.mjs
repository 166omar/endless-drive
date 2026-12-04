// Splits a one-material model (CAD / STL export, sculpt) into named materials so carbuild.mjs can work on it.
//   node split.mjs cfg.json            reads cfg.split, writes cfg.split.out (then carbuild reads that as its src)
//   LIST=300 node split.mjs cfg.json   lists the connected pieces with at least 300 triangles and stops
//   DEBUG=island|obj|col node split.mjs cfg.json   writes the file with one colour per piece / object / vertex colour
//
// cfg.split = {
//   src, out, nose ("+z" | "-z" | "+x" | "-x" in the source), length (metres),
//   presimplify: ratio            reduce the whole lump first (for multi-million triangle sculpts)
//   colours: { name: [r,g,b] }    material colours (linear 0..1); "body" is the default material for everything
//   rules: [ { mat, ... } ]       applied in order, later rules override earlier ones. A rule matches a piece when
//                                 ALL of its tests pass:
//       isl: [ids]                piece numbers from LIST
//       obj: n | [n,...]          source object number
//       box: [x0,x1,y0,y1,z0,z1]  centre of the piece inside the box (metres, baked space: nose +z, +x left, ground y=0)
//       sym: true                 the box is tested against |x| (both sides at once)
//       smin / smax               largest dimension of the piece at least / at most
//       tmax                      piece has at most this many triangles
//       col: [r,g,b,tol]          mean vertex colour of the piece
//       srcMat: "regex"           material the piece had in the source file
//       from: "regex"             only pieces currently in a matching material
//       tri: true                 test each triangle's centre against box instead of the piece's centre
//       ring: [y, z, r0, r1]      per triangle: distance from the axis (y,z) between r0 and r1 (splits tyre from rim)
// }
import fs from 'fs';
import { NodeIO, Document } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { bake, islands } from './lumpr.mjs';

const cfg = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')).split;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const src = await io.read(cfg.src);
if (cfg.weld !== false) await src.transform(weld());
const m = bake(src, cfg.nose, cfg.length);
if (process.env.NODES) { const c = new Map(); for (let t = 0; t < m.idx.length / 3; t++) c.set(m.objOf[t], (c.get(m.objOf[t]) || 0) + 1); for (const [o, n] of c) console.log(o, String(n).padStart(8), m.nodes[o]); process.exit(0); }
console.log('size (w h l):', m.size.map((v) => v.toFixed(2)).join(' '), '| tris', m.idx.length / 3, '| attrs', m.attrs.join(','));
if (cfg.presimplify) {
  await MeshoptSimplifier.ready;
  const target = Math.floor((m.idx.length / 3) * cfg.presimplify) * 3;
  const [out] = MeshoptSimplifier.simplifyWithAttributes(m.idx, m.pos, 3, m.nor, 3, [0.5, 0.5, 0.5], null, target, cfg.presimplifyError || 0.002);
  m.idx = new Uint32Array(out); m.objOf = null;
  console.log('presimplified to', m.idx.length / 3);
}
const isl = islands(m, cfg.grid || 4000);
const nT = m.idx.length / 3;
if (process.env.LIST) {
  const min = +process.env.LIST;
  for (const o of isl) if (o.n >= min) console.log(String(o.id).padStart(4), String(o.n).padStart(8), 'obj' + o.obj, o.mat.slice(0, 8).padEnd(8), 'c', o.c.map((v) => v.toFixed(2).padStart(5)).join(' '), ' s', o.s.map((v) => v.toFixed(2)).join(' '), m.col ? ' col ' + o.col.map((v) => v.toFixed(2)).join(' ') : '');
  console.log('pieces', isl.length, '| below the limit:', isl.filter((o) => o.n < min).length);
  process.exit(0);
}

// PRIVATE ADDITION: per-triangle texture luminance (cfg.tex) -> lum[t] in 0..255
let lum = null;
if (cfg.tex && m.uv) {
  const { data, info } = await sharp(cfg.tex).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  lum = new Float32Array(nT);
  for (let t = 0; t < nT; t++) { let u = 0, v = 0; for (let j = 0; j < 3; j++) { u += m.uv[m.idx[t * 3 + j] * 2] / 3; v += m.uv[m.idx[t * 3 + j] * 2 + 1] / 3; } u -= Math.floor(u); v -= Math.floor(v); const x = Math.min(info.width - 1, Math.floor(u * info.width)), y = Math.min(info.height - 1, Math.floor(v * info.height)); const k = (y * info.width + x) * 3; lum[t] = (data[k] + data[k + 1] + data[k + 2]) / 3; }
}
const names = ['body'], matOf = new Uint8Array(nT), colours = { body: [0.6, 0.02, 0.03], ...(cfg.colours || {}) };
const idOf = (name) => { let i = names.indexOf(name); if (i < 0) { i = names.length; names.push(name); } return i; };
const cen = (t) => { const c = [0, 0, 0]; for (let j = 0; j < 3; j++) { const i = m.idx[t * 3 + j] * 3; c[0] += m.pos[i] / 3; c[1] += m.pos[i + 1] / 3; c[2] += m.pos[i + 2] / 3; } return c; };
const inBox = (c, b, sym) => { const x = sym ? Math.abs(c[0]) : c[0]; return x >= b[0] && x <= b[1] && c[1] >= b[2] && c[1] <= b[3] && c[2] >= b[4] && c[2] <= b[5]; };
const debug = process.env.DEBUG;
if (debug) {
  const hue = (i) => { const h = (i * 0.61803) % 1, f = (n) => { const k = (n + h * 6) % 6; return 0.85 - 0.7 * Math.max(0, Math.min(k, 4 - k, 1)); }; return [f(5), f(3), f(1)]; };
  for (let t = 0; t < nT; t++) {
    let name;
    if (debug === 'obj') name = 'o' + m.objOf[t];
    else if (debug === 'col') { const o = isl[m.islOf[t]]; name = 'c' + o.col.map((v) => Math.round(v * 8)).join('_'); if (!colours[name]) colours[name] = o.col; }
    else if (debug === 'lum') { name = 'l' + Math.floor(lum[t] / 32); const g = Math.floor(lum[t] / 32) / 7; colours[name] = [g * g, g * g, g * g]; } else name = 'i' + Math.min(m.islOf[t], 60);
    if (!colours[name]) colours[name] = hue(names.length);
    matOf[t] = idOf(name);
  }
} else for (const r of cfg.rules || []) {
  const id = idOf(r.mat), from = r.from ? new RegExp(r.from) : null, objs = r.obj == null ? null : [].concat(r.obj);
  const ok = isl.map((o) => (!r.isl || r.isl.includes(o.id)) && (!r.srcMat || new RegExp(r.srcMat).test(o.mat)) && (!objs || objs.includes(o.obj)) && (r.smin == null || Math.max(...o.s) >= r.smin) && (r.smax == null || Math.max(...o.s) <= r.smax) && (r.tmax == null || o.n <= r.tmax)
    && (!r.col || Math.hypot(o.col[0] - r.col[0], o.col[1] - r.col[1], o.col[2] - r.col[2]) <= (r.col[3] ?? 0.08)) && (!r.box || r.tri || inBox(o.c, r.box, r.sym)));
  let hit = 0;
  for (let t = 0; t < nT; t++) {
    if (!ok[m.islOf[t]] || (from && !from.test(names[matOf[t]]))) continue;
    if (r.fny) { const a = m.idx[t * 3] * 3, b = m.idx[t * 3 + 1] * 3, c = m.idx[t * 3 + 2] * 3, p = m.pos; const e1 = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]], e2 = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]]; const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]; const ay = Math.abs(n[1]) / (Math.hypot(...n) || 1); if (ay < r.fny[0] || ay > r.fny[1]) continue; }
    if (r.ny) { let ny = 0; for (let j = 0; j < 3; j++) ny += m.nor[m.idx[t * 3 + j] * 3 + 1] / 3; if (ny < r.ny[0] || ny > r.ny[1]) continue; }
    if (r.node && !new RegExp(r.node).test(m.nodes[m.objOf[t]])) continue; if (r.nnode && new RegExp(r.nnode).test(m.nodes[m.objOf[t]])) continue;
    if (lum && r.lmax != null && lum[t] > r.lmax) continue; if (lum && r.lmin != null && lum[t] < r.lmin) continue;
    if (r.tri || r.ring) { const c = cen(t); if (r.box && r.tri && !inBox(c, r.box, r.sym)) continue; if (r.ring) { const d = Math.hypot(c[1] - r.ring[0], c[2] - r.ring[1]); if (d < r.ring[2] || d > r.ring[3]) continue; } }
    matOf[t] = id; hit++;
  }
  console.log('rule', r.mat.padEnd(10), hit, 'tris');
}

const doc = new Document(), buf = doc.createBuffer(), mesh = doc.createMesh('lump');
names.forEach((name, id) => {
  const map = new Map(), pos = [], nor = [], idx = [];
  for (let t = 0; t < nT; t++) if (matOf[t] === id) for (let j = 0; j < 3; j++) {
    const v = m.idx[t * 3 + j]; let k = map.get(v);
    if (k === undefined) { k = pos.length / 3; map.set(v, k); pos.push(m.pos[v * 3], m.pos[v * 3 + 1], m.pos[v * 3 + 2]); nor.push(m.nor[v * 3], m.nor[v * 3 + 1], m.nor[v * 3 + 2]); }
    idx.push(k);
  }
  if (!idx.length) return;
  const c = colours[name] || [0.5, 0.5, 0.5];
  const mat = doc.createMaterial(name).setBaseColorFactor([c[0], c[1], c[2], c[3] ?? 1]).setMetallicFactor(0).setRoughnessFactor(0.5);
  mesh.addPrimitive(doc.createPrimitive().setMaterial(mat)
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(pos)).setBuffer(buf))
    .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(nor)).setBuffer(buf))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(idx)).setBuffer(buf)));
  console.log(String(idx.length / 3).padStart(8), name);
});
doc.createScene('s').addChild(doc.createNode('lump').setMesh(mesh));
await io.write(cfg.out, doc);
console.log('->', cfg.out);
