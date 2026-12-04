// Optional real 3D models. If models/index.json lists a file for a car, that model
// replaces the generated car (on Medium and High graphics). Each entry:
//   "h01": { "file": "h01.glb", "flip": false, "yaw": 0, "paint": ["CarPaint"],
//            "hide": ["Logo_front"], "credit": "Title by Author, CC BY 4.0, https://..." }
// Only use models whose licence allows it, and keep the credit line.
import * as THREE from 'three';

let manifest = null, loaderP = null;
const cache = new Map();

export async function modelManifest() {
  if (manifest) return manifest;
  try {
    const r = await fetch('models/index.json', { cache: 'no-cache' });
    manifest = r.ok ? await r.json() : {};
  } catch (e) {
    manifest = {};
  }
  return manifest;
}

function gltfLoader() {
  if (!loaderP) loaderP = import('../../vendor/addons/loaders/GLTFLoader.js').then((m) => new m.GLTFLoader());
  return loaderP;
}

const BADGE = /logo|badge|emblem|brand|decal_?logo|licen[cs]e_?plate_?text/i;
const WHEEL = /wheel|tyre|tire|rim(?![a-z])/i;
const CALIPER = /caliper|calliper|brake/i;
const PAINT = /paint|carpaint|body(?!.*glass)|coque|karosserie/i;

// entry = manifest row, def = the car's own measurements, paintHex = chosen colour or null
// A small sky gradient for reflections when the caller does not pass its own environment texture.
let ownEnv = null;
function skyEnv() {
  if (ownEnv) return ownEnv;
  // a photo-studio look: bright ceiling with light panels, grey walls, dark floor
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 256;
  const x = cv.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, '#ffffff'); g.addColorStop(0.18, '#e9edf2'); g.addColorStop(0.42, '#aab2bd'); g.addColorStop(0.5, '#5a6068'); g.addColorStop(0.56, '#2c2f33'); g.addColorStop(1, '#111214');
  x.fillStyle = g; x.fillRect(0, 0, 512, 256);
  x.fillStyle = '#ffffff';
  for (const [a, b, w, h] of [[60, 40, 90, 26], [220, 30, 120, 30], [400, 44, 80, 24]]) x.fillRect(a, b, w, h);
  ownEnv = new THREE.CanvasTexture(cv);
  ownEnv.mapping = THREE.EquirectangularReflectionMapping;
  ownEnv.colorSpace = THREE.SRGBColorSpace;
  return ownEnv;
}

