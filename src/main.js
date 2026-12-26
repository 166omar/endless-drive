import * as THREE from 'three';
import { save, persist, QUALITY, TRAFFIC_CAP } from './save.js';
import { EndlessWorld } from './world/endless.js';
import alpine from './world/themes/alpine.js';
import highway from './world/themes/highway.js';
import trail from './world/themes/trail.js';
import wild from './world/themes/wild.js';
import city from './world/themes/city.js';
import { Post, PlanarReflection } from './fx/post.js';
import { makeSuspension, stepSuspension, applySuspension, restWheels } from './suspension.js';
import { Traffic, trafficMaterial } from './world/traffic.js';
import { CARS, CATEGORIES, carById, UPGRADES, MAX_LEVEL, upgradeCost, tunedSpec } from './cars/index.js';
import { buildCar, disposeCar, setCarQuality, buildTrafficGeometry } from './cars/generator.js';
import { modelManifest, loadCarModel, disposeModel } from './cars/models.js';
import { makeCar, placeOnRoad, stepCar, autoInput, tune } from './physics.js';
import { initInput, readInput } from './input.js';
import { startEngine, stopEngine, updateEngine, setMuted, setSkid, ENGINES, startMusic, stopMusic, musicPlaying } from './audio.js';
import { clamp, Geo, mulberry32 } from './util.js';

const $ = (id) => document.getElementById(id);

// ---------- always landscape ----------
// The game never asks you to turn the phone. Where the browser allows it, the screen is
// locked to landscape; where it does not, an upright phone gets the game drawn a quarter
// turn round, with sizes and touch positions swapped to match.
let turned = false;
function fitOrientation() {
  const small = Math.min(window.innerWidth, window.innerHeight) < 820;
  turned = small && window.innerHeight > window.innerWidth;
  document.documentElement.classList.toggle('rot', turned);
}
// On a turned screen the browser cannot scroll the lists (its scrolling follows the real screen axes), so drag them by hand.
{
  let drag = null;
  addEventListener('pointerdown', (e) => {
    if (!turned || !e.target.closest || e.target.closest('input, select')) return;
    const el = e.target.closest('#carList, .sheet .box, .tabs');
    if (el) drag = { el, x: e.clientX, y: e.clientY, moved: false, id: e.pointerId };
  }, true);
  addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 8) return;
    drag.moved = true; drag.x = e.clientX; drag.y = e.clientY;
    if (drag.el.classList.contains('tabs')) drag.el.scrollLeft -= dy; else drag.el.scrollTop += dx;
  }, true);
  const end = () => {
    if (drag && drag.moved) {
      // the finger was scrolling, not tapping: swallow the click that follows
      const stop = (c) => { c.stopPropagation(); c.preventDefault(); };
      addEventListener('click', stop, { capture: true, once: true });
      setTimeout(() => removeEventListener('click', stop, true), 350);
    }
    drag = null;
  };
  addEventListener('pointerup', end, true);
  addEventListener('pointercancel', end, true);
}
const VW = () => (turned ? window.innerHeight : window.innerWidth);
const VH = () => (turned ? window.innerWidth : window.innerHeight);
const PX = (e) => (turned ? e.clientY : e.clientX);
const PY = (e) => (turned ? -e.clientX : e.clientY);
// ask the phone itself to go landscape (works in Chrome on Android once full screen)
function lockLandscape() {
  if (!matchMedia('(pointer: coarse)').matches) return;
  const el = document.documentElement;
  const go = () => { try { screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape').catch(() => {}); } catch (e) { /* not supported */ } };
  try {
    if (!document.fullscreenElement && el.requestFullscreen) el.requestFullscreen({ navigationUI: 'hide' }).then(go).catch(go);
    else go();
  } catch (e) { go(); }
}
fitOrientation();
const params = new URLSearchParams(location.search);
if (params.get('q') && QUALITY[params.get('q')]) save.quality = params.get('q');
if (params.get('car')) save.carId = params.get('car');
const THEMES = { alpine, highway, trail, wild, city };
if (params.get('map') && THEMES[params.get('map')]) save.map = params.get('map');
let THEME = THEMES[save.map] || alpine;

// ---------- renderer ----------
const canvas = $('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: save.quality !== 'low', powerPreference: 'high-performance' });
const camera = new THREE.PerspectiveCamera(62, 1, 0.3, 2600);
camera.layers.enable(1); // layer 1: things left out of the road's mirror picture (rain)
const ULTRA = save.quality === 'ultra';
if (ULTRA) { renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.25; }
// Medium and above: every driving frame goes through the glow and colour-grade pass (src/fx/post.js),
// and maps with a wet road get a mirror picture of the scene to reflect.
const FXQ = save.quality !== 'low' && params.get('fx') !== '0';
const post = FXQ ? new Post(renderer, { levels: save.quality === 'medium' ? 4 : 5, samples: 4 }) : null;
const refl = FXQ ? new PlanarReflection(renderer, post.type) : null;
const REFL_SCALE = { medium: 0.4, high: 0.5, ultra: 0.7 }[save.quality] || 0.4;
const bufSize = new THREE.Vector2();
// the look of an ordinary daytime map: a gentle film grade and a little glow
const DAY_LOOK = { aces: ULTRA, exposure: ULTRA ? 1.25 : 1, bloom: ULTRA ? 0.18 : 0.24, threshold: ULTRA ? 1.9 : 0.9, knee: 0.3, sat: 1.1, contrast: 1.07, shadow: [0.95, 0.99, 1.06], high: [1.05, 1.01, 0.95], vignette: 0.24, grain: 0.012 };
const DAY_LIGHT = { hemi: [0xdfeeff, 0x6b6f5c, 1.15], sun: [0xfff3dc, 2.0] };
let fx = null; // extra scenery and lighting that a map brings (Night City)
function resize() {
  fitOrientation();
  const q = QUALITY[save.quality];
  let pr = Math.min(devicePixelRatio || 1, q.pr);
  // Ultra: full device resolution, but never more than about 4K worth of pixels
  if (q.maxPx) pr = Math.min(pr, Math.sqrt(q.maxPx / Math.max(1, VW() * VH())));
  renderer.setPixelRatio(pr);
  renderer.setSize(VW(), VH(), false);
  camera.aspect = VW() / VH();
  camera.updateProjectionMatrix();
  gCam.aspect = camera.aspect;
  gCam.updateProjectionMatrix();
  if (post) {
    renderer.getDrawingBufferSize(bufSize);
    post.setSize(bufSize.x, bufSize.y);
    refl.setSize(bufSize.x * REFL_SCALE, bufSize.y * REFL_SCALE);
  }
}

// ---------- driving scene ----------
const scene = new THREE.Scene();
scene.background = new THREE.Color(THEME.sky.fog);
scene.fog = new THREE.Fog(THEME.sky.fog, 100, 250);
const hemi = new THREE.HemisphereLight(0xdfeeff, 0x6b6f5c, 1.15);
const sun = new THREE.DirectionalLight(0xfff3dc, 2.0);
sun.position.set(...THEME.sun);
scene.add(hemi, sun, sun.target);
// High graphics: the car casts a real shadow on the road
const SHADOWS = save.quality === 'high' || ULTRA;
// Ultra: a bigger, sharper shadow map that covers nearby traffic as well as the player's car
const SH_EXT = ULTRA ? 38 : 7;
const SH_RES = ULTRA ? Math.min(4096, renderer.capabilities.maxTextureSize) : 1024;
if (SHADOWS) {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  sun.castShadow = true;
  sun.shadow.mapSize.set(SH_RES, SH_RES);
  const sc = sun.shadow.camera;
  sc.left = -SH_EXT; sc.right = SH_EXT; sc.top = SH_EXT; sc.bottom = -SH_EXT; sc.near = 1; sc.far = ULTRA ? 130 : 90;
  sc.updateProjectionMatrix();
  sun.shadow.bias = ULTRA ? -0.0002 : -0.0004;
  sun.shadow.normalBias = ULTRA ? 0.05 : 0.03;
}
// Ultra: prefiltered sky for car reflections, built once from a procedural gradient dome with a bright sun
const carEnv = ULTRA ? (() => {
  const es = new THREE.Scene(), g = new THREE.SphereGeometry(50, 48, 24);
  const top = new THREE.Color(THEME.sky.top), hor = new THREE.Color(THEME.sky.horizon), gnd = new THREE.Color(0x3a3d36), c = new THREE.Color();
  const pos = g.attributes.position, col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / 50;
    if (y >= 0) c.copy(hor).lerp(top, Math.pow(y, 0.5)).multiplyScalar(1.6);
    else c.copy(hor).multiplyScalar(0.5).lerp(gnd, Math.min(1, -y * 3));
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  es.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, toneMapped: false })));
  const sd = new THREE.Mesh(new THREE.SphereGeometry(4, 16, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(14, 12.5, 10), toneMapped: false }));
  sd.position.set(...THEME.sun).normalize().multiplyScalar(44);
  es.add(sd);
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(es, 0.02);
  pm.dispose();
  g.dispose();
  return rt.texture;
})() : null;
const sunDir = new THREE.Vector3(...THEME.sun).normalize(), sunUp = new THREE.Vector3(0, 1, 0), sunR = new THREE.Vector3(), sunU = new THREE.Vector3();
const castAll = (v) => { if (SHADOWS) v.traverse((o) => { if (o.isMesh && !o.userData.glass) o.castShadow = true; }); };
// sky dome with a top-to-horizon gradient
function buildSky(THEME) {
  const g = new THREE.SphereGeometry(1800, ULTRA ? 64 : 20, ULTRA ? 32 : 10);
  const top = new THREE.Color(THEME.sky.top), hor = new THREE.Color(THEME.sky.horizon), c = new THREE.Color();
  const pos = g.attributes.position, col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const t = clamp(pos.getY(i) / 1800, 0, 1);
    c.copy(hor).lerp(top, Math.pow(t, 0.55));
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
  m.renderOrder = -1;
  // far mountain ranges and a few clouds, so the horizon is never empty
  const far = new Geo(), rnd = mulberry32(77);
  const hz = new THREE.Color(THEME.sky.horizon), ridge = [hz.r * 0.62, hz.g * 0.72, hz.b * 0.86], ridge2 = [hz.r * 0.78, hz.g * 0.85, hz.b * 0.94];
  for (const [rad, col, hi] of [[1750, ridge2, 300], [1600, ridge, 210]]) {
    const n = 72;
    let prev = null;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2, h = 40 + rnd() * hi * (0.4 + 0.6 * Math.abs(Math.sin(a * 2.3 + rad)));
      const p = [Math.cos(a) * rad, i === n ? first : h, Math.sin(a) * rad];
      if (i === 0) var first = h;
      if (prev) far.quad2([prev[0], -260, prev[2]], [p[0], -260, p[2]], p, prev, col);
      prev = p;
    }
  }
  const cloud = THEME.sky.cloud || [0.97, 0.98, 1];
  for (let c = 0; c < 18; c++) {
    const a = rnd() * Math.PI * 2, rad = 900 + rnd() * 600, y = 380 + rnd() * 320;
    const cx = Math.cos(a) * rad, cz = Math.sin(a) * rad;
    for (let k = 0; k < 4; k++) far.box(cx + (rnd() - 0.5) * 190, y + (rnd() - 0.5) * 26, cz + (rnd() - 0.5) * 190, 110 + rnd() * 120, 22 + rnd() * 26, 90 + rnd() * 90, cloud, rnd() * 3);
  }
  const fm = new THREE.Mesh(far.build(), new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, depthWrite: false }));
  fm.renderOrder = -1;
  m.add(fm);
  return m;
}
let sky = buildSky(THEME);
scene.add(sky);
// Sky, light and colour grade follow the map being driven.
function applyLook() {
  const lg = THEME.light || DAY_LIGHT;
  hemi.color.setHex(lg.hemi[0]); hemi.groundColor.setHex(lg.hemi[1]); hemi.intensity = lg.hemi[2];
  sun.color.setHex(lg.sun[0]); sun.intensity = lg.sun[1];
  sunDir.set(...THEME.sun).normalize();
  sun.position.copy(sunDir);
  scene.remove(sky);
  sky.traverse((o) => { if (o.isMesh) { o.geometry.dispose(); o.material.dispose(); } });
  sky = buildSky(THEME);
  scene.add(sky);
  if (post) post.setLook(THEME.look || DAY_LOOK);
}
// Car paint is lit mostly by a bright studio reflection; at night that is turned down while driving.
function carShine() {
  if (!visual) return;
  const k = (state === 'drive' || state === 'paused' || state === 'loading') && THEME.carShine ? THEME.carShine : 1;
  visual.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (!m || m.envMapIntensity == null || !m.envMap) continue;
      if (m.userData._shine == null) m.userData._shine = m.envMapIntensity;
      m.envMapIntensity = m.userData._shine * k;
    }
  });
}
// soft shadow patch under the car
const blob = (() => {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 64;
  const x = cv.getContext('2d'), gr = x.createRadialGradient(32, 32, 4, 32, 32, 32);
  gr.addColorStop(0, 'rgba(0,0,0,.55)');
  gr.addColorStop(0.6, 'rgba(0,0,0,.35)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = gr;
  x.fillRect(0, 0, 64, 64);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthWrite: false }));
  m.rotation.order = 'YXZ';
  return m;
})();
scene.add(blob);
// tyre smoke: a small pool of soft puffs reused over and over
const smoke = (() => {
  const cv = document.createElement('canvas');
  cv.width = cv.height = 32;
  const x = cv.getContext('2d'), gr = x.createRadialGradient(16, 16, 1, 16, 16, 16);
  gr.addColorStop(0, 'rgba(255,255,255,.9)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr;
  x.fillRect(0, 0, 32, 32);
  const tex = new THREE.CanvasTexture(cv), pool = [];
  for (let i = 0; i < 22; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0 }));
    s.visible = false;
    scene.add(s);
    pool.push(s);
  }
  let k = 0, acc = 0;
  return {
    step(dt, on, x0, y0, z0) {
      acc += dt;
      if (on && acc > 0.035) {
        acc = 0;
        const s = pool[k++ % pool.length];
        s.position.set(x0 + (Math.random() - 0.5) * 1.5, y0 + 0.3, z0 + (Math.random() - 0.5) * 1.5);
        s.userData.life = 1;
        s.visible = true;
      }
      for (const s of pool) {
        if (!s.visible) continue;
        s.userData.life -= dt * 1.1;
        if (s.userData.life <= 0) { s.visible = false; continue; }
        s.material.opacity = s.userData.life * 0.42;
        s.scale.setScalar(1.2 + (1 - s.userData.life) * 4.5);
        s.position.y += dt * 1.2;
      }
    },
    clear() { for (const s of pool) s.visible = false; },
  };
})();

