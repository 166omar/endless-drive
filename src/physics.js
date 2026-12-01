// Driving model. Power-limited acceleration, drag that sets the real top speed,
// grip-limited cornering with downforce, a simple slide, and guard rails that
// scrub speed and turn the car back along the road.
import { clamp } from './util.js';

// Player handling settings (1 = the car's own value). Changed from the Settings screen.
export const tune = { steer: 1, grip: 1, brake: 1, drift: false };
const NEUTRAL = { steer: 1, grip: 1, brake: 1, drift: false };

export function makeCar(spec, visual) {
  return {
    spec, visual,
    x: 0, y: 0, z: 0, yaw: 0, v: 0, vLat: 0, steer: 0, pitch: 0, roll: 0,
    wheelSpin: 0, gear: 1, rpm: 0, slip: 0, braking: 0, hint: 0, hit: 0, nosTank: 1, nosOn: false,
    loc: { i: 0, along: 0, lat: 0, y: 0, slope: 0, th: 0 },
    dist: 0, top: 0,
  };
}

export function placeOnRoad(c, road, i, lat = 0) {
  const th = road.th(i);
  c.x = road.x(i) + Math.sin(th) * lat;
  c.z = road.z(i) - Math.cos(th) * lat;
  c.y = road.y(i);
  c.yOff = 0;
  c.yaw = Math.PI / 2 - th;
  c.v = 0; c.vLat = 0; c.steer = 0; c.pitch = 0; c.roll = 0;
  c.hint = i;
  road.locate(c.x, c.z, i, c.loc);
}

const wrap = (a) => {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
};

