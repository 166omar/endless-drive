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
const PAINT = /paint|carpaint|body(?!.*glass)|coque|karosserie/i;

// entry = manifest row, def = the car's own measurements, paintHex = chosen colour or null
// A small sky gradient for reflections when the caller does not pass its own environment texture.
let ownEnv = null;
function skyEnv() {
  if (ownEnv) return ownEnv;
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128;
  const x = cv.getContext('2d');
  const g = x.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, '#6f9fd8'); g.addColorStop(0.45, '#cfe0f0'); g.addColorStop(0.5, '#8a8f86'); g.addColorStop(1, '#2a2d2e');
  x.fillStyle = g; x.fillRect(0, 0, 256, 128);
  x.fillStyle = 'rgba(255,255,255,.6)';
  for (const [cx, cy, w, h] of [[40, 30, 50, 10], [110, 22, 64, 12], [190, 36, 52, 10]]) { x.beginPath(); x.ellipse(cx, cy, w / 2, h / 2, 0, 0, Math.PI * 2); x.fill(); }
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
  const painted = new Map();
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
      if (!isPaint || paintHex == null) return m;
      if (!painted.has(m)) { const cm = m.clone(); cm.color.setHex(paintHex); if (cm.map && entry.keepPaintTexture !== true) cm.map = null; painted.set(m, cm); }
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
        if (m.roughness < 0.6) { m.envMap = envTex; m.envMapIntensity = m.metalness > 0.5 ? 0.9 : 0.7; m.needsUpdate = true; }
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
    const corners = new Map();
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
      if (entry.groundWheels !== false) pivot.position.y = sz.y / 2;
      wheels.push({ pivot, spinner, front: key[1] === 'F', r: Math.max(0.2, sz.y / 2), left: key[0] === 'L' });
    }
  }

  group.userData = {
    wheels, brakeMat: new THREE.MeshBasicMaterial(), model: true, painted: [...painted.values()],
    half: def.W / 2, wb: def.wb, length: def.L, height: def.H, tris: Math.round(tris), credit: entry.credit || '',
  };
  return group;
}

export function disposeModel(group) {
  for (const m of group.userData.painted || []) m.dispose();
  group.userData.brakeMat.dispose();
}