// ---------- showroom scene (menus) ----------
const garage = new THREE.Scene();
garage.background = new THREE.Color(0x0b1220);
garage.add(new THREE.HemisphereLight(0xffffff, 0x4a5568, 1.6));
const gSun = new THREE.DirectionalLight(0xffffff, 2.0);
gSun.position.set(3, 6, 4);
garage.add(gSun);
const gFloor = new THREE.Mesh(new THREE.CircleGeometry(7, 40), new THREE.MeshLambertMaterial({ color: 0x1a2436 }));
gFloor.rotation.x = -Math.PI / 2;
garage.add(gFloor);
const gRing = new THREE.Mesh(new THREE.RingGeometry(6.6, 7, 48), new THREE.MeshBasicMaterial({ color: 0xffb020 }));
gRing.rotation.x = -Math.PI / 2;
gRing.position.y = 0.01;
garage.add(gRing);
const gCam = new THREE.PerspectiveCamera(36, 1, 0.3, 100);
let gAngle = 0.7, gDrag = null, gSpin = true;

// ---------- state ----------
let state = 'loading';
let world = null, worldKey = '';
let traffic = null, trafficFresh = false;
// the car's driving figures with its upgrades applied
let specKey = '', specVal = null;
function curSpec() {
  const u = save.upg[def.id] || {}, k = def.id + JSON.stringify(u);
  if (k !== specKey) { specKey = k; specVal = tunedSpec(def, u); }
  return specVal;
}
let sus = null; // suspension state for the car on screen
// tokens: 1 per metre drifted, 50 for a close pass; a crash halves what this drive has earned.
// They are added to the saved total when you go back to the main menu.
let runTokens = 0, chain = 0, chainGap = 0, crashWait = 0, nearSeen = 0, speedRate = 0;
function pop(text, kind) {
  const el = $('hPop');
  el.textContent = text;
  el.className = 'pop on ' + kind;
  clearTimeout(pop.t);
  pop.t = setTimeout(() => { el.className = 'pop ' + kind; }, 1400);
}
// Tokens earned on a drive go into the bank whenever you leave the driving screen.
function bankTokens() {
  if (race.on) return; // race points are settled at the finish
  if (runTokens >= 1) { const n = Math.floor(runTokens); save.tokens = (save.tokens || 0) + n; persist(); toast('Banked ' + n.toLocaleString() + ' tokens'); }
  runTokens = 0;
  chain = 0;
}
function crash() {
  if (crashWait > 0) return;
  crashWait = 1.5;
  const lost = Math.ceil(runTokens / 2);
  runTokens -= lost;
  chain = 0;
  if (lost > 0) pop('Crash  -' + lost.toLocaleString(), 'bad');
}
const startLat = () => (THEME.trackColor ? 0 : world.road.lanes[world.road.lanesPerSide - 1].lat); // outer left lane, or the middle of open ground
const trafficCount = () => (THEME.noTraffic ? 0 : Math.min(save.traffic | 0, TRAFFIC_CAP[save.quality]));
function applyTune() {
  tune.steer = save.tune.steer;
  tune.grip = save.tune.grip;
  tune.brake = save.tune.brake;
  tune.drift = save.drift === 'on';
  $('hDrift').classList.toggle('on', tune.drift);
}
// traffic uses the game's own cars (no ordinary cars), in low detail
function makeTrafficMesh(n) {
  const pool = CARS.filter((c) => ['hyper', 'super', 'rally', 'gt', 'drift'].includes(c.cat) && !c.lock);
  const c = pool[(n * 7 + 3) % pool.length];
  const paint = n % 3 === 0 ? c.def.paint : PAINTS[(n * 5) % PAINTS.length];
  const mesh = new THREE.Mesh(buildTrafficGeometry(c.def, paint, c.id), trafficMaterial);
  mesh.castShadow = ULTRA;
  return { mesh, length: c.def.L };
}
let car = null; // physics state
let def = carById(save.carId);
let visual = null;
let camMode = save.cam || 0, camYaw = 0;
let auto = params.get('auto') === '1';
const autoOut = { steer: 0, throttle: 0, brake: 0, handbrake: false };
const camLoc = { i: 0, along: 0, lat: 0, y: 0, slope: 0, th: 0 };

