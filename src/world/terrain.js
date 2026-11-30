// Terrain tiles on a world grid. Height comes from the theme; close to the road the
// ground is pressed flat just under the road surface so nothing pokes through it.
import { Geo, smoothstep, lerp, mulberry32 } from '../util.js';
import { DS } from './road.js';

export const TILE = 128;
const N = 16; // cells per side (8 m)
const STEP = TILE / N;

// Builds one tile. `win` = [iLo, iHi] sample range of road known around the player.
export function buildTile(road, theme, tx, tz, win, density) {
  const ax = tx * TILE, az = tz * TILE;
  const reach = theme.flatMax + Math.max(theme.blend, theme.detailBlend) + 12;
  // road samples that can influence this tile (every 2nd sample)
  const near = [];
  for (let i = win[0]; i <= win[1]; i += 2) {
    const x = road.x(i), z = road.z(i);
    if (x > ax - reach && x < ax + TILE + reach && z > az - reach && z < az + TILE + reach) near.push(i);
  }
  const V = N + 1;
  const H = new Float32Array(V * V), D = new Float32Array(V * V);
  for (let iz = 0; iz < V; iz++) {
    for (let ix = 0; ix < V; ix++) {
      const x = ax + ix * STEP, z = az + iz * STEP;
      let bd = Infinity, bi = -1;
      for (let n = 0; n < near.length; n++) {
        const i = near[n];
        const dx = x - road.x(i), dz = z - road.z(i);
        const d = dx * dx + dz * dz;
        if (d < bd) { bd = d; bi = i; }
      }
      let h;
      const natural = theme.land(x, z);
      if (bi < 0) {
        h = natural + theme.detail(x, z);
        bd = 1e6;
      } else {
        // refine against the two neighbouring samples
        for (const j of [bi - 1, bi + 1]) {
          const dx = x - road.x(j), dz = z - road.z(j);
          const d = dx * dx + dz * dz;
          if (d < bd) { bd = d; bi = j; }
        }
        const th = road.th(bi);
        const dx = x - road.x(bi), dz = z - road.z(bi);
        const along = dx * Math.cos(th) + dz * Math.sin(th);
        const lat = Math.abs(dx * Math.sin(th) - dz * Math.cos(th));
        const d = Math.min(Math.sqrt(bd), Math.max(lat, 0));
        bd = d;
        const slope = (road.y(bi + 1) - road.y(bi - 1)) / (2 * DS);
        const yRoad = road.y(bi) + slope * along - 0.38;
        const F = theme.flatAt((bi * DS) + along);
        const t = smoothstep(F, F + theme.blend, d);
        const m = smoothstep(F, F + theme.detailBlend, d);
        h = lerp(yRoad, natural + theme.detail(x, z) * m, t);
      }
      H[iz * V + ix] = h;
      D[iz * V + ix] = bd;
    }
  }
  const g = new Geo();
  const P = (ix, iz) => [ix * STEP, H[iz * V + ix], iz * STEP];
  for (let iz = 0; iz < N; iz++) {
    for (let ix = 0; ix < N; ix++) {
      const a = P(ix, iz), b = P(ix, iz + 1), c = P(ix + 1, iz + 1), d = P(ix + 1, iz);
      const dist = (D[iz * V + ix] + D[(iz + 1) * V + ix + 1]) * 0.5;
      const wx = ax + (ix + 0.5) * STEP, wz = az + (iz + 0.5) * STEP;
      g.tri(a, b, c, theme.groundColor((a[1] + b[1] + c[1]) / 3, steep(a, b, c), dist, wx, wz, 0));
      g.tri(a, c, d, theme.groundColor((a[1] + c[1] + d[1]) / 3, steep(a, c, d), dist, wx, wz, 1));
    }
  }
  // helpers for scenery
  const heightAt = (lx, lz) => {
    const fx = Math.min(N - 0.001, Math.max(0, lx / STEP)), fz = Math.min(N - 0.001, Math.max(0, lz / STEP));
    const ix = Math.floor(fx), iz = Math.floor(fz), u = fx - ix, v = fz - iz;
    const h00 = H[iz * V + ix], h10 = H[iz * V + ix + 1], h01 = H[(iz + 1) * V + ix], h11 = H[(iz + 1) * V + ix + 1];
    // match the two-triangle split used above
    return v >= u ? h00 + (h11 - h01) * u + (h01 - h00) * v : h00 + (h10 - h00) * u + (h11 - h10) * v;
  };
  const distAt = (lx, lz) => {
    const ix = Math.min(N, Math.max(0, Math.round(lx / STEP))), iz = Math.min(N, Math.max(0, Math.round(lz / STEP)));
    return D[iz * V + ix];
  };
  if (theme.scatter) theme.scatter(g, { ax, az, heightAt, distAt, rnd: mulberry32((tx * 73856093) ^ (tz * 19349663) ^ road.seed), density, TILE });
  return { geo: g.build(), ax, az, tris: g.count };
}

// 1 = flat ground, 0 = vertical face
function steep(a, b, c) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  return Math.abs(ny) / Math.sqrt(nx * nx + ny * ny + nz * nz);
}