export function stepCar(c, inp, dt, road) {
  const tn = c.bot ? NEUTRAL : tune; // computer drivers use the car as it comes
  const sp = c.spec, loc = c.loc;
  const v = c.v, av = Math.abs(v), dir = v >= 0 ? 1 : -1;
  const roadYaw = Math.PI / 2 - loc.th;
  const rel = wrap(c.yaw - roadYaw); // angle between car and road
  const onRoad = Math.abs(loc.lat) < road.hw - 0.2;
  // loose surfaces (dirt): less grip and more drag, less so for off-road cars
  const sd = road.theme && road.theme.surface, off = sp.offroad || 0;
  const surf = (onRoad ? 1 : sd ? 0.9 : 0.72) * (sd ? sd.grip + (1 - sd.grip) * 0.8 * off : 1 - 0.08 * off);

  // --- along the car
  let a = 0;
  if (inp.throttle > 0 && v > -0.5) a += inp.throttle * Math.min(sp.aMax, sp.pw / Math.max(av, 3));
  else if (av > 0.2) a -= dir * (0.5 + 0.01 * av);
  // NOS: a burst of extra shove while the tank lasts; it refills slowly when not in use
  c.nosOn = false;
  if (sp.nos > 0) {
    if (inp.nos && inp.throttle > 0 && c.nosTank > 0.02 && v > 2) { c.nosOn = true; a += 2.4 + sp.nos * 0.7; c.nosTank = Math.max(0, c.nosTank - dt / (2.5 + sp.nos * 0.7)); }
    else if (!inp.nos) c.nosTank = Math.min(1, c.nosTank + dt / 18);
  }
  if (inp.brake > 0) {
    if (v > 0.6) a -= inp.brake * (sp.brake * tn.brake + sp.dfK * v * v * 0.5);
    else if (inp.throttle === 0) a -= inp.brake * 4.5; // reverse
  }
  if (inp.handbrake && av > 0.3) a -= dir * 5.5;
  a -= sp.cd * v * av * (c.nosOn ? 0.86 : 1);
  if (av > 0.2) a -= dir * (onRoad ? 0.25 : sd ? 0.9 * (1 - 0.6 * off) : 2.2);
  // on a rough track, short stiff suspension keeps bottoming out and scrubs speed
  if (sd && av > 0.2) a -= dir * (sd.drag * (1 - 0.8 * off) + sd.rough * av * 0.09 * Math.max(0, 1 - (sp.travel || 0.06) / 0.24));
  a -= 9.81 * loc.slope * Math.cos(rel) * 0.55;
  // rocks: a wall of resistance the car has to out-climb. Suspension and off-road
  // ability lower it; if the engine cannot beat it, the car is stuck.
  const rockFn = road.theme && road.theme.rock;
  c.rock = rockFn ? rockFn(c.x, c.z) : 0;
  c.stuck = false;
  if (c.rock > 0.02 && !c.winch) {
    const wall = c.rock * (9.5 - 7.5 * Math.min(1, sp.climb || 0));
    if (av > 0.35) { a -= dir * (wall + c.rock * av * 1.3 * (1 - 0.75 * Math.min(1, sp.climb || 0))); c.stuck = inp.throttle > 0.2 && av < 0.8 && c.rock > 0.2; }
    else if (Math.abs(a) <= wall) { c.stuck = inp.throttle > 0.2 || inp.brake > 0.2; a = 0; c.v = 0; }
    else a -= Math.sign(a) * wall;
  }
  if (c.winch) {
    // the winch drags the car forward at walking pace; throttle helps it, brake holds the car still
    const want = inp.brake > 0.3 ? 0 : 2.6 + inp.throttle * 1.8;
    c.v = v + clamp(want - v, -8 * dt, 5 * dt);
  }
  else c.v += a * dt;
  if (c.v < -9) c.v = -9;
  if (!c.winch && inp.throttle === 0 && inp.brake === 0 && Math.abs(c.v) < 0.25 && Math.abs(loc.slope) < 0.06) c.v = 0;

  // --- steering
  const steerMax = (sp.maxSteer * tn.steer) / (1 + av * sp.steerFall * (tn.drift ? 0.6 : 1));
  const target = inp.steer * steerMax;
  c.steer += (target - c.steer) * Math.min(1, dt * (Math.abs(target) > Math.abs(c.steer) ? 7 * tn.steer : 11));
  const yawWant = (c.v * Math.tan(c.steer)) / sp.wb;
  // drift mode: the rear lets go when you turn in hard, and throttle keeps it sliding
  const drifting = tn.drift && av > 7 && (Math.abs(inp.steer) > 0.25 || Math.abs(c.vLat) > 1.2);
  const aLat = (sp.grip * tn.grip * (tn.drift ? 0.86 : 1) + sp.dfK * v * v) * surf * (inp.handbrake ? 0.8 : 1);
  const yawMax = aLat / Math.max(av, 5);
  const yawRate = clamp(yawWant, -yawMax, yawMax) * (inp.handbrake ? 1.35 : drifting ? 1.5 : 1);
  c.yaw += yawRate * dt;
  // slide outward when turning hard; more with the handbrake
  const slideGain = inp.handbrake ? 0.34 : drifting ? 0.5 + inp.throttle * 0.45 : 0.05, hold = inp.handbrake ? 1.6 : drifting ? 1.0 : 6.5 * surf;
  c.vLat += (-yawRate * av * slideGain - c.vLat * hold) * dt;
  c.slip = Math.abs(c.vLat) + Math.max(0, Math.abs(yawWant) - yawMax) * av * 0.6;

  // --- move
  const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
  const sx = Math.cos(c.yaw), sz = -Math.sin(c.yaw);
  const mx = (fx * c.v + sx * c.vLat) * dt, mz = (fz * c.v + sz * c.vLat) * dt;
  c.x += mx;
  c.z += mz;
  c.dist += Math.hypot(mx, mz);
  road.locate(c.x, c.z, c.hint, loc);
  c.hint = loc.i;

  // --- guard rails
  const limit = road.barrier - sp.half - 0.08;
  c.hit = 0;
  if (Math.abs(loc.lat) > limit) {
    const side = Math.sign(loc.lat), over = Math.abs(loc.lat) - limit;
    const rsx = Math.sin(loc.th), rsz = -Math.cos(loc.th);
    c.x -= rsx * side * over;
    c.z -= rsz * side * over;
    loc.lat = side * limit;
    // speed into the rail
    const into = (fx * c.v + sx * c.vLat) * rsx * side + (fz * c.v + sz * c.vLat) * rsz * side;
    if (into > 0) {
      c.hit = into;
      const rel2 = wrap(c.yaw - (Math.PI / 2 - loc.th));
      const ahead = Math.abs(rel2) < Math.PI / 2;
      const want = ahead ? 0 : Math.PI;
      c.yaw -= wrap(rel2 - want) * Math.min(1, 0.25 + into * 0.04);
      c.v *= 1 - Math.min(0.5, into * 0.022);
      c.vLat *= -0.3;
    }
  }

  // --- body attitude
  const bumpFn = road.theme && road.theme.bump, edge = Math.abs(loc.lat) - road.hw;
  // The car sits exactly on the road surface. Only the extras (rough ground, dropping onto the
  // shoulder) are eased in. Easing the whole height made the car lag behind hills: at 300 km/h
  // it sank half a metre into climbs and floated half a metre over descents.
  const offT = (bumpFn ? bumpFn(c.x, c.z, false) * (edge > 0 ? Math.max(0.3, 1 - edge / 2.8) : 1) : 0) - (edge > 0 ? 0.42 * Math.min(1, edge / 2.8) : 0);
  c.yOff = (c.yOff || 0) + (offT - (c.yOff || 0)) * Math.min(1, dt * 14);
  c.y = loc.y + c.yOff;
  const pitchT = -Math.atan(loc.slope) * Math.cos(rel); // squat, dive and lean come from the suspension
  c.pitch += (pitchT - c.pitch) * Math.min(1, dt * (7 + Math.abs(c.v) * 0.12)); // follow crests faster at speed
  const rollT = 0;
  c.aLong = a;
  c.yawRate = yawRate;
  c.roll += (rollT - c.roll) * Math.min(1, dt * 6);
  c.wheelSpin += c.v * dt;
  c.braking = inp.brake > 0 && v > 0.6 ? 1 : 0;
  if (c.v > c.top) c.top = c.v;

  // --- gears (for sound and the display)
  const n = sp.gears;
  if (n <= 1) { c.gear = 1; c.rpm = clamp(av / sp.topSpeed, 0, 1); }
  else {
    const f = Math.pow(clamp(av / sp.topSpeed, 0, 1), 0.8) * n;
    const gNow = clamp(Math.ceil(f) || 1, 1, n);
    c.gear = c.v < -0.3 ? 0 : gNow;
    c.rpm = clamp(0.28 + 0.72 * (f - (gNow - 1)), 0, 1);
    if (av < 1) c.rpm = inp.throttle > 0 ? 0.4 : 0.12;
  }
}

// Self-driving input: aim at a point further up the road. Used for tests and traffic.
export function autoInput(c, road, out, wantSpeed) {
  const look = Math.max(3, Math.round((8 + Math.abs(c.v) * 0.55) / 4));
  const i = c.loc.i + look;
  const tx = road.x(i), tz = road.z(i);
  const ang = Math.atan2(tx - c.x, tz - c.z);
  const err = wrap(ang - c.yaw);
  out.steer = clamp(err * 2.6, -1, 1);
  // slow for the bend ahead
  let bend = 0;
  for (let k = 2; k < 40; k += 2) bend = Math.max(bend, Math.abs(wrap(road.th(c.loc.i + k + 2) - road.th(c.loc.i + k))) / 8);
  const vSafe = Math.sqrt((c.spec.grip * 0.7) / Math.max(bend, 1e-4));
  const vT = Math.min(wantSpeed, vSafe);
  out.throttle = c.v < vT ? 1 : 0;
  out.brake = c.v > vT + 4 ? 1 : 0;
  out.handbrake = false;
  return out;
}