let modelToken = 0;
const dropVisual = (v) => { v.parent?.remove(v); if (v.userData.model) disposeModel(v); else disposeCar(v); };
// swap in a real 3D model for this car when one is listed (not on Low graphics)
async function upgradeToModel() {
  const token = ++modelToken, d = def;
  const test = params.get('testModel');
  const entry = test ? { file: test, flip: params.get('flip') === '1' } : (await modelManifest())[d.id];
  if (!entry || (save.quality === 'low' && !test)) return;
  try {
    const m = await loadCarModel(entry, d.def, save.paint[d.id] ?? (entry.repaint ? d.def.paint : null));
    if (token !== modelToken || d !== def) { disposeModel(m); return; }
    const parent = visual.parent, pos = visual.position.clone(), rot = visual.rotation.clone();
    dropVisual(visual);
    visual = m;
    visual.rotation.order = 'YXZ';
    castAll(visual);
    parent?.add(visual);
    visual.position.copy(pos);
    visual.rotation.copy(rot);
    if (car) car.visual = visual;
    cockpitGlass();
    carShine();
  } catch (e) {
    console.warn('Model for ' + d.id + ' could not be loaded, keeping the built-in car.', e);
  }
}
function setVisual() {
  if (visual) dropVisual(visual);
  setCarQuality(save.quality, carEnv);
  visual = buildCar(def.def, save.paint[def.id]);
  visual.rotation.order = 'YXZ';
  castAll(visual);
  (state === 'drive' || state === 'paused' ? scene : garage).add(visual);
  if (visual.parent === garage) { visual.position.set(0, 0, 0); visual.rotation.set(0, 0, 0); }
  blob.scale.set(def.def.W * 1.5, def.def.L * 1.25, 1);
  if (car) { car.spec = curSpec(); car.visual = visual; }
  upgradeToModel();
}

function show(name) {
  for (const s of document.querySelectorAll('.screen')) s.classList.toggle('on', s.id === name);
}
function toast(msg, ms = 2200) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('on');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('on'), ms);
}
const speedUnit = () => (save.units === 'mph' ? 2.23694 : 3.6);
const unitName = () => (save.units === 'mph' ? 'mph' : 'km/h');
const distText = (m) => (save.units === 'mph' ? (m / 1609.34).toFixed(1) + ' mi' : (m / 1000).toFixed(1) + ' km');

// ---------- menu ----------
// credit lines for any real 3D models in use (their licences require it)
async function renderCredits() {
  const m = await modelManifest();
  const lines = [...new Set(Object.values(m).map((e) => e.credit).filter(Boolean))];
  $('credits').hidden = !lines.length;
  $('creditList').replaceChildren(...lines.map((t) => { const d = document.createElement('div'); d.textContent = t; return d; }));
}
function toMenu() {
  setTimeout(() => window.__offerUpdate && window.__offerUpdate(), 0);
  finishRace(true);
  bankTokens();
  if (car) savePos();
  stopEngine();
  stopMusic();
  state = 'menu'; cockpitGlass(); carShine();
  garage.add(visual);
  restWheels(visual);
  visual.position.set(0, 0, 0);
  visual.rotation.set(0, 0, 0);
  for (const w of visual.userData.wheels) if (w.front) w.pivot.rotation.y = 0;
  $('pause').classList.remove('on');
  renderCredits();
  $('mCarName').textContent = def.name;
  $('mMap').textContent = THEME.name;
  $('mMapName').textContent = THEME.name;
  const b = save.best;
  $('mBest').textContent = b.dist > 0 ? 'Longest drive ' + distText(b.dist) + ' · Fastest ' + Math.round(b.top * speedUnit()) + ' ' + unitName() : 'Road code ' + save.seed;
  $('mTok').textContent = 'Bank ' + (save.tokens || 0).toLocaleString() + ' tokens';
  $('mBank').textContent = (save.tokens || 0).toLocaleString() + ' tokens';
  show('menu');
}

// ---------- car picker ----------
const PAINTS = [0xc8102e, 0xf06a1a, 0xf2c200, 0x8fd11a, 0x1b7a3a, 0x1d4ed8, 0x38bdf8, 0x7c3aed, 0xf4f4f2, 0x9aa3ad, 0x2a2d33, 0x111214];
let pickCat = 'all', pickBrand = 'all', cameFrom = 'menu';
function toCars(from) {
  finishRace(true); // changing car mid-race counts as giving up
  cameFrom = from;
  state = 'cars'; carShine();
  garage.add(visual);
  restWheels(visual);
  visual.position.set(0, 0, 0);
  visual.rotation.set(0, 0, 0);
  $('pause').classList.remove('on');
  show('cars');
  renderPicker();
}
function renderPicker() {
  const cats = [{ id: 'all', name: 'All cars' }, { id: 'fav', name: 'Favourites' }, ...CATEGORIES];
  $('catTabs').replaceChildren(...cats.map((c) => {
    const b = document.createElement('button');
    b.className = 'tab' + (pickCat === c.id ? ' on' : '');
    b.textContent = c.name;
    b.onclick = () => { pickCat = c.id; pickBrand = 'all'; renderPicker(); };
    return b;
  }));
  const inCat = CARS.filter((c) => pickCat === 'all' || (pickCat === 'fav' ? save.favs.includes(c.id) : c.cat === pickCat));
  const brands = ['all', ...[...new Set(inCat.map((c) => c.brand))].sort()];
  $('brandTabs').replaceChildren(...brands.map((br) => {
    const b = document.createElement('button');
    b.className = 'tab' + (pickBrand === br ? ' on' : '');
    b.textContent = br === 'all' ? 'All brands' : br;
    b.onclick = () => { pickBrand = br; renderPicker(); };
    return b;
  }));
  // typing in the search box looks through every car, whatever tab is open
  const q = ($('carSearch').value || '').trim().toLowerCase();
  const cname = (id) => (CATEGORIES.find((k) => k.id === id) || {}).name || '';
  const list = q ? CARS.filter((c) => (c.name + ' ' + c.brand + ' ' + cname(c.cat)).toLowerCase().includes(q)) : inCat.filter((c) => pickBrand === 'all' || c.brand === pickBrand);
  const rows = list.map((c) => {
    const b = document.createElement('div');
    b.className = 'car' + (c.id === def.id ? ' on' : '');
    b.setAttribute('role', 'button');
    const sw = document.createElement('span');
    sw.className = 'sw';
    sw.style.background = '#' + (save.paint[c.id] ?? c.def.paint).toString(16).padStart(6, '0');
    const nm = document.createElement('span');
    nm.className = 'nm';
    const bn = document.createElement('b'), bi = document.createElement('i');
    bn.textContent = c.model;
    if (isLocked(c)) { const lk = document.createElement('span'); lk.className = 'lk'; lk.textContent = c.lock ? 'LOCKED' : c.price.toLocaleString(); bn.append(lk); }
    bi.textContent = c.brand;
    nm.append(bn, bi);
    const v = document.createElement('span');
    v.className = 'v';
    v.textContent = Math.round((c.row.v / 3.6) * speedUnit()) + ' ' + unitName();
    const fav = document.createElement('button');
    fav.className = 'fav' + (save.favs.includes(c.id) ? ' on' : '');
    fav.textContent = save.favs.includes(c.id) ? '★' : '☆';
    fav.setAttribute('aria-label', 'Favourite');
    fav.onclick = (e) => {
      e.stopPropagation();
      save.favs = save.favs.includes(c.id) ? save.favs.filter((x) => x !== c.id) : [...save.favs, c.id];
      persist();
      renderPicker();
    };
    b.append(sw, nm, v, fav);
    b.onclick = () => { pickCar(c.id); };
    return b;
  });
  if (!rows.length) {
    const e = document.createElement('div');
    e.style.cssText = 'color:var(--dim);font-size:14px;padding:14px 4px';
    e.textContent = q ? 'No car matches "' + q + '".' : pickCat === 'fav' ? 'No favourites yet. Tap the star on a car to add it.' : 'No cars here yet.';
    rows.push(e);
  }
  $('carList').replaceChildren(...rows);
  $('carList').querySelector('.car.on')?.scrollIntoView({ block: 'nearest' });
  renderCarInfo();
}
function renderCarInfo() {
  $('cBrand').textContent = def.brand;
  $('cDrive').textContent = isLocked(def) ? (def.lock ? 'Unlock' : 'Buy') : 'Drive';
  $('cName').textContent = def.model;
  const r = def.row;
  const stat = [['Top speed', Math.round((r.v / 3.6) * speedUnit()) + ' ' + unitName()], ['0–100 km/h', r.t0.toFixed(1) + ' s'], ['Power', r.hp + ' hp'], ['Weight', r.kg + ' kg'], ['Drive', { rwd: 'Rear', awd: 'All-wheel', fwd: 'Front' }[r.drv] || 'Rear'], ['Engine', ENGINES[curSpec().audio]?.name || '']];
  $('cStats').replaceChildren(...stat.flatMap(([k, v]) => {
    const a = document.createElement('span'), b = document.createElement('b');
    a.textContent = k;
    b.textContent = v;
    return [a, b];
  }));
  const cur = save.paint[def.id] ?? def.def.paint;
  $('swatches').replaceChildren(...[def.def.paint, ...PAINTS.filter((p) => p !== def.def.paint)].slice(0, 12).map((p) => {
    const b = document.createElement('button');
    b.style.background = '#' + p.toString(16).padStart(6, '0');
    b.className = p === cur ? 'on' : '';
    b.setAttribute('aria-label', 'Paint colour');
    b.onclick = () => { save.paint[def.id] = p; persist(); setVisual(); renderPicker(); };
    return b;
  }));
}
function pickCar(id) {
  def = carById(id);
  save.carId = def.id;
  persist();
  setVisual();
  renderPicker();
}