// env = optional equirect/cube texture for reflections (default: a built-in sky) -- used on shiny materials
export async function loadCarModel(entry, def, paintHex, env) {
  const loader = await gltfLoader();
  const url = /^(https?:|\/)/.test(entry.file) ? entry.file : 'models/' + entry.file;
  if (!cache.has(url)) cache.set(url, loader.loadAsync(url));
  const gltf = await cache.get(url);
  const src = gltf.scene.clone(true);
  // materials are shared between clones, so copy the ones we recolour
  const group = new THREE.Group();
  const holder = new THREE.Group();
  holder.add(src);
  group.add(holder);

  // 1) orientation: nose toward +z
  src.updateMatrixWorld(true);
  let box = new THREE.Box3().setFromObject(src);
  let size = box.getSize(new THREE.Vector3());
  let yaw = ((entry.yaw || 0) * Math.PI) / 180;
  if (entry.yaw == null && size.x > size.z * 1.15) yaw = Math.PI / 2;
  if (entry.flip) yaw += Math.PI;
  holder.rotation.y = yaw;
  holder.updateMatrixWorld(true);
  // 2) scale to the real length, sit on the ground, centre it
  box = new THREE.Box3().setFromObject(holder);
  size = box.getSize(new THREE.Vector3());
  const k = (entry.length || def.L) / Math.max(size.z, 1e-6);
  holder.scale.setScalar(k);
  holder.updateMatrixWorld(true);
  box = new THREE.Box3().setFromObject(holder);
  const c = box.getCenter(new THREE.Vector3());
  const zMid = (def.wb / 2 + def.fo) - def.L / 2; // where the generated car's middle sits
  holder.position.set(-c.x, -box.min.y + (entry.lift || 0), -c.z + zMid);
  holder.updateMatrixWorld(true);

  // 3) hide badges, recolour the paint
  const hide = (entry.hide || []).map((s) => s.toLowerCase());
  const paintNames = (entry.paint || []).map((s) => s.toLowerCase());
  const painted = new Map(), fin = entry.finish || null;
  let tris = 0;
  src.traverse((o) => {
    const name = (o.name || '').toLowerCase();
    if (hide.includes(name) || (BADGE.test(o.name || '') && entry.keepBadges !== true)) { o.visible = false; return; }
    if (!o.isMesh) return;
    tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const out = mats.map((m) => {
      const mn = (m.name || '').toLowerCase();
      if (BADGE.test(m.name || '') || hide.includes(mn)) { o.visible = false; return m; }
      const isPaint = paintNames.length ? paintNames.includes(mn) : PAINT.test(m.name || '');
      if (!isPaint || (paintHex == null && !fin)) return m;
      if (!painted.has(m)) {
        const cm = m.clone();
        if (paintHex != null) { cm.color.setHex(paintHex); if (cm.map && entry.keepPaintTexture !== true) cm.map = null; }
        // "finish": deep metallic paint under a clear coat, lit mostly by reflections (like a studio render)
        if (fin && cm.isMeshStandardMaterial) {
          // strong colours take a deep metallic look; white, grey and black stay closer to solid paint so they do not turn to chrome
          const mx = Math.max(cm.color.r, cm.color.g, cm.color.b), sat = mx > 0 ? (mx - Math.min(cm.color.r, cm.color.g, cm.color.b)) / mx : 0;
          cm.metalness = fin.metal ?? 0.4 + 0.5 * sat; cm.roughness = fin.rough ?? 0.32; if ('clearcoat' in cm) { cm.clearcoat = fin.coat ?? 0.45; cm.clearcoatRoughness = 0.04; } cm.userData.shine = fin.shine ?? 1.5;
        }
        painted.set(m, cm);
      }
      return painted.get(m);
    });
    o.material = Array.isArray(o.material) ? out : out[0];
  });

  // reflections: give shiny PBR materials an environment map (once per shared material)
  const envTex = env || (typeof document !== 'undefined' ? skyEnv() : null);
  if (envTex) {
    src.traverse((o) => {
      if (!o.isMesh) return;
      for (const m of (Array.isArray(o.material) ? o.material : [o.material])) {
        if (!m || m.envMap || m.userData._env || !(m.isMeshStandardMaterial)) continue;
        m.userData._env = true;
        if (m.roughness < 0.6) { m.envMap = envTex; m.envMapIntensity = m.userData.shine || (m.metalness > 0.5 ? 0.9 : 0.7); m.needsUpdate = true; }
        // dark glass for cars with a studio finish (source materials are shared, so change each only once)
        if (fin && fin.glass !== false && m.transparent && /glass/i.test(m.name || '') && !/break|brake|tail|rear/i.test(m.name || '')) {
          if (/head/i.test(m.name)) { m.color.set(0x101418); m.opacity = 0.6; } else { m.color.set(0x050608); m.opacity = 0.82; }
          m.envMapIntensity = 1.2;
        }
      }
    });
  }

  // 4) wheels: gather the wheel parts at each corner so they can spin and steer
  const wheels = [];
  const found = [];
  const names = entry.wheels ? Object.values(entry.wheels).flat().map((s) => s.toLowerCase()) : null;
  const pick = (o) => (names ? names.includes((o.name || '').toLowerCase()) : WHEEL.test(o.name || '') && !/steering|well|arch|house|caliper|brake/i.test(o.name || ''));
  const walk = (o) => { if (o !== src && o.visible && pick(o)) { found.push(o); return; } for (const ch of o.children) walk(ch); };
  walk(src);
  if (found.length >= 2 && entry.wheels !== false) {
    const corners = new Map(), calipers = [];
    for (const o of found) {
      const b = new THREE.Box3().setFromObject(o);
      if (b.isEmpty()) continue;
      const cc = b.getCenter(new THREE.Vector3()), sz = b.getSize(new THREE.Vector3());
      // a part spanning the whole axle belongs to no single corner
      if (sz.x > def.W * 0.6) {
        // both wheels of an axle in one part: it can spin but not steer
        const pivot = new THREE.Group(), spinner = new THREE.Group();
        pivot.position.copy(cc);
        pivot.add(spinner);
        group.add(pivot);
        pivot.updateMatrixWorld(true);
        spinner.attach(o);
        wheels.push({ pivot, spinner, front: false, r: Math.max(0.2, sz.y / 2), left: false });
        continue;
      }
      const key = (cc.x > 0 ? 'L' : 'R') + (cc.z > zMid ? 'F' : 'B');
      if (!corners.has(key)) corners.set(key, { parts: [], box: new THREE.Box3() });
      corners.get(key).parts.push(o);
      corners.get(key).box.union(b);
    }
    for (const [key, cn] of corners) {
      const cc = cn.box.getCenter(new THREE.Vector3()), sz = cn.box.getSize(new THREE.Vector3());
      const pivot = new THREE.Group(), spinner = new THREE.Group();
      pivot.position.copy(cc);
      pivot.add(spinner);
      group.add(pivot);
      pivot.updateMatrixWorld(true);
      for (const o of cn.parts) spinner.attach(o);
      // stand every wheel on the ground: some models leave a wheel a few centimetres in the air or sunk
      // brake calipers sitting inside this wheel follow it (steering, suspension) without spinning
      const near = cn.box.clone().expandByScalar(0.03);
      src.traverse((o) => {
        if (!o.isMesh || !o.visible || !CALIPER.test(o.name || '') || /light|lamp|glass/i.test(o.name || '')) return;
        const ob = new THREE.Box3().setFromObject(o);
        if (!ob.isEmpty() && near.containsPoint(ob.getCenter(new THREE.Vector3()))) calipers.push([pivot, o]);
      });
      const w = { pivot, spinner, front: key[1] === 'F', r: Math.max(0.2, sz.y / 2), left: key[0] === 'L', cx: cc.x, cz: cc.z, top: cc.y + sz.y / 2, wid: sz.x, arch: Infinity };
      wheels.push(w);
      if (entry.groundWheels !== false) w.lower = sz.y / 2 - pivot.position.y; // applied after the arch is measured
    }
    for (const [pivot, o] of calipers) pivot.attach(o);
    // room above each tyre: the lowest piece of body straight over the wheel. The wheel may rise only that far,
    // so a hard bump or lean cannot push the tyre through the fender.
    const cornerW = wheels.filter((w) => w.cx != null), v = new THREE.Vector3();
    if (cornerW.length) src.traverse((o) => {
      if (!o.isMesh || !o.visible) return;
      const P = o.geometry.attributes.position;
      for (let i = 0; i < P.count; i++) {
        v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld);
        for (const w of cornerW) if (v.y > w.top - w.r * 0.25 && v.y < w.arch && Math.abs(v.x - w.cx) < w.wid * 0.35 && Math.abs(v.z - w.cz) < w.r * 0.35) w.arch = v.y;
      }
    });
    for (const w of cornerW) {
      // stand every wheel on the ground: some models leave a wheel a few centimetres in the air or sunk
      if (w.lower != null) { w.pivot.position.y += w.lower; w.top += w.lower; }
      w.up = isFinite(w.arch) ? Math.max(0.03, w.arch - w.top - 0.01) : undefined;
    }
  }

  // 5) steering wheel: a part named "steering_wheel" turns with the steering; the driver's eyes sit behind it
  let steer = null, eye = null;
  const swObj = src.getObjectByName('steering_wheel');
  if (swObj) {
    const pts = [], v3 = new THREE.Vector3();
    swObj.updateWorldMatrix(true, true);
    swObj.traverse((o) => { if (!o.isMesh) return; const P = o.geometry.attributes.position, step = Math.max(1, Math.floor(P.count / 1500)); for (let i = 0; i < P.count; i += step) pts.push(v3.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld).clone()); });
    if (pts.length > 8) {
      const mean = new THREE.Vector3(); for (const p of pts) mean.add(p); mean.divideScalar(pts.length);
      // the wheel's axis is the direction in which its points spread least
      let xx = 0, xy = 0, xz = 0, yy = 0, yz = 0, zz = 0;
      for (const p of pts) { const a = p.x - mean.x, b = p.y - mean.y, c2 = p.z - mean.z; xx += a * a; xy += a * b; xz += a * c2; yy += b * b; yz += b * c2; zz += c2 * c2; }
      const tr = xx + yy + zz, axis = new THREE.Vector3(0.1, 0.4, -0.9).normalize();
      for (let it = 0; it < 60; it++) { const { x, y, z } = axis; axis.set((tr - xx) * x - xy * y - xz * z, -xy * x + (tr - yy) * y - yz * z, -xz * x - yz * y + (tr - zz) * z).normalize(); }
      if (axis.z > 0) axis.negate(); // point it at the driver (toward the back of the car)
      // centre: middle of the rim's extent across the wheel plane
      const u = new THREE.Vector3(1, 0, 0).addScaledVector(axis, -axis.x).normalize(), w2 = new THREE.Vector3().crossVectors(axis, u);
      let u0 = 1e9, u1 = -1e9, w0 = 1e9, w1 = -1e9, am = 0;
      for (const p of pts) { v3.subVectors(p, mean); const a = v3.dot(u), b = v3.dot(w2); if (a < u0) u0 = a; if (a > u1) u1 = a; if (b < w0) w0 = b; if (b > w1) w1 = b; am += v3.dot(axis); }
      const centre = mean.clone().addScaledVector(u, (u0 + u1) / 2).addScaledVector(w2, (w0 + w1) / 2);
      const pivot = new THREE.Group();
      pivot.position.copy(centre);
      group.add(pivot);
      pivot.updateMatrixWorld(true);
      pivot.attach(swObj);
      steer = { obj: pivot, axis };
      eye = centre.clone().addScaledVector(axis, 0.5);
      eye.y = Math.min(def.H - 0.14, Math.max(eye.y + 0.05, centre.y + 0.14));
    }
  }
  // models with no steering wheel of their own ("wheel": true or [x, y, z] in the manifest) get a plain one, on the right
  if (!steer && entry.wheel) {
    const at = Array.isArray(entry.wheel) ? entry.wheel : [-def.W * 0.18, (def.cowlH || def.H * 0.7) - 0.02, def.wb / 2 + def.fo - (def.cowlF || 0.3) * def.L - 0.36];
    if (!Array.isArray(entry.wheel) && typeof entry.wheel === 'object') { at[0] = entry.wheel.x ?? at[0]; at[1] += entry.wheel.dy || 0; at[2] += entry.wheel.dz || 0; }
    const tilt = new THREE.Group(), spin = new THREE.Group(), sm = new THREE.MeshLambertMaterial({ color: 0x1a1c20 });
    tilt.position.set(at[0], at[1], at[2]);
    tilt.rotation.x = 0.38;
    const geos = [new THREE.TorusGeometry(0.165, 0.017, 8, 28), new THREE.BoxGeometry(0.3, 0.035, 0.014), new THREE.BoxGeometry(0.035, 0.16, 0.014), new THREE.CylinderGeometry(0.045, 0.045, 0.03, 14), new THREE.CylinderGeometry(0.022, 0.022, 0.3, 8)];
    const ps = geos.map((gg) => new THREE.Mesh(gg, sm));
    ps[2].position.y = -0.08; ps[3].rotation.x = Math.PI / 2; ps[4].rotation.x = Math.PI / 2; ps[4].position.z = 0.15;
    for (let i = 0; i < 4; i++) spin.add(ps[i]);
    tilt.add(spin, ps[4]); group.add(tilt);
    steer = { obj: spin, axis: new THREE.Vector3(0, 0, -1), own: [sm, ...geos] };
    eye = new THREE.Vector3(at[0], Math.min(def.H - 0.14, at[1] + 0.2), at[2] - 0.5);
  }
  if (entry.eye) eye = new THREE.Vector3(entry.eye[0], entry.eye[1], entry.eye[2]);
  if (eye && entry.eyeDy) eye.y += entry.eyeDy; // manifest: raise or lower the driver's eyes

  // Some models have solid windows (no glass material). Look ahead from the driver's eyes: any solid material that
  // blocks the view is noted, and the game makes it see-through while the driver's-seat camera is on.
  const blockers = [];
  if (eye && !entry.noBlock) {
    group.updateMatrixWorld(true);
    const ray = new THREE.Raycaster(), dir = new THREE.Vector3(), hits = new Map(), targets = [];
    src.traverse((o) => { if (o.isMesh && o.visible) targets.push(o); }); // (the steering wheel has left src by now, so it is not counted)
    ray.far = 4;
    for (const yaw of [-0.3, -0.15, 0, 0.15, 0.3]) for (const pitch of [0.06, 0.14]) {
      dir.set(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
      ray.set(eye, dir);
      const h = ray.intersectObjects(targets, false).find((x) => { const m = Array.isArray(x.object.material) ? x.object.material[x.face?.materialIndex || 0] : x.object.material; x._m = m; return m && !m.transparent && x.distance > 0.45; });
      if (h) hits.set(h._m, (hits.get(h._m) || 0) + 1);
    }
    for (const [m, n] of hits) if (n >= 4) blockers.push(m);
  }

  group.userData = {
    wheels, brakeMat: new THREE.MeshBasicMaterial(), model: true, painted: [...painted.values()], steer, eye, blockers,
    half: def.W / 2, wb: def.wb, length: def.L, height: def.H, tris: Math.round(tris), credit: entry.credit || '',
  };
  return group;
}

export function disposeModel(group) {
  for (const m of group.userData.painted || []) m.dispose();
  group.userData.brakeMat.dispose();
  for (const o of group.userData.steer?.own || []) o.dispose();
}
