// Turns the downloaded LaFerrari into a phone-sized, badge-free model for Endless Drive.
// usage: node build.mjs in.glb out.glb [detailScale]
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { weld, simplifyPrimitive, join, prune, dedup, textureCompress, compactPrimitive, quantize } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
const [,, IN, OUT, SCALE = '1'] = process.argv;
const K = +SCALE;
await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(IN);
const root = doc.getRoot();
const triCount = (p) => (p.getIndices() ? p.getIndices().getCount() : p.getAttribute('POSITION').getCount()) / 3;

// 1) badges ---------------------------------------------------------------
// tex1 (logo atlas): delete the triangles that show a badge. Rectangles are [u0,v0,u1,v1] in 0..1.
const BADGE_UV = [[0.64, 0.0, 0.76, 0.12], [0.0, 0.14, 0.06, 0.25], [0.0, 0.56, 0.27, 0.63], [0.0, 0.67, 0.11, 0.84], [0.03, 0.0, 0.085, 0.06]];
let cut = 0;
for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) {
  const mn = p.getMaterial().getName();
  // badge shapes modelled in 3D: seat logo, rear horse, rear script, small side shields
  if (/^(Seets_logo|wireframe_color_0x8606062|wireframe_color_0xE0C6571|Material\.019|wireframe_color_0xE0C657|wireframe_color_0xE05656)$/.test(mn)) { p.dispose(); continue; }
  if (mn !== 'Logos' && mn !== 'Rear_logo') continue;
  const uv = p.getAttribute('TEXCOORD_0'), idx = p.getIndices();
  const src = idx.getArray(), keep = [];
  for (let i = 0; i < src.length; i += 3) {
    let u = 0, v = 0;
    for (let j = 0; j < 3; j++) { const e = uv.getElement(src[i + j], []); u += e[0] / 3; v += e[1] / 3; }
    u -= Math.floor(u); v -= Math.floor(v);
    if (BADGE_UV.some(([a, b, c, d]) => u >= a && u <= c && v >= b && v <= d)) { cut++; continue; }
    keep.push(src[i], src[i + 1], src[i + 2]);
  }
  idx.setArray(new Uint32Array(keep));
}
// badge shapes modelled in 3D that sit on the shared detail materials: cut by position (metres, world space)
const BADGE_BOX = [
  ['Rear_logo', [-0.05, 0.05], [0.57, 0.66], [2.05, 2.11]], // rear horse
  ['Logos', [-0.03, 0.03], [0.38, 0.42], [-2.3, -2.22]],     // nose badge
  ['Logos', [-0.11, 0.11], [0.74, 0.77], [1.84, 1.9]],       // rear script
  ['Logos', [-0.2, 0.2], [0.8, 0.85], [0.7, 0.85]],          // engine-cover lettering
];
const tx = (m, v) => [m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12], m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13], m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14]];
for (const node of root.listNodes()) {
  const mesh = node.getMesh(); if (!mesh) continue;
  const M = node.getWorldMatrix();
  for (const p of mesh.listPrimitives()) {
    const boxes = BADGE_BOX.filter((b) => b[0] === p.getMaterial().getName());
    if (!boxes.length) continue;
    const pos = p.getAttribute('POSITION'), idx = p.getIndices(), src = idx.getArray(), keep = [];
    for (let i = 0; i < src.length; i += 3) {
      const c = [0, 0, 0];
      for (let j = 0; j < 3; j++) { const e = tx(M, pos.getElement(src[i + j], [])); for (let k = 0; k < 3; k++) c[k] += e[k] / 3; }
      if (boxes.some((b) => [0, 1, 2].every((k) => c[k] >= b[k + 1][0] && c[k] <= b[k + 1][1]))) { cut++; continue; }
      keep.push(src[i], src[i + 1], src[i + 2]);
    }
    idx.setArray(new Uint32Array(keep));
  }
}
console.log('badge triangles removed', cut);
// tex1 + tex2: paint the badge art out of the images too, so nothing can show it.
const texOf = (name) => root.listMaterials().find((m) => m.getName() === name).getBaseColorTexture();
const blank = async (tex, rects, fill) => {
  const overlays = rects.map(([x, y, w, h]) => ({ input: { create: { width: w, height: h, channels: 4, background: fill } }, left: x, top: y }));
  tex.setImage(await sharp(Buffer.from(tex.getImage())).composite(overlays).png().toBuffer()).setMimeType('image/png');
};
await blank(texOf('Logos'), [[655, 0, 125, 125], [0, 150, 62, 105], [0, 575, 275, 70], [0, 690, 115, 165], [30, 5, 60, 60]], { r: 12, g: 12, b: 12, alpha: 1 });
await blank(texOf('Inside_stickers'), [[385, 385, 127, 127], [370, 262, 60, 76], [278, 84, 82, 42], [212, 0, 72, 34], [0, 8, 52, 52], [0, 428, 100, 50]], { r: 14, g: 14, b: 14, alpha: 1 });
for (const m of root.listMaterials()) {
  const n = m.getName();
  if (n === 'Logos') m.setName('Detail_atlas');
  if (n === 'Rear_logo') m.setName('Rear_panel');
}

// tyres: the originals are 45,000 triangles of tread blocks each. Swap each for a clean smooth tyre of the same size.
for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) {
  if (!/^tread/.test(p.getMaterial().getName())) continue;
  const pos = p.getAttribute('POSITION');
  const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  for (let i = 0; i < pos.getCount(); i++) { const e = pos.getElement(i, []); for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], e[k]); mx[k] = Math.max(mx[k], e[k]); } }
  const size = mx.map((v, k) => v - mn[k]), c = mx.map((v, k) => (v + mn[k]) / 2);
  const ax = size.indexOf(Math.min(...size)), u = (ax + 1) % 3, v = (ax + 2) % 3;
  const R = (size[u] + size[v]) / 4, w = size[ax] / 2;
  let ri = 1e9;
  for (let i = 0; i < pos.getCount(); i++) { const e = pos.getElement(i, []); ri = Math.min(ri, Math.hypot(e[u] - c[u], e[v] - c[v])); }
  const h = R - ri;
  // profile: [radius, axial] from inner bead, up the sidewall, round the shoulder, across the tread, and back down
  const prof = [[ri, -0.86 * w], [ri + 0.12 * h, -0.97 * w], [ri + 0.45 * h, -w], [R - 0.3 * h, -0.985 * w], [R - 0.1 * h, -0.93 * w], [R - 0.02 * h, -0.84 * w], [R, -0.7 * w],
    [R, 0.7 * w], [R - 0.02 * h, 0.84 * w], [R - 0.1 * h, 0.93 * w], [R - 0.3 * h, 0.985 * w], [ri + 0.45 * h, w], [ri + 0.12 * h, 0.97 * w], [ri, 0.86 * w]];
  const SEG = 40, P = prof.length, P3 = [], N3 = [], I = [];
  for (let sI = 0; sI <= SEG; sI++) {
    const a = (sI / SEG) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
    for (let j = 0; j < P; j++) {
      const [r, x] = prof[j], a0 = prof[Math.max(0, j - 1)], a1 = prof[Math.min(P - 1, j + 1)];
      let nr = a1[1] - a0[1], nx = -(a1[0] - a0[0]); const l = Math.hypot(nr, nx) || 1; nr /= l; nx /= l;
      const pt = [0, 0, 0], n = [0, 0, 0];
      pt[ax] = c[ax] + x; pt[u] = c[u] + r * ca; pt[v] = c[v] + r * sa;
      n[ax] = nx; n[u] = nr * ca; n[v] = nr * sa;
      P3.push(...pt); N3.push(...n);
    }
  }
  for (let sI = 0; sI < SEG; sI++) for (let j = 0; j < P - 1; j++) {
    const a = sI * P + j, b = a + P;
    I.push(a, b, a + 1, a + 1, b, b + 1);
  }
  for (const sem of p.listSemantics()) p.setAttribute(sem, null);
  p.setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(P3)).setBuffer(root.listBuffers()[0]));
  p.setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(N3)).setBuffer(root.listBuffers()[0]));
  p.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(I)).setBuffer(root.listBuffers()[0]));
  p.getMaterial().setDoubleSided(true);
}