// ---------- driving ----------
function savePos() {
  if (!car) return;
  save.pos = { seed: save.seed, map: THEME.id, i: car.loc.i };
  if (car.dist > save.best.dist) save.best.dist = car.dist;
  if (car.top > save.best.top) save.best.top = car.top;
  persist();
}
function startDrive() {
  if (isLocked(def)) { openUnlock(); return; }
  lockLandscape();
  show('loading');
  state = 'loading';
  setTimeout(() => {
    const q = QUALITY[save.quality];
    const key = THEME.id + '|' + save.seed + '|' + save.quality;
    let startI = params.get('s') ? Math.round(+params.get('s') / 4) : save.pos && save.pos.seed === save.seed && (save.pos.map || 'alpine') === THEME.id ? save.pos.i : 0;
    if (!world || worldKey !== key) {
      if (world) world.dispose();
      world = new EndlessWorld(scene, THEME, save.seed, q);
      worldKey = key;
      if (fx) { fx.dispose(); fx = null; }
      if (THEME.makeFx) {
        fx = THEME.makeFx({ scene, road: world.road, view: q.view, level: save.quality, aniso: Math.min(8, renderer.capabilities.getMaxAnisotropy()) });
        world.mat.dispose();
        world.mat = fx.ground;
      }
      applyLook();
      scene.fog.near = q.view * (THEME.fogNear ?? 0.42);
      scene.fog.far = q.view * (THEME.fogFar ?? 0.98);
      scene.fog.color.setHex(THEME.sky.fog);
      scene.background.setHex(THEME.sky.fog);
      car = null;
      if (traffic) traffic.dispose();
      traffic = new Traffic(scene, world.road, makeTrafficMesh, save.seed);
    }
    if (!car) {
      car = makeCar(curSpec(), visual);
      placeOnRoad(car, world.road, startI, startLat());
    } else { car.spec = curSpec(); car.visual = visual; }
    world.rebase(Math.round(car.x), Math.round(car.z));
    world.prime(car.x, car.z, car.hint);
    traffic.setCount(trafficCount());
    const hasNos = curSpec().nos > 0;
    $('hNos').hidden = !hasNos;
    $('hNosBar').hidden = !hasNos;
    star.nextAt = params.get('star') ? car.dist + 150 : (Math.floor(car.dist / 10000) + 1) * 10000;
    star.active = false;
    if (star.mesh) star.mesh.visible = false;
    if (pendingRace) { beginRace(pendingRace); pendingRace = 0; }
    $('hWinch').hidden = !THEME.winch;
    releaseWinch();
    sus = null;
    nearSeen = traffic.near;
    chain = 0;
    trafficFresh = traffic.cars.length === 0;
    smoke.clear();
    applyTune();
    scene.add(visual);
    camYaw = car.yaw;
    snapCam = true;
    resize();
    state = 'drive'; cockpitGlass(); carShine();
    show('hud');
    $('hUnit').textContent = unitName();
    startEngine(curSpec().audio, curSpec().voice);
    startMusic(save.music);
    setMuted(save.sound !== 'on');
    setTimeout(() => { $('hint').style.opacity = 0; }, 6000);
  }, 60);
}
let snapCam = false;
function pause() {
  if (state !== 'drive') return;
  state = 'paused';
  bankTokens();
  releaseWinch();
  savePos();
  updateEngine(0, 0, 0);
  setSkid(0);
  stopMusic();
  setMuted(true);
  $('pause').classList.add('on');
}
function resume() {
  $('pause').classList.remove('on');
  state = 'drive'; cockpitGlass();
  setMuted(save.sound !== 'on');
  startMusic(save.music);
}

