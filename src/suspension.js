// Suspension: each wheel is a spring and damper under one corner of the body.
// The body can rise and fall, pitch (nose up/down) and roll (lean), driven by the
// ground under each wheel and by accelerating, braking and cornering.
import { clamp } from './util.js';

// wheels: [{ pivot, r, ... }] from the car visual. spec: susF (Hz), susZ (damping 0-1),
// travel (m each way), hcg (height of the centre of mass, m), wb, half.
export function makeSuspension(spec, wheels) {
  return {
    spec, z: 0, vz: 0, p: 0, vp: 0, r: 0, vr: 0, bottom: 0,
    corners: wheels.map((w) => {
      if (w.baseY == null) w.baseY = w.pivot.position.y;
      return { x: w.pivot.position.x, z: w.pivot.position.z, w, g: 0, gPrev: 0, xc: 0 };
    }),
  };
}

// bump(x, z, fine) -> ground height offset at a world point (or null on smooth roads)
// ground(x, z, localZ) -> how far the road under that wheel is above (+) or below (-) the car's own flat
// underside there, so each wheel follows crests and dips instead of cutting into them or hanging in the air
export function stepSuspension(s, car, bump, dt, ground) {
  const sp = s.spec, wn = 2 * Math.PI * sp.susF, zeta = sp.susZ, travel = sp.travel;
  const cs = Math.cos(car.yaw), sn = Math.sin(car.yaw);
  const base = bump ? bump(car.x, car.z, false) : 0;
  for (const c of s.corners) {
    c.gPrev = c.g;
    const wx = car.x + c.x * cs + c.z * sn, wz = car.z - c.x * sn + c.z * cs;
    c.g = (bump ? bump(wx, wz, true) - base : 0) + (ground ? ground(wx, wz, c.z) : 0);
  }
  const rp2 = (sp.wb / 2) * (sp.wb / 2), rr2 = (sp.half * 0.85) * (sp.half * 0.85);
  const aLong = clamp(car.aLong || 0, -25, 25), aLat = clamp((car.yawRate || 0) * car.v, -30, 30);
  const n = Math.max(1, Math.ceil(dt / 0.006)), h = dt / n;
  let bottom = 0;
  for (let k = 0; k < n; k++) {
    let fz = 0, tp = 0, tr = 0;
    for (const c of s.corners) {
      const corner = s.z + s.p * c.z + s.r * c.x;
      const cornerV = s.vz + s.vp * c.z + s.vr * c.x;
      const xc = c.g - corner; // + = spring squeezed
      const xv = (c.g - c.gPrev) / Math.max(dt, 1e-4) - cornerV;
      let f = wn * wn * xc + 2 * zeta * wn * xv;
      // bump stops at the end of the travel
      if (xc > travel) { f += wn * wn * 7 * (xc - travel); bottom = Math.max(bottom, xc - travel); }
      else if (xc < -travel) f += wn * wn * 7 * (xc + travel);
      fz += f / 4;
      tp += (f * c.z) / 4;
      tr += (f * c.x) / 4;
      c.xc = xc;
    }
    s.vz += fz * h;
    s.vp += ((tp + aLong * sp.hcg) / rp2) * h;
    s.vr += ((tr + aLat * sp.hcg) / rr2) * h;
    s.z += s.vz * h;
    s.p += s.vp * h;
    s.r += s.vr * h;
  }
  s.z = clamp(s.z, -0.4, 0.4);
  s.p = clamp(s.p, -0.16, 0.16);
  s.r = clamp(s.r, -0.16, 0.16);
  if (!isFinite(s.z + s.p + s.r)) { s.z = s.vz = s.p = s.vp = s.r = s.vr = 0; }
  s.bottom = bottom;
}

// Put the result on the car model: body height and lean, and each wheel on the ground.
export function applySuspension(s, visual, baseY, slopePitch, yaw) {
  visual.position.y = baseY + s.z;
  visual.rotation.set(slopePitch - s.p, yaw, s.r);
  const t = s.spec.travel;
  // c.w.up: room above the tyre on real models (see models.js); the wheel never rises past it
  for (const c of s.corners) c.w.pivot.position.y = c.w.baseY + clamp(c.xc, -t, Math.min(t, c.w.up ?? t));
}

export function restWheels(visual) {
  for (const w of visual.userData.wheels) if (w.baseY != null) w.pivot.position.y = w.baseY;
}