// 2) simplify -------------------------------------------------------------
const RATIO = [
  [/^Body$/, +(process.env.BODY || 0.32), 0.01], [/^Carbon_fiber$/, 0.3, 0.0012], [/^Interior_2/, 0.08, 0.05],
  [/^Viper$/, 0.08, 0.05], [/^chrome$/, 0.2, 0.02],
  [/^disc\./, 0.22, 0.03, 'plain'], [/^rim\./, 0.4, 0.01, 'plain'], [/^Disk$/, 0.2, 0.02],
  [/^head_lights_glasses/, 0.3, 0.01], [/^Rear_headlights$/, 0.25, 0.01], [/^Glasses$/, 0.6, 0.005], [/^Detail_atlas$/, 0.4, 0.01],
  [/^Inside_stickers$/, 0.3, 0.02], [/^black$/, 0.5, 0.01], [/^Engine_glass$/, 0.5, 0.01],
  [/^wireframe_color_0x1C59B11$/, 0.4, 0.01], [/^seats_nuts$/, 0.1, 0.05], [/^material$/, 0.3, 0.02], [/^Front_headlights/, 0.5, 0.005],
  [/^sreerean/, 0.2, 0.05],
];
// parts made of many loose pieces (tyre tread blocks, bolts, seats): the normal simplifier stalls on them
const SLOPPY = [[/^Material\.14[4-7]$/, 300, 0.05], [/^Material\.009$/, 1000, 0.05], [/^visse/, 260, 0.08]];
const sloppy = (p, target, err) => {
  const idx = p.getIndices(), pos = p.getAttribute('POSITION');
  const [out] = MeshoptSimplifier.simplifySloppy(new Uint32Array(idx.getArray()), new Float32Array(pos.getArray()), 3, null, target * 3, err);
  idx.setArray(new Uint32Array(out));
  compactPrimitive(p);
};
// keeps the surface normals in the error measure, so glossy paint does not come out blotchy
const attrSimplify = (p, ratio, err) => {
  const idx = p.getIndices(), pos = p.getAttribute('POSITION'), nor = p.getAttribute('NORMAL');
  if (!nor) { simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio, error: err }); return; }
  const src = new Uint32Array(idx.getArray());
  const target = Math.floor((src.length / 3) * ratio) * 3;
  const [out] = MeshoptSimplifier.simplifyWithAttributes(src, new Float32Array(pos.getArray()), 3, new Float32Array(nor.getArray()), 3, [NW, NW, NW], null, target, err);
  idx.setArray(new Uint32Array(out));
  compactPrimitive(p);
};
const NW = +(process.env.NW || 1.0);
await doc.transform(weld());
for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) {
  const mn = p.getMaterial().getName();
  const sl = SLOPPY.find(([re]) => re.test(mn));
  if (sl) { if (triCount(p) > sl[1]) sloppy(p, Math.round(sl[1] * K), sl[2]); continue; }
  const r = RATIO.find(([re]) => re.test(mn));
  if (!r || triCount(p) < 60) continue;
  if (r[3]) simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio: Math.min(1, r[1] * K), error: r[2] });
  else attrSimplify(p, Math.min(1, r[1] * K), r[2]);
}

// thin panels that lie on top of the paint: lift them a few millimetres so the paint cannot poke through
const LIFT = /^(Carbon_fiber|black|Detail_atlas|Rear_panel|Disk)$/;
for (const node of root.listNodes()) {
  const mesh = node.getMesh(); if (!mesh) continue;
  const M = node.getWorldMatrix(); const sc = Math.hypot(M[0], M[1], M[2]);
  for (const p of mesh.listPrimitives()) {
    if (!LIFT.test(p.getMaterial().getName())) continue;
    const pos = p.getAttribute('POSITION'), nor = p.getAttribute('NORMAL'); if (!nor) continue;
    const d = +(process.env.LIFT || 0.007) / sc;
    for (let i = 0; i < pos.getCount(); i++) { const a = pos.getElement(i, []), n = nor.getElement(i, []); pos.setElement(i, [a[0] + n[0] * d, a[1] + n[1] * d, a[2] + n[2] * d]); }
  }
}