const fwd = new THREE.Vector3();
const wheelLoc = { i: 0, along: 0, lat: 0, y: 0, slope: 0, th: 0 };
// road height under one wheel, measured from the car's own underside line at that wheel
function wheelGround(wx, wz, localZ) {
  world.road.locate(wx, wz, car.hint, wheelLoc);
  return clamp(wheelLoc.y - (car.y - (car.yOff || 0) - Math.sin(car.pitch) * localZ), -0.3, 0.3);
}
const look = { id: 0, x: 0, y: 0, yaw: 0, pitch: 0, idle: 0 }; // drag-to-look state
function stepDrive(dt) {
  const inp = auto ? autoInput(car, world.road, autoOut, autoSpeed) : readInput(dt);
  const sub = Math.abs(car.v) > 45 ? 3 : 2;
  // winch: drags the car toward an anchor further up the track
  if (winch.on) {
    const dx = winch.x - car.x, dz = winch.z - car.z, dist = Math.hypot(dx, dz);
    if (dist < 4) releaseWinch('Winch released');
    else {
      let turn = Math.atan2(dx, dz) - car.yaw;
      while (turn > Math.PI) turn -= Math.PI * 2;
      while (turn < -Math.PI) turn += Math.PI * 2;
      car.yaw += turn * Math.min(1, dt * 1.4);
    }
  }
  car.winch = winch.on;
  let railHit = 0;
  for (let n = 0; n < sub; n++) { stepCar(car, inp, dt / sub, world.road); railHit = Math.max(railHit, car.hit); }
  world.update(car.x, car.z, car.hint, Math.abs(car.v) > 110 ? 4 : 1); // build further ahead when going very fast
  const o = world.origin;
  if (Math.abs(car.x - o.x) > 1200 || Math.abs(car.z - o.z) > 1200) {
    const nx = Math.round(car.x), nz = Math.round(car.z);
    camera.position.x -= nx - o.x;
    camera.position.z -= nz - o.z;
    world.rebase(nx, nz);
    smoke.clear();
  }
  let carHit = 0;
  if (traffic) { carHit = traffic.update(dt, car, QUALITY[save.quality].view, world.origin, trafficFresh); trafficFresh = false; }
  // tokens
  if (crashWait > 0) crashWait -= dt;
  if (carHit > 4 || railHit > 6) crash();
  if (traffic && traffic.near > nearSeen) {
    if (crashWait <= 0) { const gain = 50 * (traffic.near - nearSeen) * pointsMult(); runTokens += gain; pop('Close pass  +' + gain, 'good'); }
    nearSeen = traffic.near;
  }
  const sp0 = Math.abs(car.v), angle = Math.atan2(Math.abs(car.vLat), Math.max(sp0, 0.1));
  if (sp0 > 8 && angle > 0.12 && crashWait <= 0) {
    const m = Math.hypot(car.v, car.vLat) * dt; // metres covered while sliding
    chain += m;
    runTokens += m * pointsMult();
    chainGap = 0;
  } else if (chain > 0) {
    chainGap += dt;
    if (chainGap > 1.2) chain = 0;
  }
  // speed bonus: 2 tokens a second above 250 km/h, 10 a second above 300 km/h
  const kmh0 = sp0 * 3.6;
  speedRate = crashWait > 0 ? 0 : kmh0 > 300 ? 10 : kmh0 > 250 ? 2 : 0;
  runTokens += speedRate * pointsMult() * dt;
  stepStar(dt);
  if (race.on) stepRace(dt);
  // car visual
  const lx = car.x - o.x, lz = car.z - o.z;
  visual.position.set(lx, car.y + 0.03, lz);
  if (!sus || sus.visual !== visual) { sus = makeSuspension(curSpec(), visual.userData.wheels); sus.visual = visual; }
  stepSuspension(sus, car, THEME.bump || null, dt, wheelGround);
  applySuspension(sus, visual, car.y + 0.03, car.pitch, car.yaw);
  for (const w of visual.userData.wheels) {
    // Turn each wheel by what it rolled this frame, but never more than 0.55 rad a frame: past that a
    // spoked wheel strobes and seems to stand still or run backwards at high speed.
    w.spin = ((w.spin || 0) + clamp((car.v * dt) / w.r, -0.55, 0.55)) % (Math.PI * 2);
    w.spinner.rotation.x = w.spin;
    // real models have tight wheel arches: past about 18 degrees the tyre swings out through the fender
    if (w.front) w.pivot.rotation.y = visual.userData.model ? clamp(car.steer, -0.32, 0.32) : car.steer;
  }
  // steering wheel follows the steering (seen from the driver's seat, left turn = anticlockwise)
  const stw = visual.userData.steer;
  if (stw) stw.obj.quaternion.setFromAxisAngle(stw.axis, car.steer * 2.6);
  visual.userData.brakeMat.color.setHex(car.braking ? 0xff2a2a : 0x8a1010);
  blob.visible = !SHADOWS;
  if (SHADOWS) {
    let tx = lx, ty = car.y, tz = lz;
    if (ULTRA) {
      // snap the light's focus to whole shadow-map texels so shadows do not shimmer as the car moves
      const tel = (SH_EXT * 2) / SH_RES;
      sunR.crossVectors(sunUp, sunDir).normalize();
      sunU.crossVectors(sunDir, sunR);
      const a = Math.round((tx * sunR.x + ty * sunR.y + tz * sunR.z) / tel) * tel - (tx * sunR.x + ty * sunR.y + tz * sunR.z);
      const b = Math.round((tx * sunU.x + ty * sunU.y + tz * sunU.z) / tel) * tel - (tx * sunU.x + ty * sunU.y + tz * sunU.z);
      tx += sunR.x * a + sunU.x * b; ty += sunR.y * a + sunU.y * b; tz += sunR.z * a + sunU.z * b;
    }
    sun.position.set(tx + sunDir.x * 45, ty + sunDir.y * 45, tz + sunDir.z * 45);
    sun.target.position.set(tx, ty, tz);
  }
  blob.position.set(lx, car.y + 0.07, lz);
  blob.rotation.set(-Math.PI / 2 + car.pitch, car.yaw, 0);

  // winch cable, and a prompt when the car is stuck on rocks
  cable.visible = stake.visible = winch.on;
  if (winch.on) {
    const f = curSpec().len / 2, p = cable.geometry.attributes.position;
    p.setXYZ(0, lx + Math.sin(car.yaw) * f, car.y + 0.55, lz + Math.cos(car.yaw) * f);
    p.setXYZ(1, winch.x - o.x, winch.y + 0.6, winch.z - o.z);
    p.needsUpdate = true;
    stake.position.set(winch.x - o.x, winch.y + 0.4, winch.z - o.z);
  }
  if (car.stuck && !winch.on) { stuckT += dt; if (stuckT > 0.9) { stuckT = -4; pop(THEME.winch ? 'Stuck. Use the WINCH' : 'Stuck', 'bad'); } }
  else if (stuckT > 0) stuckT = 0;
  else if (stuckT < 0) stuckT = Math.min(0, stuckT + dt);

  // tyre smoke and squeal while sliding
  const slide = Math.abs(car.vLat), moving = Math.abs(car.v) > 6;
  smoke.step(dt, moving && slide > 2.4, lx - Math.sin(car.yaw) * 1.4, car.y, lz - Math.cos(car.yaw) * 1.4);
  setSkid(moving ? Math.max(0, slide - 1.2) : 0);

  // camera
  const sf = clamp(Math.abs(car.v) / 110, 0, 1);
  let d = car.yaw - camYaw;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  camYaw += d * Math.min(1, dt * (camMode === 2 ? 30 : 5.5));
  // finger or mouse drag looks around the car; it eases back behind the car when you let go
  if (!look.id && (look.yaw || look.pitch)) {
    look.idle += dt;
    if (look.idle > 1.2) { const k = Math.min(1, dt * 3.5); look.yaw -= look.yaw * k; look.pitch -= look.pitch * k; if (Math.abs(look.yaw) < 0.003 && Math.abs(look.pitch) < 0.003) look.yaw = look.pitch = 0; }
  }
  const lookYaw = camYaw + look.yaw, turned = Math.min(1, Math.abs(look.yaw) * 2 + Math.abs(look.pitch) * 2);
  fwd.set(Math.sin(lookYaw), 0, Math.cos(lookYaw));
  if (camMode === 3) {
    // driver's seat: the camera rides with the body, behind the steering wheel
    visual.updateMatrixWorld(true);
    camera.position.copy(driverEye()).applyMatrix4(visual.matrixWorld);
    qCam.setFromEuler(eCam.set(clamp(-look.pitch * 0.6, -0.5, 0.25), Math.PI + clamp(look.yaw, -2.3, 2.3), 0, 'YXZ'));
    camera.quaternion.copy(visual.quaternion).multiply(qCam);
  } else if (camMode === 2) {
    // bonnet view: just ahead of the windscreen base
    const dd = def.def, ahead = dd.wb / 2 + dd.fo - dd.cowlF * dd.L + 0.25, hy = dd.cowlH + 0.2;
    camera.position.set(lx + fwd.x * ahead, car.y + hy, lz + fwd.z * ahead);
    camera.lookAt(lx + fwd.x * 30, car.y + hy - 0.9 + Math.atan(car.loc.slope) * 30 - look.pitch * 30, lz + fwd.z * 30);
  } else {
    const reach = (camMode === 1 ? 10.5 : 6.6) + sf * 1.4;
    const back = reach * Math.cos(look.pitch), up = (camMode === 1 ? 4.2 : 2.35) + reach * Math.sin(look.pitch);
    const cx = lx - fwd.x * back, cz = lz - fwd.z * back;
    world.road.locate(cx + o.x, cz + o.z, car.hint, camLoc);
    const cy = Math.max(car.y + up, camLoc.y + 1.3);
    if (snapCam || look.id || turned > 0.02) { camera.position.set(cx, cy, cz); snapCam = false; }
    else {
      const k = 1 - Math.pow(0.0005, dt);
      camera.position.x += (cx - camera.position.x) * k;
      camera.position.z += (cz - camera.position.z) * k;
      camera.position.y += (cy - camera.position.y) * Math.min(1, dt * 6);
    }
    camera.lookAt(lx + fwd.x * 5 * (1 - turned), car.y + 1.05, lz + fwd.z * 5 * (1 - turned));
  }
  const fov = camMode === 3 ? 74 + 6 * sf * sf : 60 + 20 * sf * sf + (car.nosOn ? 7 : 0);
  const near = camMode === 3 ? 0.06 : 0.3;
  if (camera.near !== near) { camera.near = near; camera.updateProjectionMatrix(); }
  if (Math.abs(camera.fov - fov) > 0.05) { camera.fov = fov; camera.updateProjectionMatrix(); }
  sky.position.copy(camera.position);
  if (fx) fx.update(dt, performance.now() / 1000, car, visual.position.y, world.origin, camera, traffic);

  updateEngine(car.rpm, inp.throttle, clamp(Math.abs(car.v) / 100, 0, 1));
  updateHud();
}

let hSpeed = -1, hGear = -1, hTrip = '', hRev = -1, hTok = -1, hChain = -1, hNos = -1;
function updateHud() {
  const mlt = pointsMult();
  const tk = Math.floor(runTokens).toLocaleString() + (mlt > 1 ? '   x' + mlt + (doubleT > 0 ? ' (' + Math.ceil(doubleT) + ' s)' : '') : '');
  if (tk !== hTok) { hTok = tk; $('hTok').textContent = tk; }
  // NOS tank
  const nl = Math.round((car.nosTank ?? 1) * 50);
  if (nl !== hNos) { hNos = nl; $('hNosFill').style.width = nl * 2 + '%'; }
  const ch = Math.floor(chain) * 100 + speedRate;
  if (ch !== hChain) { hChain = ch; $('hChain').textContent = chain >= 3 ? 'Drift ' + Math.floor(chain) + ' m' : speedRate ? 'Speed bonus +' + speedRate + ' a second' : ''; }
  const s = Math.round(Math.abs(car.v) * speedUnit());
  if (s !== hSpeed) { hSpeed = s; $('hSpeed').textContent = s; }
  if (car.gear !== hGear) { hGear = car.gear; $('hGear').textContent = car.gear === 0 ? 'R' : car.gear; }
  const rv = Math.round(car.rpm * 20);
  if (rv !== hRev) { hRev = rv; $('hRev').style.width = rv * 5 + '%'; }
  const trip = race.on ? 'Race ' + ((car.dist - race.start) / 1000).toFixed(1) + ' / ' + race.km + ' km · You ' + Math.floor(runTokens).toLocaleString() + ' · Rival ' + Math.floor(race.bot.pts).toLocaleString()
    : distText(car.dist) + ' · top ' + Math.round(car.top * speedUnit()) + ' ' + unitName();
  if (trip !== hTrip) { hTrip = trip; $('hTrip').textContent = trip; }
}

