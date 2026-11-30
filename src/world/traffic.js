// Traffic: cars that keep to their lanes at steady speeds. They appear beyond view
// distance, are recycled once far behind, slow for the car ahead, and can be hit.
import * as THREE from 'three';
import { DS } from './road.js';

const tmp = { x: 0, y: 0, z: 0, th: 0, slope: 0 };

export class Traffic {
  // makeMesh(index) -> { mesh, length } gives a ready low-detail car
  constructor(scene, road, makeMesh, seed = 1) {
    this.scene = scene;
    this.road = road;
    this.makeMesh = makeMesh;
    this.cars = [];
    this.target = 0;
    this.n = 0;
    let a = seed >>> 0 || 1;
    this.rnd = () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; };
    this.hits = 0;
    this.near = 0; // close passes without contact
  }

  setCount(n) {
    this.target = n;
    while (this.cars.length > n) this._remove(this.cars.length - 1);
  }

  _remove(k) {
    const t = this.cars[k];
    this.scene.remove(t.mesh);
    this.cars.splice(k, 1);
  }

  _laneSpeed(lane) {
    const tr = this.road.theme.traffic || { base: 21, spread: 0 };
    // lanes nearer the middle of the road are faster (lane.k counts outward from the middle)
    return (tr.base + tr.spread * (this.road.lanesPerSide - 1 - lane.k)) * (0.9 + this.rnd() * 0.2);
  }

  _spawn(playerS, view, anywhere) {
    const road = this.road;
    const lane = road.lanes[Math.floor(this.rnd() * road.lanes.length)];
    // oncoming cars always start ahead; same-direction cars ahead or behind
    const ahead = lane.dir < 0 || this.rnd() < 0.6;
    const span = anywhere ? view * (0.25 + this.rnd() * 1.1) : view * (1.02 + this.rnd() * 0.35);
    const s = playerS + (ahead ? span : -span);
    for (const o of this.cars) if (o.lane === lane && Math.abs(o.s - s) < 28) return;
    const made = this.makeMesh(this.n++);
    const t = { s, lane, speed: this._laneSpeed(lane), want: 0, mesh: made.mesh, len: made.length, bump: 0 };
    t.want = t.speed;
    made.mesh.rotation.order = 'YXZ';
    this.scene.add(made.mesh);
    this.cars.push(t);
  }

  // car = player physics state. Returns the closing speed of a hit this frame, or 0.
  update(dt, car, view, origin, first = false) {
    const road = this.road;
    const playerS = car.loc.i * DS + car.loc.along;
    for (let tries = 0; this.cars.length < this.target && tries < 3; tries++) this._spawn(playerS, view, first);
    let hit = 0;
    for (let k = this.cars.length - 1; k >= 0; k--) {
      const t = this.cars[k];
      // slow for the car ahead in the same lane
      let want = t.want;
      for (const o of this.cars) {
        if (o === t || o.lane !== t.lane) continue;
        const gap = (o.s - t.s) * t.lane.dir;
        if (gap > 0 && gap < 10 + t.speed * 0.9) want = Math.min(want, o.speed * 0.98);
      }
      // and for the player
      const ds = (playerS - t.s) * t.lane.dir, dl = t.lane.lat - car.loc.lat;
      if (t.lane.dir > 0 && ds > 0 && ds < 8 + t.speed * 0.8 && Math.abs(dl) < 2.1) want = Math.min(want, Math.max(0, car.v * 0.95));
      t.speed += (want - t.speed) * Math.min(1, dt * (want < t.speed ? 2.5 : 0.6));
      if (t.bump > 0) t.bump -= dt;
      t.s += t.speed * t.lane.dir * dt;

      const rel = t.s - playerS;
      if (rel < -(view + 90) || rel > view * 1.45 + 90) { this._remove(k); continue; }

      // a close pass: the player and this car cross side by side with a small gap, no touch
      const gapSide = Math.abs(dl) - (car.spec.half + 0.92);
      if (t.prev != null && t.prev * rel < 0 && t.bump <= 0 && gapSide >= 0 && gapSide < 2.2 && Math.abs(car.v - t.speed * t.lane.dir) > 5) this.near++;
      t.prev = rel;

      // contact with the player
      const reach = (t.len + car.spec.len) / 2;
      if (Math.abs(rel) < reach && Math.abs(dl) < car.spec.half + 0.92) {
        const closing = car.v - t.speed * t.lane.dir; // positive when the player runs into its back / head-on
        const side = dl > 0 ? -1 : 1; // push the player away from the traffic car
        const over = car.spec.half + 0.92 - Math.abs(dl);
        const th = car.loc.th, sx = Math.sin(th), sz = -Math.cos(th);
        if (Math.abs(rel) < reach - 0.7 && over < 0.9) {
          // side swipe: slide apart
          car.x += sx * side * over;
          car.z += sz * side * over;
          car.vLat *= 0.3;
          car.v *= 0.985;
          hit = Math.max(hit, 2);
        } else if (t.bump <= 0) {
          const front = rel * (car.v >= 0 ? 1 : -1) > 0;
          if (front && closing > 1) {
            hit = Math.max(hit, closing);
            if (t.lane.dir > 0) { car.v = t.speed * 0.8; t.speed = Math.min(t.speed + closing * 0.45, 70); }
            else { car.v = -Math.min(6, closing * 0.15); t.speed *= 0.3; }
            t.bump = 0.5;
            this.hits++;
          } else if (!front && closing < -1) {
            // traffic ran into the player from behind
            car.v += Math.min(6, -closing * 0.4);
            t.speed = Math.max(0, car.v * 0.8);
            t.bump = 0.5;
            hit = Math.max(hit, -closing * 0.5);
          }
        }
      }

      road.at(t.s, t.lane.lat, tmp);
      t.mesh.position.set(tmp.x - origin.x, tmp.y + 0.02, tmp.z - origin.z);
      t.mesh.rotation.set(-Math.atan(tmp.slope) * t.lane.dir, Math.PI / 2 - tmp.th + (t.lane.dir < 0 ? Math.PI : 0), 0);
    }
    return hit;
  }

  dispose() {
    for (const t of this.cars) this.scene.remove(t.mesh);
    this.cars.length = 0;
  }
}

export const trafficMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });
