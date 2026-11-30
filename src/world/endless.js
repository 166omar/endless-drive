// Keeps the world built around the player: road stretches and terrain tiles are
// created ahead and removed behind. Everything is drawn relative to a moving origin
// so far-away distances stay precise.
import * as THREE from 'three';
import { Road, buildRoadChunk, CHUNK } from './road.js';
import { buildTile, TILE } from './terrain.js';

export class EndlessWorld {
  constructor(scene, theme, seed, quality) {
    this.scene = scene;
    this.theme = theme;
    this.road = new Road(theme, seed);
    this.view = quality.view;
    this.density = quality.density;
    this.origin = { x: 0, z: 0 };
    this.group = new THREE.Group();
    scene.add(this.group);
    this.mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.chunks = new Map();
    this.tiles = new Map();
    this.reach = theme.flatMax + Math.max(theme.blend, theme.detailBlend) + 12;
    this.tris = 0;
  }

  _add(built) {
    const m = new THREE.Mesh(built.geo, this.mat);
    m.userData.ax = built.ax;
    m.userData.az = built.az;
    m.userData.tris = built.tris;
    m.position.set(built.ax - this.origin.x, 0, built.az - this.origin.z);
    m.matrixAutoUpdate = false;
    m.receiveShadow = true;
    m.updateMatrix();
    this.group.add(m);
    this.tris += built.tris;
    return m;
  }
  _remove(m) {
    this.group.remove(m);
    m.geometry.dispose();
    this.tris -= m.userData.tris;
  }

  // Build what is missing near (px,pz). `budget` = how many pieces may be built now.
  update(px, pz, hint, budget = 2) {
    const R = this.view, road = this.road;
    const win = road.rangeForX(px - R - TILE - this.reach - 120, px + R + TILE + this.reach + 120, hint);
    const vis = road.rangeForX(px - R - 110, px + R + 110, hint);
    const c0 = Math.floor(vis[0] / CHUNK), c1 = Math.floor(vis[1] / CHUNK);
    let built = 0;
    // road stretches, nearest first
    const hc = Math.floor(hint / CHUNK);
    for (let k = 0; k <= Math.max(c1 - hc, hc - c0) && built < budget; k++) {
      for (const c of k === 0 ? [hc] : [hc + k, hc - k]) {
        if (c < c0 || c > c1 || this.chunks.has(c) || built >= budget) continue;
        this.chunks.set(c, this._add(buildRoadChunk(road, c, this.theme)));
        built++;
      }
    }
    for (const [c, m] of this.chunks) {
      if (c < c0 - 3 || c > c1 + 3) { this._remove(m); this.chunks.delete(c); }
    }
    // terrain tiles, nearest first
    const tx0 = Math.floor((px - R - 100) / TILE), tx1 = Math.floor((px + R + 100) / TILE);
    const tz0 = Math.floor((pz - R - 100) / TILE), tz1 = Math.floor((pz + R + 100) / TILE);
    const want = [];
    const lim = (R + 100) * (R + 100);
    for (let tx = tx0; tx <= tx1; tx++) {
      for (let tz = tz0; tz <= tz1; tz++) {
        const dx = (tx + 0.5) * TILE - px, dz = (tz + 0.5) * TILE - pz;
        const d = dx * dx + dz * dz;
        if (d > lim) continue;
        const key = tx + ',' + tz;
        if (!this.tiles.has(key)) want.push([d, tx, tz, key]);
      }
    }
    if (want.length) {
      want.sort((a, b) => a[0] - b[0]);
      for (let n = 0; n < want.length && built < budget; n++) {
        const [, tx, tz, key] = want[n];
        this.tiles.set(key, this._add(buildTile(road, this.theme, tx, tz, win, this.density)));
        built++;
      }
    }
    const far = (R + 280) * (R + 280);
    for (const [key, m] of this.tiles) {
      const dx = m.userData.ax + TILE / 2 - px, dz = m.userData.az + TILE / 2 - pz;
      if (dx * dx + dz * dz > far) { this._remove(m); this.tiles.delete(key); }
    }
    return want.length - built > 0 ? want.length : 0;
  }

  // Build everything in range right now (used while the loading screen is up).
  prime(px, pz, hint) {
    for (let n = 0; n < 400; n++) if (this.update(px, pz, hint, 6) === 0 && n > 2) break;
  }

  // Move the drawing origin to (x,z).
  rebase(x, z) {
    this.origin.x = x;
    this.origin.z = z;
    for (const m of this.group.children) {
      m.position.set(m.userData.ax - x, 0, m.userData.az - z);
      m.updateMatrix();
    }
  }

  dispose() {
    for (const m of [...this.group.children]) this._remove(m);
    this.chunks.clear();
    this.tiles.clear();
    this.scene.remove(this.group);
    this.mat.dispose();
  }
}