function stepGarage(dt) {
  if (gSpin && !gDrag) gAngle += dt * 0.25;
  const wide = state === 'cars';
  const r = wide ? 11.5 : 8.4;
  gCam.position.set(Math.sin(gAngle) * r, 2.3, Math.cos(gAngle) * r);
  gCam.lookAt(0, 0.55, 0);
  // shift the car to the right of the screen when a panel covers the left
  const shift = wide ? -Math.min(0.42, 400 / VW()) * 0.5 : -0.24;
  gCam.setViewOffset(VW(), VH(), shift * VW(), wide ? -VH() * 0.1 : -VH() * 0.04, VW(), VH());
}

// ---------- loop ----------
// If a phone cannot keep up with the effects (under 22 frames a second for 6 seconds), they are
// switched off and stay off until the graphics level is changed in Settings.
let slowFor = 0;
function watchSpeed() {
  if (!post || save.fxOff || state !== 'drive') { slowFor = 0; return; }
  slowFor = fps > 0 && fps < 22 ? slowFor + 1 : 0;
  if (slowFor >= 6) { save.fxOff = true; persist(); if (fx) fx.reflectBegin(); toast('Effects turned down to keep the game smooth', 4000); }
}
function draw(t) {
  if (!post || save.fxOff) { renderer.render(scene, camera); return; }
  if (fx && fx.reflect) { fx.reflectBegin(); refl.render(scene, camera, fx.planeY); fx.reflectEnd(refl); }
  post.render(scene, camera, t / 1000);
}
let last = performance.now(), autoSpeed = 60, frames = 0, fpsT = 0, fps = 0;
function frame(t) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (t - last) / 1000);
  last = t;
  frames++;
  if (t - fpsT > 1000) { fps = (frames * 1000) / (t - fpsT); frames = 0; fpsT = t; watchSpeed(); }
  if (state === 'drive') { stepDrive(dt); draw(t); }
  else if (state === 'paused') draw(t);
  else if (state === 'menu' || state === 'cars') { stepGarage(dt); renderer.render(garage, gCam); }
}

// ---------- wiring ----------
function seg(id, key, onChange) {
  const el = $(id);
  if (!el) return; // an older copy of the page may still be loading while an update spreads
  const paint = () => { for (const b of el.children) b.classList.toggle('on', b.dataset.v === String(save[key])); };
  for (const b of el.children) b.onclick = () => { save[key] = b.dataset.v; persist(); paint(); onChange && onChange(); };
  paint();
}
let settingsFrom = 'menu', seedBefore = 0, qualityBefore = '';
function openSettings(from) {
  settingsFrom = from;
  seedBefore = save.seed;
  qualityBefore = save.quality;
  $('sSeed').value = save.seed;
  $('pause').classList.remove('on');
  $('settings').classList.add('on');
}
function closeSettings() {
  const n = clamp(Math.round(+$('sSeed').value) || save.seed, 1, 999999);
  save.seed = n;
  persist();
  $('settings').classList.remove('on');
  setMuted(save.sound !== 'on' || state !== 'drive');
  $('hUnit').textContent = unitName();
  hSpeed = -1; hTrip = '';
  resize();
  if (save.quality !== qualityBefore) {
    save.fxOff = false; // a new graphics level gets a fresh try at the effects
    // graphics level changes sharpness, shadows and materials, so restart cleanly
    try { localStorage.setItem('endlessDrive1', JSON.stringify(save)); } catch (e) { /* storage blocked */ }
    location.reload();
    return;
  }
  const changed = save.seed !== seedBefore || save.quality !== qualityBefore;
  if (settingsFrom === 'pause') {
    if (changed) { if (save.seed !== seedBefore) { save.pos = null; car = null; } startDrive(); }
    else $('pause').classList.add('on');
  } else toMenu();
}

// ---------- winch ----------
const winch = { on: false, x: 0, y: 0, z: 0 };
let stuckT = 0;
const cable = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3)), new THREE.LineBasicMaterial({ color: 0x1b1d20 }));
cable.frustumCulled = false;
cable.visible = false;
const stake = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.2, 0.16), new THREE.MeshLambertMaterial({ color: 0xd9a514 }));
stake.visible = false;
scene.add(cable, stake);
const anchorTmp = { x: 0, y: 0, z: 0, th: 0, slope: 0 };
function releaseWinch(msg) {
  if (!winch.on) return;
  winch.on = false;
  if (car) car.winch = false;
  $('hWinch').classList.remove('on');
  if (msg) toast(msg);
}
function toggleWinch() {
  if (winch.on) { releaseWinch('Winch released'); return; }
  if (!car || Math.abs(car.v) > 9) { toast('Slow down to use the winch'); return; }
  // hook onto a point 24 m further up the track
  world.road.at(car.loc.i * 4 + car.loc.along + 24, 0, anchorTmp);
  winch.x = anchorTmp.x; winch.y = anchorTmp.y + (THEME.bump ? THEME.bump(anchorTmp.x, anchorTmp.z, false) : 0); winch.z = anchorTmp.z;
  winch.on = true;
  $('hWinch').classList.add('on');
  toast('Winch hooked on. Tap WINCH again to let go.');
}

// ---------- upgrades ----------
let upgFrom = 'menu';
function openUpgrades(from) {
  upgFrom = from;
  $('uCar').textContent = def.name;
  $('uBank').textContent = (save.tokens || 0).toLocaleString();
  const u = save.upg[def.id] || {};
  $('uList').replaceChildren(...UPGRADES.map((up) => {
    const lvl = u[up.id] | 0, cost = upgradeCost(lvl), full = lvl >= MAX_LEVEL;
    const row = document.createElement('div'), txt = document.createElement('div'), nm = document.createElement('b'), ds = document.createElement('small'), pips = document.createElement('div'), btn = document.createElement('button');
    row.className = 'urow';
    txt.className = 'ut';
    nm.textContent = up.name;
    ds.textContent = up.text;
    pips.className = 'pips';
    pips.textContent = '\u25CF'.repeat(lvl) + '\u25CB'.repeat(MAX_LEVEL - lvl);
    pips.setAttribute('aria-label', 'Level ' + lvl + ' of ' + MAX_LEVEL);
    txt.append(nm, ds, pips);
    btn.className = 'btn' + (full ? '' : ' primary');
    btn.textContent = full ? 'Max' : cost.toLocaleString();
    btn.disabled = full || (save.tokens || 0) < cost;
    btn.onclick = () => {
      if ((save.tokens || 0) < cost) return;
      save.tokens -= cost;
      save.upg[def.id] = { ...u, [up.id]: lvl + 1 };
      persist();
      if (car) car.spec = curSpec();
      sus = null;
      openUpgrades(upgFrom);
    };
    row.append(txt, btn);
    return row;
  }));
  $('upg').classList.add('on');
}
function closeUpgrades() {
  $('upg').classList.remove('on');
  $('mTok').textContent = 'Bank ' + (save.tokens || 0).toLocaleString() + ' tokens';
  $('mBank').textContent = (save.tokens || 0).toLocaleString() + ' tokens';
  if (state === 'cars') renderCarInfo();
}

// ---------- points multipliers and the double-points star ----------
let doubleT = 0; // seconds of star bonus left
const pointsMult = () => (def.id === 'x01' ? 2 : 1) * (doubleT > 0 ? 2 : 1);
const star = { mesh: null, s: 0, lat: 0, active: false, nextAt: 10000 };
function starMesh() {
  if (!star.mesh) {
    const shape = new THREE.Shape();
    for (let k = 0; k < 10; k++) { const r = k % 2 ? 0.55 : 1.3, a = (k / 10) * Math.PI * 2 + Math.PI / 2; if (k) shape.lineTo(Math.cos(a) * r, Math.sin(a) * r); else shape.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
    star.mesh = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.35, bevelEnabled: false }), new THREE.MeshBasicMaterial({ color: 0xffd21f }));
    star.mesh.geometry.translate(0, 0, -0.175);
    star.mesh.visible = false;
    scene.add(star.mesh);
  }
  return star.mesh;
}
function stepStar(dt) {
  if (doubleT > 0) doubleT = Math.max(0, doubleT - dt);
  const ps = car.loc.i * 4 + car.loc.along, road = world.road;
  if (!star.active && car.dist >= star.nextAt) {
    star.active = true;
    star.s = ps + 320;
    star.lat = clamp(car.loc.lat, -road.hw + 2, road.hw - 2);
    star.nextAt += 10000;
    pop('A star is ahead: double points', 'good');
  }
  if (!star.active) return;
  const m = starMesh(), o = world.origin;
  road.at(star.s, star.lat, anchorTmp);
  m.visible = true;
  m.position.set(anchorTmp.x - o.x, anchorTmp.y + (THEME.bump ? THEME.bump(anchorTmp.x, anchorTmp.z, false) : 0) + 1.9, anchorTmp.z - o.z);
  m.rotation.y += dt * 3;
  if (Math.abs(ps - star.s) < 6 && Math.abs(car.loc.lat - star.lat) < 3.4) { star.active = false; m.visible = false; doubleT = 45; pop('Star: double points for 45 seconds', 'good'); }
  else if (ps > star.s + 40) { star.active = false; m.visible = false; pop('Missed the star', 'bad'); }
}

