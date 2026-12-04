// Helpers for models that come as one lump with a single material (CAD / STL exports, sculpts).
// bake(doc, nose, length): every triangle in one space: metres, nose +z, centred, lowest point y = 0.
// islands(m): connected pieces (joined where vertices share a position), biggest first.
export function bake(doc, nose, length) {
  const root = doc.getRoot(), scene = root.listScenes()[0];
  const chunks = [];
  let obj = 0;
  const mul = (m, v, w) => [m[0] * v[0] + m[4] * v[1] + m[8] * v[2] + m[12] * w, m[1] * v[0] + m[5] * v[1] + m[9] * v[2] + m[13] * w, m[2] * v[0] + m[6] * v[1] + m[10] * v[2] + m[14] * w];
  const attrs = new Set();
  const walk = (node) => {
    const mesh = node.getMesh();
    if (mesh) {
      const M = node.getWorldMatrix();
      const det = M[0] * (M[5] * M[10] - M[6] * M[9]) - M[4] * (M[1] * M[10] - M[2] * M[9]) + M[8] * (M[1] * M[6] - M[2] * M[5]);
      for (const p of mesh.listPrimitives()) {
        if (p.getMode() !== 4) continue;
        p.listSemantics().forEach((s) => attrs.add(s));
        const P = p.getAttribute('POSITION'), N = p.getAttribute('NORMAL'), n = P.getCount(), C = p.getAttribute('COLOR_0'), UV = p.getAttribute('TEXCOORD_0'); const uv = UV ? new Float32Array(n*2) : null; if (UV) { const u=[0,0]; for (let i=0;i<n;i++){UV.getElement(i,u); uv.set(u,i*2);} }
        const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), v = [0, 0, 0];
        for (let i = 0; i < n; i++) {
          P.getElement(i, v); pos.set(mul(M, v, 1), i * 3);
          if (N) { N.getElement(i, v); const b = mul(M, v, 0), l = Math.hypot(b[0], b[1], b[2]) || 1; nor.set([b[0] / l, b[1] / l, b[2] / l], i * 3); }
        }
        let col = null;
        if (C) { col = new Float32Array(n * 3); const c = [0, 0, 0, 0]; for (let i = 0; i < n; i++) { C.getElement(i, c); col.set([c[0], c[1], c[2]], i * 3); } }
        const idx = p.getIndices() ? new Uint32Array(p.getIndices().getArray()) : Uint32Array.from({ length: n }, (_, i) => i);
        if (det < 0) for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
        chunks.push({ node: (/^Object_/.test(node.getName()) && node.getParentNode() ? node.getParentNode().getName() : node.getName()), pos, nor, idx, col, uv, obj: obj, mat: p.getMaterial() ? p.getMaterial().getName() : '' });
        obj++;
      }
    }
    node.listChildren().forEach(walk);
  };
  scene.listChildren().forEach(walk);
  let nV = 0, nI = 0; for (const c of chunks) { nV += c.pos.length / 3; nI += c.idx.length; }
  const pos = new Float32Array(nV * 3), nor = new Float32Array(nV * 3), idx = new Uint32Array(nI), objOf = new Uint16Array(nI / 3), anyCol = chunks.some((c) => c.col), uvAll = chunks.some((c)=>c.uv) ? new Float32Array(nV*2) : null, col = anyCol ? new Float32Array(nV * 3).fill(1) : null;
  let vo = 0, io = 0;
  for (const c of chunks) { pos.set(c.pos, vo * 3); nor.set(c.nor, vo * 3); if (c.col) col.set(c.col, vo * 3); if (c.uv) uvAll.set(c.uv, vo*2); for (let i = 0; i < c.idx.length; i++) idx[io + i] = c.idx[i] + vo; objOf.fill(c.obj, io / 3, (io + c.idx.length) / 3); vo += c.pos.length / 3; io += c.idx.length; }
  const rot = { '+z': 0, '-z': Math.PI, '+x': -Math.PI / 2, '-x': Math.PI / 2 }[nose || '+z'], cs = Math.cos(rot), sn = Math.sin(rot);
  const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], z = pos[i + 2]; pos[i] = x * cs + z * sn; pos[i + 2] = -x * sn + z * cs;
    const a = nor[i], b = nor[i + 2]; nor[i] = a * cs + b * sn; nor[i + 2] = -a * sn + b * cs;
    for (let k = 0; k < 3; k++) { if (pos[i + k] < mn[k]) mn[k] = pos[i + k]; if (pos[i + k] > mx[k]) mx[k] = pos[i + k]; }
  }
  const k = length / (mx[2] - mn[2]), c = [(mn[0] + mx[0]) / 2, mn[1], (mn[2] + mx[2]) / 2];
  for (let i = 0; i < pos.length; i += 3) for (let j = 0; j < 3; j++) pos[i + j] = (pos[i + j] - c[j]) * k;
  return { pos, nor, idx, col, uv: uvAll, objOf, attrs: [...attrs], mats: chunks.map((c) => c.mat), nodes: chunks.map((c) => c.node), size: mx.map((v, j) => (v - mn[j]) * k) };
}

export function islands(m, grid = 4000) {
  const { pos, idx } = m, n = pos.length / 3, par = new Int32Array(n);
  for (let i = 0; i < n; i++) par[i] = i;
  const f = (a) => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
  // join vertices that share a position: sort by a quantised key (a string map is too slow for millions of vertices)
  const key = new Float64Array(n);
  for (let i = 0; i < n; i++) key[i] = (Math.round(pos[i * 3] * grid) + 40000) * 1e10 + (Math.round(pos[i * 3 + 1] * grid) + 40000) * 1e5 + (Math.round(pos[i * 3 + 2] * grid) + 40000);
  const order = new Uint32Array(n); for (let i = 0; i < n; i++) order[i] = i;
  order.sort((a, b) => key[a] - key[b]);
  for (let i = 1; i < n; i++) if (key[order[i]] === key[order[i - 1]]) par[f(order[i])] = f(order[i - 1]);
  for (let t = 0; t < idx.length; t += 3) { par[f(idx[t])] = f(idx[t + 1]); par[f(idx[t])] = f(idx[t + 2]); }
  const map = new Map(), raw = new Int32Array(idx.length / 3), list = [];
  for (let t = 0; t < idx.length; t += 3) {
    const r = f(idx[t]); let o = map.get(r);
    if (!o) { o = { first: list.length, n: 0, mn: [1e9, 1e9, 1e9], mx: [-1e9, -1e9, -1e9], obj: m.objOf ? m.objOf[t / 3] : 0, col: [0, 0, 0] }; o.mat = m.mats[o.obj] || ''; map.set(r, o); list.push(o); }
    o.n++; raw[t / 3] = o.first;
    for (let j = 0; j < 3; j++) { const i = idx[t + j] * 3; for (let k = 0; k < 3; k++) { const v = pos[i + k]; if (v < o.mn[k]) o.mn[k] = v; if (v > o.mx[k]) o.mx[k] = v; if (m.col) o.col[k] += m.col[i + k]; } }
  }
  for (const o of list) { o.c = o.mn.map((v, k) => (v + o.mx[k]) / 2); o.s = o.mx.map((v, k) => v - o.mn[k]); o.col = o.col.map((v) => v / (o.n * 3)); }
  const sorted = [...list].sort((a, b) => b.n - a.n || a.first - b.first);
  const rank = new Int32Array(list.length); sorted.forEach((o, i) => { rank[o.first] = i; o.id = i; });
  m.islOf = raw.map((r) => rank[r]);
  return sorted;
}
