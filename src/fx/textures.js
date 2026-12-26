// PBR textures made in code (no image files): each one gives colour, bumps (a normal map)
// and roughness, and tiles without a seam.
import * as THREE from 'three';

function h2(ix, iy, s) {
  let h = (Math.imul(ix | 0, 374761393) + Math.imul(iy | 0, 668265263) + Math.imul(s | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
// smooth noise that repeats every `per` cells, in [0,1]
function tnoise(x, y, per, s) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const w = (i) => ((i % per) + per) % per;
  const a = h2(w(ix), w(iy), s), b = h2(w(ix + 1), w(iy), s), c = h2(w(ix), w(iy + 1), s), d = h2(w(ix + 1), w(iy + 1), s);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
function fbm(u, v, per, s) {
  return 0.55 * tnoise(u * per, v * per, per, s) + 0.3 * tnoise(u * per * 2, v * per * 2, per * 2, s + 1) + 0.15 * tnoise(u * per * 4, v * per * 4, per * 4, s + 2);
}
// height field (Float32Array n*n) -> normal (x, y) in the range 0..255, wrapping at the edges
function normalsFrom(H, n, strength, out, stride, at) {
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const l = H[y * n + ((x + n - 1) % n)], r = H[y * n + ((x + 1) % n)];
      const d = H[((y + n - 1) % n) * n + x], u = H[((y + 1) % n) * n + x];
      let nx = (l - r) * strength, ny = (d - u) * strength;
      const k = 1 / Math.hypot(nx, ny, 1);
      nx *= k; ny *= k;
      const o = (y * n + x) * stride + at;
      out[o] = Math.round((nx * 0.5 + 0.5) * 255);
      out[o + 1] = Math.round((ny * 0.5 + 0.5) * 255);
    }
  }
}
function finish(data, n, srgb, aniso) {
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = aniso;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

// Ground detail: R,G = surface bumps, B = large blotches (used for puddles and roughness), A = colour variation.
export function detailTexture(aniso = 4) {
  const n = 256, H = new Float32Array(n * n), data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const u = x / n, v = y / n;
      H[y * n + x] = 0.5 * fbm(u, v, 8, 11) + 0.25 * fbm(u, v, 32, 12) + 0.25 * h2(x, y, 13); // stones in the tar
      const o = (y * n + x) * 4;
      data[o + 2] = Math.round(255 * fbm(u, v, 4, 21));
      data[o + 3] = Math.round(255 * (0.6 * fbm(u, v, 16, 31) + 0.4 * h2(x, y, 32)));
    }
  }
  normalsFrom(H, n, 2.2, data, 4, 0);
  return finish(data, n, false, aniso);
}

// One window bay of a building wall (about 3.6 m wide, 3.4 m high): colour, normal and roughness maps.
// style 'brick': brick courses round a framed window. style 'glass': a curtain wall of big panes.
export function facadeTextures(style, aniso = 4) {
  const n = 256, glassy = style === 'glass';
  const rect = glassy ? [0.05, 0.95, 0.1, 0.92] : [0.2, 0.8, 0.25, 0.78];
  const H = new Float32Array(n * n), col = new Uint8Array(n * n * 4), rgh = new Uint8Array(n * n * 4), nrm = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const u = (x + 0.5) / n, v = (y + 0.5) / n, o = (y * n + x) * 4;
      let hgt, c, r;
      const inX = u > rect[0] && u < rect[1], inY = v > rect[2] && v < rect[3];
      const fr = glassy ? 0.018 : 0.03; // frame width
      const edge = Math.min(u - rect[0], rect[1] - u, v - rect[2], rect[3] - v);
      if (inX && inY && edge > fr) {
        // glass, with a thin bar across and down
        const bar = glassy ? Math.abs(u - 0.5) < 0.008 : Math.abs(u - 0.5) < 0.012 || Math.abs(v - 0.56) < 0.01;
        hgt = bar ? 0.95 : 0.7; c = bar ? 0.2 : 0.05; r = bar ? 0.45 : 0.06;
      } else if (inX && inY) { hgt = 1.12; c = glassy ? 0.24 : 0.32; r = 0.42; } // frame
      else if (!glassy && v > rect[2] - 0.04 && v <= rect[2] && u > rect[0] - 0.03 && u < rect[1] + 0.03) { hgt = 1.3; c = 0.66; r = 0.7; } // sill
      else if (glassy) {
        // metal panel between floors, with a joint line
        const joint = Math.abs(v - 0.02) < 0.008 || Math.abs(u - 0.02) < 0.006;
        hgt = joint ? 0.8 : 1; c = joint ? 0.16 : 0.34 + 0.05 * fbm(u, v, 8, 41); r = joint ? 0.6 : 0.32 + 0.1 * fbm(u, v, 16, 42);
      } else {
        // brick courses: 16 rows a bay, every other row shifted half a brick
        const row = Math.floor(v * 16), bu = u * 6 + (row % 2) * 0.5, fv = v * 16 - row, fu = bu - Math.floor(bu);
        const mortar = fv < 0.11 || fu < 0.045;
        const tone = 0.78 + 0.3 * h2(Math.floor(bu) % 6, row, 51);
        hgt = mortar ? 0.72 : 0.96 + 0.06 * h2(x, y, 52);
        c = mortar ? 0.5 : 0.62 * tone;
        r = mortar ? 0.95 : 0.8 + 0.12 * h2(x, y, 53);
      }
      // rain streaks and grime running down the wall
      const grime = 0.82 + 0.18 * tnoise(u * 24, v * 3, 24, 61) * (0.6 + 0.4 * tnoise(u * 6, v * 6, 6, 62));
      c *= grime;
      H[y * n + x] = hgt;
      const cb = Math.round(255 * Math.min(1, c));
      col[o] = cb; col[o + 1] = cb; col[o + 2] = cb; col[o + 3] = 255;
      rgh[o] = 255; rgh[o + 1] = Math.round(255 * Math.min(1, r)); rgh[o + 2] = 0; rgh[o + 3] = 255;
    }
  }
  normalsFrom(H, n, glassy ? 5 : 7, nrm, 4, 0);
  for (let i = 0; i < n * n; i++) {
    const nx = nrm[i * 4] / 127.5 - 1, ny = nrm[i * 4 + 1] / 127.5 - 1;
    nrm[i * 4 + 2] = Math.round((Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny)) * 0.5 + 0.5) * 255);
    nrm[i * 4 + 3] = 255;
  }
  return { map: finish(col, n, true, aniso), normalMap: finish(nrm, n, false, aniso), roughnessMap: finish(rgh, n, false, aniso), rect };
}