// ---------- race against a rival ----------
// Both drivers score points over a set distance. Most points wins: the winner's points
// are doubled, the loser keeps half.
const race = { on: false, km: 20, start: 0, bot: null };
let pendingRace = 0;
const botInp = { steer: 0, throttle: 0, brake: 0, handbrake: false };
function openRace() {
  seg('sRaceKm', 'raceKm');
  $('raceSheet').classList.add('on');
}
function startRace() {
  $('raceSheet').classList.remove('on');
  $('raceEnd').classList.remove('on');
  if (isLocked(def)) { openUnlock(); return; }
  pendingRace = +save.raceKm || 20;
  startDrive();
}
function beginRace(km) {
  if (race.on) scene.remove(race.bot.mesh);
  runTokens = 0;
  chain = 0;
  // the rival drives the closest-matched car from the same class
  const same = CARS.filter((c) => c.cat === def.cat && c.id !== def.id && !c.lock);
  const pool = same.length ? same : CARS.filter((c) => c.id !== def.id && !c.lock);
  const rv = pool.reduce((b, c) => (Math.abs(c.row.v - def.row.v) < Math.abs(b.row.v - def.row.v) ? c : b));
  const mesh = new THREE.Mesh(buildTrafficGeometry(rv.def, rv.def.paint, rv.id), trafficMaterial);
  mesh.rotation.order = 'YXZ';
  scene.add(mesh);
  const bc = makeCar(rv.spec, null);
  bc.bot = true;
  placeOnRoad(bc, world.road, car.loc.i + 2, THEME.trackColor ? 5 : -startLat() * 0.6);
  race.on = true;
  race.km = km;
  race.start = car.dist;
  race.bot = { car: bc, mesh, name: rv.name, pts: 0 };
  toast('Race: ' + km + ' km against the ' + rv.name, 4500);
}
function stepRace(dt) {
  const b = race.bot, bc = b.car, road = world.road;
  autoInput(bc, road, botInp, bc.spec.topSpeed * 0.9);
  for (let n = 0; n < 2; n++) stepCar(bc, botInp, dt / 2, road);
  // keep the rival within reach of the player so the road around it is always built
  const gap = (bc.loc.i - car.loc.i) * 4;
  if (gap < -1200) { placeOnRoad(bc, road, car.loc.i - 250, 0); bc.v = Math.abs(car.v) * 0.9; }
  else if (gap > 1200) bc.v = Math.min(bc.v, Math.max(20, Math.abs(car.v)));
  // the rival scores for speed like you do, plus a steady trickle and a bit for hard cornering
  const kmh = Math.abs(bc.v) * 3.6;
  b.pts += ((kmh > 300 ? 10 : kmh > 250 ? 2 : 0) + 4 + Math.min(12, Math.abs(bc.yawRate || 0) * 40)) * dt;
  const o = world.origin;
  b.mesh.visible = Math.abs(gap) < QUALITY[save.quality].view + 150;
  b.mesh.position.set(bc.x - o.x, bc.y + 0.02, bc.z - o.z);
  b.mesh.rotation.set(bc.pitch, bc.yaw, 0);
  if (car.dist - race.start >= race.km * 1000) finishRace(false);
}
function finishRace(quit) {
  if (!race.on) return;
  const mine = Math.floor(runTokens), theirs = Math.floor(race.bot.pts), won = !quit && mine > theirs;
  const final = won ? mine * 2 : Math.floor(mine / 2);
  race.on = false;
  scene.remove(race.bot.mesh);
  runTokens = final;
  bankTokens();
  if (quit) return;
  state = 'paused';
  updateEngine(0, 0, 0);
  setSkid(0);
  stopMusic();
  setMuted(true);
  savePos();
  $('reTitle').textContent = won ? 'You won the race' : 'You lost the race';
  $('reText').textContent = 'You scored ' + mine.toLocaleString() + ' points and the ' + race.bot.name + ' scored ' + theirs.toLocaleString() + '. ' +
    (won ? 'Your points were doubled: ' + final.toLocaleString() + ' tokens went into your bank.' : 'You keep half: ' + final.toLocaleString() + ' tokens went into your bank.');
  $('raceEnd').classList.add('on');
}

// ---------- locked cars ----------
const SPECIAL_CODE = 'LIGMABALZ'; // letters and digits only; spaces, dashes and case are ignored
function isLocked(c) {
  return c.lock ? !save.unlocked.includes(c.id) : c.price > 0 && !save.owned.includes(c.id);
}
function unlockCar(c) {
  if (c.lock) save.unlocked = [...save.unlocked, c.id]; else save.owned = [...save.owned, c.id];
  persist();
  $('unlock').classList.remove('on');
  toast(c.lock ? c.name + ' unlocked' : 'You bought the ' + c.name, 4000);
  $('mTok').textContent = 'Bank ' + (save.tokens || 0).toLocaleString() + ' tokens';
  $('mBank').textContent = (save.tokens || 0).toLocaleString() + ' tokens';
  if (state === 'cars') renderPicker();
}
function openUnlock() {
  const c = def, cost = c.lock ? c.lock.tokens : c.price, bank = save.tokens || 0;
  document.querySelector('.coderow').hidden = !c.lock;
  $('xTitle').textContent = c.lock ? c.name + ' is locked' : 'Buy the ' + c.name;
  $('xText').textContent = c.lock ? 'Unlock it with ' + cost.toLocaleString() + ' tokens from your bank, or enter the special code.' : 'This car costs ' + cost.toLocaleString() + ' tokens from your bank. Faster cars and racing classes cost more.';
  $('xBank').textContent = bank.toLocaleString();
  $('xBuy').textContent = bank >= cost ? (c.lock ? 'Unlock for ' : 'Buy for ') + cost.toLocaleString() + ' tokens' : 'Need ' + (cost - bank).toLocaleString() + ' more tokens';
  $('xBuy').disabled = bank < cost;
  $('xBuy').onclick = () => { if ((save.tokens || 0) < cost) return; save.tokens -= cost; unlockCar(c); };
  $('xMsg').textContent = '';
  $('xMsg').className = 'xmsg';
  $('xCode').value = '';
  const tryCode = () => {
    const v = $('xCode').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!v) { $('xMsg').textContent = 'Type the code first.'; return; }
    if (v === SPECIAL_CODE) unlockCar(c);
    else $('xMsg').textContent = 'That code is not right. Check it and try again.';
  };
  $('xUse').onclick = tryCode;
  $('xCode').onkeydown = (e) => { if (e.key === 'Enter') tryCode(); };
  $('unlock').classList.add('on');
}

// ---------- map picker ----------
function openMaps() {
  $('mapList').replaceChildren(...Object.values(THEMES).map((t) => {
    const b = document.createElement('button');
    b.className = 'btn mapbtn' + (t === THEME ? ' on' : '');
    const n = document.createElement('span'), d = document.createElement('small');
    n.textContent = t.name;
    d.textContent = t.blurb || '';
    b.append(n, d);
    b.onclick = () => { THEME = t; save.map = t.id; persist(); openMaps(); $('mMap').textContent = t.name; $('mMapName').textContent = t.name; };
    return b;
  }));
  $('maps').classList.add('on');
}
function slider(id, get, set, text) {
  const el = $(id), out = $(id + 'V');
  const show = () => { out.textContent = text(+el.value); };
  el.value = get();
  show();
  el.oninput = () => { set(+el.value); persist(); show(); applyTune(); if (traffic) traffic.setCount(trafficCount()); };
}

// On-screen buttons respond on touch-down, so they work while other fingers hold the pedals.
function tap(el, fn) {
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); fn(); });
}