// 3) materials: phone-friendly, then merge look-alikes ---------------------
for (const m of root.listMaterials()) {
  const n = m.getName();
  for (const e of m.listExtensions()) if (/transmission|specular/.test(e.extensionName)) m.setExtension(e.extensionName, null);
  if (n === 'Body') { m.setMetallicFactor(0.3).setRoughnessFactor(0.22); continue; }
  for (const e of m.listExtensions()) if (/clearcoat/.test(e.extensionName)) m.setExtension(e.extensionName, null);
  if (/^Glasses$|head_lights_glasses|break_lights_glasses/.test(n)) m.setAlphaMode('BLEND').setMetallicFactor(0).setRoughnessFactor(0.06).setDoubleSided(false);
  if (n === 'Glasses') m.setBaseColorFactor([0.03, 0.04, 0.05, 0.55]);
  if (/head_lights_glasses/.test(n)) m.setBaseColorFactor([0.75, 0.8, 0.85, 0.22]);
  if (/^wireframe_color|^chrome0$|^run_lights$/.test(n) && m.getBaseColorFactor()[0] > 0.5) m.setBaseColorFactor([0.55, 0.56, 0.58, 1]).setMetallicFactor(0.8).setRoughnessFactor(0.35);
  if (/^rim\./.test(n)) m.setBaseColorFactor([0.62, 0.63, 0.65, 1]).setMetallicFactor(0.9).setRoughnessFactor(0.3);
  if (/^chrome$|side_mirrors|Material\.019/.test(n)) m.setBaseColorFactor([0.7, 0.71, 0.73, 1]).setMetallicFactor(0.9).setRoughnessFactor(0.22);
  if (/^disc\./.test(n)) m.setRoughnessFactor(0.4);
  if (/^Material\.14[4-7]$/.test(n)) m.setBaseColorFactor([0.75, 0.6, 0.02, 1]).setRoughnessFactor(0.5); // calipers: yellow
  if (/^tread/.test(n)) m.setBaseColorFactor([0.025, 0.025, 0.027, 1]).setRoughnessFactor(0.92);
}
const texIndex = (m) => (m.getBaseColorTexture() ? root.listTextures().indexOf(m.getBaseColorTexture()) : -1);
const keyOf = (m) => m.getName() === 'Body' ? 'BODY' : JSON.stringify([m.getBaseColorFactor().map((v) => +v.toFixed(2)), +m.getMetallicFactor().toFixed(1), +m.getRoughnessFactor().toFixed(1), m.getAlphaMode(), m.getEmissiveFactor().map((v) => +v.toFixed(2)), texIndex(m), m.listExtensions().map((e) => e.extensionName).sort()]);
const canon = new Map();
for (const m of root.listMaterials()) { const k = keyOf(m); if (!canon.has(k)) canon.set(k, m); }
for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) p.setMaterial(canon.get(keyOf(p.getMaterial())));
const NICE = { black: 'Black', tread: 'Tyre', rim: 'RimMetal', Glasses: 'Glass', Carbon_fiber: 'Carbon', Material: 'Part' };
for (const m of new Set(canon.values())) {
  const parts = m.getName().split('.');
  if (NICE[parts[0]]) m.setName(NICE[parts[0]] + (parts[0] === 'Material' ? '_' + parts[1] : ''));
  if (/^wireframe_color/.test(m.getName())) m.setName('Metal_grey');
}

// 4) fewer draw calls: one mesh per material under the body, and under each wheel
for (const n of root.listNodes()) if (/^BrakeRearLeft/.test(n.getName())) n.setName(n.getName().replace('BrakeRearLeft', 'Caliper'));
// only the four "tire N" groups may look like wheels to the game's loader (the cabin has a "wheel buttons" part)
const inTire = (n) => { for (let x = n; x; x = x.getParentNode && x.getParentNode()) if (/^tire [1-4]$/.test(x.getName())) return true; return false; };
let wn = 0;
for (const n of root.listNodes()) if (!inTire(n) && /wheel|tyre|tire|rim(?![a-z])/i.test(n.getName())) n.setName('cabin_part_' + wn++);
await doc.transform(prune({ keepLeaves: false }), dedup(), join({ keepNamed: false }), prune({ keepLeaves: false }));
for (const n of root.listNodes()) if (!inTire(n) && /wheel|tyre|tire|rim(?![a-z])/i.test(n.getName())) n.setName('cabin_part_' + wn++);
// true triangle count: wheels that share one mesh are drawn once per wheel
let drawn = 0;
for (const n of root.listNodes()) if (n.getMesh()) for (const p of n.getMesh().listPrimitives()) drawn += triCount(p);
console.log('DRAWN TRIS', Math.round(drawn));
let i = 0;
for (const n of root.listNodes()) if (n.getMesh() && /logo|badge|emblem|brand/i.test(n.getName())) n.setName('part_' + i++);
await doc.transform(quantize({ quantizePosition: 14, quantizeNormal: 10, quantizeTexcoord: 12 }), textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [512, 512], quality: 82 }));

let total = 0;
for (const mesh of root.listMeshes()) for (const p of mesh.listPrimitives()) total += triCount(p);
console.log('TRIS', Math.round(total), 'meshes', root.listMeshes().length, 'materials', root.listMaterials().length, 'nodes', root.listNodes().length);
await io.write(OUT, doc);