function boot() {
  $('mMapBtn').onclick = openMaps;
  $('mRace').onclick = openRace;
  $('raceCancel').onclick = () => $('raceSheet').classList.remove('on');
  $('raceGo').onclick = startRace;
  $('reAgain').onclick = startRace;
  $('reMenu').onclick = () => { $('raceEnd').classList.remove('on'); toMenu(); };
  $('xClose').onclick = () => $('unlock').classList.remove('on');
  $('carSearch').oninput = () => {
    // secret code: typing /unlimited in the search box adds a million tokens
    if ($('carSearch').value.trim().toLowerCase() === '/unlimited') {
      save.tokens = (save.tokens || 0) + 1000000;
      persist();
      $('carSearch').value = '';
      $('mTok').textContent = 'Bank ' + save.tokens.toLocaleString() + ' tokens';
      $('mBank').textContent = save.tokens.toLocaleString() + ' tokens';
      toast('1,000,000 tokens added. Bank: ' + save.tokens.toLocaleString(), 4500);
    }
    renderPicker();
  };
  $('mUpg').onclick = () => openUpgrades('menu');
  $('cUpg').onclick = () => openUpgrades('cars');
  $('uDone').onclick = closeUpgrades;
  $('mapDone').onclick = () => $('maps').classList.remove('on');
  slider('sTraffic', () => save.traffic, (v) => { save.traffic = v; }, (v) => (v > TRAFFIC_CAP[save.quality] ? TRAFFIC_CAP[save.quality] + ' max' : v === 0 ? 'None' : v + ' cars'));
  slider('sSteer', () => Math.round(save.tune.steer * 100), (v) => { save.tune.steer = v / 100; }, (v) => v + '%');
  slider('sGrip', () => Math.round(save.tune.grip * 100), (v) => { save.tune.grip = v / 100; }, (v) => v + '%');
  slider('sBrake', () => Math.round(save.tune.brake * 100), (v) => { save.tune.brake = v / 100; }, (v) => v + '%');
  seg('sDrift', 'drift', applyTune);
  seg('sMusic', 'music');
  tap($('hDrift'), () => { save.drift = save.drift === 'on' ? 'off' : 'on'; persist(); applyTune(); seg('sDrift', 'drift', applyTune); toast(tune.drift ? 'Drift mode on' : 'Drift mode off'); });
  tap($('hWinch'), toggleWinch);
  applyTune();
  seg('sQuality', 'quality');
  seg('sSound', 'sound');
  seg('sUnits', 'units');
  $('sRandom').onclick = () => { $('sSeed').value = 1 + Math.floor(Math.random() * 999998); };
  $('sDone').onclick = closeSettings;
  $('mDrive').onclick = startDrive;
  $('mCars').onclick = () => toCars('menu');
  $('mSettings').onclick = () => openSettings('menu');
  $('cBack').onclick = () => (cameFrom === 'pause' ? startDrive() : toMenu());
  $('cDrive').onclick = startDrive;
  tap($('hPause'), pause);
  tap($('hCam'), nextCam);
  $('pResume').onclick = resume;
  $('pReset').onclick = () => { placeOnRoad(car, world.road, car.loc.i, startLat()); snapCam = true; camYaw = car.yaw; resume(); };
  $('pCars').onclick = () => toCars('pause');
  $('pSettings').onclick = () => openSettings('pause');
  $('pMenu').onclick = toMenu;
  initInput((code) => {
    if (code === 'Escape' || code === 'KeyP') { if (state === 'drive') pause(); else if (state === 'paused' && !$('settings').classList.contains('on')) resume(); }
    if (code === 'KeyC' && state === 'drive') nextCam();
    if (code === 'KeyE' && state === 'drive' && THEME.winch) toggleWinch();
    if (code === 'KeyR' && state === 'drive') { placeOnRoad(car, world.road, car.loc.i, startLat()); snapCam = true; camYaw = car.yaw; }
  });
  // drag to turn the car in the showroom
  canvas.addEventListener('pointerdown', (e) => {
    if (state === 'menu' || state === 'cars') { gDrag = { x: PX(e), a: gAngle }; gSpin = false; }
  });
  // drag anywhere that is not a button to look around while driving
  addEventListener('pointerdown', (e) => {
    if (state !== 'drive' || look.id || (e.target.closest && e.target.closest('button, .sheet'))) return;
    look.id = e.pointerId; look.x = PX(e); look.y = PY(e);
  });
  addEventListener('pointermove', (e) => {
    if (e.pointerId !== look.id) return;
    look.yaw = clamp(look.yaw - (PX(e) - look.x) * 0.007, -Math.PI, Math.PI);
    look.pitch = clamp(look.pitch + (PY(e) - look.y) * 0.005, -0.12, 1.0);
    look.x = PX(e); look.y = PY(e);
  });
  const endLook = (e) => { if (e.pointerId === look.id) { look.id = 0; look.idle = 0; } };
  addEventListener('pointerup', endLook);
  addEventListener('pointercancel', endLook);
  addEventListener('pointermove', (e) => { if (gDrag) gAngle = gDrag.a - (PX(e) - gDrag.x) * 0.008; });
  addEventListener('pointerup', () => { gDrag = null; });
  addEventListener('resize', resize);
  addEventListener('orientationchange', () => setTimeout(resize, 150));
  if (screen.orientation) screen.orientation.addEventListener('change', () => setTimeout(resize, 150));
  document.addEventListener('visibilitychange', () => { if (document.hidden) { if (state === 'drive') pause(); savePos(); } });
  addEventListener('pagehide', () => { bankTokens(); savePos(); });
  setVisual();
  resize();
  if (auto || params.get('drive') === '1') startDrive(); else toMenu();
  requestAnimationFrame(frame);
  registerSW();
  setupInstall();
}
function nextCam() {
  camMode = (camMode + 1) % 4;
  save.cam = camMode;
  persist();
  snapCam = true;
  cockpitGlass();
}
// Driver's seat: where the eyes are (car space). Real models and generated cars give it; otherwise a sensible guess.
const qCam = new THREE.Quaternion(), eCam = new THREE.Euler(), eyeGuess = new THREE.Vector3();
function driverEye() {
  if (visual.userData.eye) return visual.userData.eye;
  const dd = def.def;
  return eyeGuess.set(-dd.W * 0.18, Math.min(dd.H - 0.24, (dd.cowlH || dd.H * 0.7) + 0.16), dd.wb / 2 + dd.fo - (dd.cowlF || 0.3) * dd.L - 0.78);
}
// From inside, dark tinted glass would hide the road: make the windows clear in the driver's view, and put them back after.
function cockpitGlass() {
  if (!visual) return;
  const inside = camMode === 3 && (state === 'drive' || state === 'paused');
  // solid materials that block the driver's view (models without real glass) become see-through while inside
  for (const m of visual.userData.blockers || []) {
    if (m.userData._solid == null) m.userData._solid = { o: m.opacity, d: m.depthWrite };
    m.transparent = inside; m.opacity = inside ? 0.14 : m.userData._solid.o; m.depthWrite = inside ? false : m.userData._solid.d; m.needsUpdate = true;
  }
  visual.traverse((o) => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (!m || !m.transparent || m.userData._solid) continue;
      if (m.userData._op == null) m.userData._op = m.opacity;
      m.opacity = inside ? Math.min(m.userData._op, 0.16) : m.userData._op;
    }
  });
}

// "Install" button: puts the game on the home screen like an app
function setupInstall() {
  const btn = $('mInstall');
  const installed = matchMedia('(display-mode: fullscreen)').matches || matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const apple = /iphone|ipad|ipod/i.test(navigator.userAgent);
  let evt = null;
  if (installed) return;
  if (apple) btn.hidden = false;
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); evt = e; btn.hidden = false; });
  addEventListener('appinstalled', () => { btn.hidden = true; toast('Installed. Open it from your home screen.', 5000); });
  btn.onclick = async () => {
    if (evt) { evt.prompt(); await evt.userChoice.catch(() => {}); evt = null; btn.hidden = true; }
    else if (apple) toast('Tap the Share button, then "Add to Home Screen".', 7000);
    else toast('Open the browser menu and choose "Add to Home screen" or "Install app".', 7000);
  };
}

function registerSW() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  // reload only after the player accepts an update (not on the very first install)
  let accepted = false, refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!accepted || refreshing) return; refreshing = true; location.reload(); });
  const offer = (reg) => {
    if (!reg || !reg.waiting || !navigator.serviceWorker.controller) return;
    // not driving: take the update straight away, no question asked
    if (state !== 'drive' && state !== 'paused') { accepted = true; savePos(); reg.waiting.postMessage('SKIP_WAITING'); return; }
    $('update').classList.add('on');
    $('updYes').onclick = () => { $('update').classList.remove('on'); accepted = true; savePos(); reg.waiting?.postMessage('SKIP_WAITING'); };
    $('updNo').onclick = () => $('update').classList.remove('on');
  };
  navigator.serviceWorker.register('sw.js').then((reg) => {
    offer(reg);
    window.__offerUpdate = () => offer(reg); // called when the player comes back to the menu
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing;
      nw?.addEventListener('statechange', () => { if (nw.state === 'installed') offer(reg); });
    });
    setInterval(() => reg.update().catch(() => {}), 15 * 60 * 1000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().then(() => offer(reg)).catch(() => {}); });
  }).catch(() => {});
}

// test and debug hooks
window.__ed = {
  get visual() { return visual; },
  get state() { return state; }, race, star, get doubleT() { return doubleT; }, pointsMult, startRace, finishRace, get speedRate() { return speedRate; }, musicPlaying, isLocked, openUnlock, look, get winch() { return winch; }, toggleWinch, openUpgrades, curSpec, get sus() { return sus; }, get tokens() { return { run: runTokens, chain, saved: save.tokens || 0 }; }, get traffic() { return traffic; }, tune, get car() { return car; }, get world() { return world; }, get fps() { return fps; },
  renderer, save, CARS, get fx() { return fx; }, post,
  setAuto(on, speed = 60) { auto = on; autoSpeed = speed; },
  pickCar, startDrive, toMenu, toCars, pause, toast,
  // run the simulation without drawing (for long-distance checks)
  fast(seconds, speed = 80) {
    const dt = 1 / 30;
    for (let t = 0; t < seconds; t += dt) {
      autoInput(car, world.road, autoOut, speed);
      for (let n = 0; n < 3; n++) stepCar(car, autoOut, dt / 3, world.road);
      world.update(car.x, car.z, car.hint, 2);
      const o = world.origin;
      if (Math.abs(car.x - o.x) > 1200 || Math.abs(car.z - o.z) > 1200) world.rebase(Math.round(car.x), Math.round(car.z));
    }
    snapCam = true;
    camYaw = car.yaw;
  },
};

boot();
