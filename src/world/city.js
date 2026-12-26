// Night City scenery and lighting.
//  - Procedural instancing: the whole street (buildings, lamps, signs) is a handful of shapes
//    drawn thousands of times, each copy with its own place, size and colour.
//  - PBR textures: brick, glass and wet tar with bumps and roughness, made in code.
//  - Planar reflection: the wet road shows a mirror picture of the street.
//  - Emissive lights: windows, signs and lamps are brighter than white so they bloom.
//  - Volumetric light: cones of lit mist under every lamp and in front of the headlights, plus rain.
import * as THREE from 'three';
import { hash2, noise2, clamp } from '../util.js';
import { DS } from './road.js';
import { detailTexture, facadeTextures } from '../fx/textures.js';

const SL = 6; // road samples per building plot
const PLOT = SL * DS; // 24 m of street front
const FRONT = 6.6; // pavement width: kerb to building line
const FLOOR = 3.4, BAY = 3.6;
const LAMP_C = [1.0, 0.72, 0.4];
const NEON = [[1.0, 0.14, 0.42], [0.1, 0.85, 1.0], [1.0, 0.5, 0.08], [0.6, 0.3, 1.0], [0.2, 1.0, 0.5], [1.0, 0.1, 0.08], [1.0, 0.82, 0.3]];
const WALLS = [[0.78, 0.5, 0.4], [0.74, 0.67, 0.57], [0.58, 0.59, 0.61], [0.44, 0.38, 0.35], [0.82, 0.79, 0.72], [0.6, 0.42, 0.36]];
const GLASS = [[0.5, 0.62, 0.74], [0.36, 0.44, 0.52], [0.62, 0.62, 0.64], [0.4, 0.55, 0.55]];
const STEEL = [0.1, 0.11, 0.12];

const BLACK = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
BLACK.needsUpdate = true;

const GROUND_PARS = `
uniform sampler2D tDet, tRefl; uniform mat4 uReflM; uniform float uReflOn, uPlaneY; uniform vec2 uOrg;
uniform vec4 uLamps[NL]; uniform vec3 uLampC; varying vec3 vWPos;`;
const GROUND_MAIN = `
{
  vec3 nW = inverseTransformDirection(normal, viewMatrix);
  float upf = smoothstep(0.8, 0.97, nW.y);
  vec2 wxz = vWPos.xz + uOrg;
  vec4 d1 = texture2D(tDet, wxz * 0.25);
  vec4 d2 = texture2D(tDet, wxz * 0.03125 + 0.37);
  float low = 1.0 - smoothstep(0.1, 0.16, vWPos.y - uPlaneY);
  float puddle = smoothstep(0.53, 0.65, d2.b * 0.8 + d1.b * 0.2) * upf * mix(0.35, 1.0, low);
  roughnessFactor = mix(roughnessFactor, mix(mix(0.24, 0.5, d1.a), 0.03, puddle), upf);
  vec2 nxy = (d1.rg * 2.0 - 1.0) * (1.0 - puddle) * 0.6;
  nW = normalize(mix(nW, normalize(vec3(nxy.x, 1.0, nxy.y)), upf));
  normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
  diffuseColor.rgb *= mix(1.0, mix(0.7 + 0.5 * d1.a, 0.5, puddle), upf);
  vec3 V = normalize(cameraPosition - vWPos);
  float gloss = 1.0 - roughnessFactor, g2 = gloss * gloss;
  vec3 lampL = vec3(0.0);
  for (int i = 0; i < NL; i++) {
    vec3 L = uLamps[i].xyz - vWPos;
    float dd = dot(L, L);
    vec3 l = L * inversesqrt(dd);
    float nl = max(dot(nW, l), 0.0);
    float sp = pow(max(dot(nW, normalize(l + V)), 0.0), mix(14.0, 500.0, g2)) * g2 * 4.0;
    lampL += uLamps[i].w / (1.0 + dd * 0.022) * nl * (diffuseColor.rgb + sp);
  }
  totalEmissiveRadiance += lampL * uLampC;
  vec4 rc = uReflM * vec4(vWPos.x, uPlaneY, vWPos.z, 1.0);
  rc.xy += nxy * 0.03 * rc.w;
  float fres = 0.04 + 0.96 * pow(1.0 - max(dot(V, nW), 0.0), 5.0);
  vec3 refl = texture2DProj(tRefl, rc, roughnessFactor * 9.0).rgb;
  totalEmissiveRadiance += refl * mix(0.2, 1.0, fres) * (0.04 + 0.96 * g2) * upf * uReflOn * mix(0.45, 1.0, low);
}`;

const FACADE_VPARS = 'attribute float aSeed; varying vec3 vFx; varying float vWy;';
const FACADE_VMAIN = `
{
  vec3 sc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
  float wface = abs(normal.x) > 0.5 ? sc.z : sc.x;
  vec2 cnt = max(vec2(1.0), floor(vec2(wface / ${BAY.toFixed(1)}, sc.y / ${FLOOR.toFixed(1)}) + 0.5));
  vec2 fuv = abs(normal.y) > 0.5 ? vec2(0.02) : uv * cnt;
  vMapUv = fuv; vNormalMapUv = fuv; vRoughnessMapUv = fuv;
  vFx = vec3(aSeed, abs(normal.y), cnt.y);
  vWy = (instanceMatrix * vec4(position, 1.0)).y;
}`;
const FACADE_FPARS = `
varying vec3 vFx; varying float vWy; uniform vec4 uWin; uniform vec2 uPanes; uniform float uLit, uCool;
float fxHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }`;
const FACADE_FMAIN = `
{
  vec2 cell = floor(vMapUv), f = fract(vMapUv);
  float win = step(uWin.x, f.x) * step(f.x, uWin.y) * step(uWin.z, f.y) * step(f.y, uWin.w) * (1.0 - step(0.5, vFx.y));
  float h1 = fxHash(cell + vFx.x * 17.0), h2 = fxHash(cell * 1.7 + vFx.x * 3.1), h3 = fxHash(cell * 3.3 + vFx.x);
  float shop = step(cell.y, 0.5);
  float lit = max(step(h1, uLit), shop * step(h1, 0.8));
  // inside the window: panes with dark bars between, blinds on some, brighter toward the ceiling light
  vec2 wuv = vec2((f.x - uWin.x) / (uWin.y - uWin.x), (f.y - uWin.z) / (uWin.w - uWin.z));
  vec2 pane = abs(fract(wuv * mix(uPanes, vec2(3.0, 1.0), shop)) - 0.5);
  float glass = step(pane.x, 0.455) * step(pane.y, 0.465);
  float blind = mix(1.0, 0.5 + 0.5 * step(0.45, fract(wuv.y * 13.0)), step(0.62, h3) * (1.0 - shop));
  float room = (0.4 + 0.6 * h3) * mix(0.5, 1.0, wuv.y) * (1.0 - 0.55 * step(wuv.y, 0.34) * step(abs(wuv.x - h2), 0.16));
  vec3 wc = mix(vec3(1.0, 0.6, 0.26), vec3(0.55, 0.78, 1.0), step(1.0 - uCool, h2));
  wc = mix(wc, 0.55 + 0.45 * cos(6.2831 * (h2 + vec3(0.0, 0.33, 0.67))), shop * 0.5);
  totalEmissiveRadiance += wc * win * lit * glass * blind * room * mix(2.0, 1.7, shop);
  roughnessFactor = mix(roughnessFactor, 0.07, win * (1.0 - lit));
  // street light washing up the lower floors
  totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.72, 0.4) * 0.55 * exp(-max(vWy, 0.0) / 11.0) * (1.0 - vFx.y);
}`;

function boxGeo(bottom) {
  const g = new THREE.BoxGeometry(1, 1, 1);
  g.translate(0, 0.5, 0); // stands on its base
  if (!bottom) { const idx = Array.from(g.index.array); idx.splice(18, 6); g.setIndex(idx); g.clearGroups(); }
  return g;
}
function instanced(geo, mat, cap, scene, layer) {
  const m = new THREE.InstancedMesh(geo, mat, cap);
  m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3).fill(1), 3);
  m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  m.frustumCulled = false;
  m.count = 0;
  m.matrixAutoUpdate = false;
  if (layer) m.layers.set(layer);
  scene.add(m);
  return m;
}
// place copy n: position, size, heading of the road there (the copy's x axis runs along the road)
function put(m, n, x, y, z, sx, sy, sz, th) {
  const a = m.instanceMatrix.array, i = n * 16, c = Math.cos(th), s = Math.sin(th);
  a[i] = c * sx; a[i + 1] = 0; a[i + 2] = s * sx; a[i + 3] = 0;
  a[i + 4] = 0; a[i + 5] = sy; a[i + 6] = 0; a[i + 7] = 0;
  a[i + 8] = -s * sz; a[i + 9] = 0; a[i + 10] = c * sz; a[i + 11] = 0;
  a[i + 12] = x; a[i + 13] = y; a[i + 14] = z; a[i + 15] = 1;
}
function tint(m, n, c, k = 1) {
  const a = m.instanceColor.array;
  a[n * 3] = c[0] * k; a[n * 3 + 1] = c[1] * k; a[n * 3 + 2] = c[2] * k;
}

export class CityFX {
  constructor({ scene, road, view, level, aniso }) {
    this.scene = scene;
    this.road = road;
    this.level = level;
    this.reflect = level !== 'low';
    this.planeY = 0.03;
    this.ahead = Math.ceil(view / PLOT) + 1;
    this.back = 7;
    this.slot = null; this.ox = NaN; this.oz = NaN;
    this.lamps = [];
    const NL = this.NL = { low: 4, medium: 8, high: 12, ultra: 16 }[level] || 8;
    const plots = this.ahead + this.back + 1;
    this.tex = [detailTexture(aniso), facadeTextures('brick', aniso), facadeTextures('glass', aniso)];

    // ---- wet ground (road, pavement) ----
    const U = this.U = {
      tDet: { value: this.tex[0] }, tRefl: { value: BLACK }, uReflM: { value: new THREE.Matrix4() }, uReflOn: { value: 0 }, uPlaneY: { value: this.planeY },
      uOrg: { value: new THREE.Vector2() }, uLamps: { value: Array.from({ length: NL }, () => new THREE.Vector4()) }, uLampC: { value: new THREE.Vector3(...LAMP_C) },
    };
    const ground = this.ground = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
    ground.defines = { ...ground.defines, NL };
    ground.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWPos;').replace('#include <project_vertex>', '#include <project_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + GROUND_PARS).replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + GROUND_MAIN);
    };
    ground.customProgramCacheKey = () => 'wetground' + NL;

    // ---- buildings: two wall styles ----
    const facade = (t, lit, cool, key, panes) => {
      const m = new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normalMap, roughnessMap: t.roughnessMap, roughness: 1, metalness: 0, normalScale: new THREE.Vector2(1, 1) });
      const u = { uWin: { value: new THREE.Vector4(t.rect[0], t.rect[1], t.rect[2], t.rect[3]) }, uLit: { value: lit }, uCool: { value: cool }, uPanes: { value: new THREE.Vector2(...panes) } };
      m.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, u);
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + FACADE_VPARS).replace('#include <uv_vertex>', '#include <uv_vertex>\n' + FACADE_VMAIN);
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + FACADE_FPARS).replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + FACADE_FMAIN);
      };
      m.customProgramCacheKey = () => 'facade' + key;
      return m;
    };
    const withSeed = (cap) => { const g = boxGeo(false); g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(new Float32Array(cap), 1)); return g; };
    this.bA = instanced(withSeed(plots * 5), facade(this.tex[1], 0.36, 0.16, 'A', [2, 2]), plots * 5, scene);
    this.bB = instanced(withSeed(plots * 5), facade(this.tex[2], 0.3, 0.6, 'B', [2, 1]), plots * 5, scene);
    // poles, arms, slabs
    this.dark = instanced(boxGeo(true), new THREE.MeshLambertMaterial({ color: 0xffffff }), plots * 8, scene);
    // anything that shines: lamp heads, neon, shop signs, signals (colours go above 1 so they bloom)
    this.lit = instanced(boxGeo(true), new THREE.MeshBasicMaterial({ color: 0xffffff }), plots * 8, scene);
    // soft halo round each light
    const glowMat = () => new THREE.ShaderMaterial({
      vertexShader: `varying vec2 vP; varying vec3 vC;
        void main(){ vec4 c = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0); float s = length(instanceMatrix[0].xyz); float d = -c.z;
          s *= 1.0 + min(d * 0.012, 3.0); c.xy += position.xy * s; vP = position.xy * 2.0; vC = instanceColor / (1.0 + d * 0.005); gl_Position = projectionMatrix * c; }`,
      fragmentShader: `varying vec2 vP; varying vec3 vC;
        void main(){ float r2 = dot(vP, vP); float a = (exp(-r2 * 9.0) + 0.22 * exp(-r2 * 2.2)) * smoothstep(1.0, 0.6, r2); gl_FragColor = vec4(vC * a, 1.0); }`,
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    });
    const plane = new THREE.PlaneGeometry(1, 1);
    this.glow = instanced(plane, glowMat(), plots * 8, scene);
    this.dyn = instanced(plane, glowMat(), 180, scene);
    // cones of lit mist (not on Low)
    this.mist = level !== 'low';
    const cone = new THREE.ConeGeometry(1, 1, 20, 1, true);
    cone.translate(0, -0.5, 0); // tip at the lamp, opening downward
    this.cones = instanced(cone, new THREE.ShaderMaterial({
      vertexShader: `varying float vF; varying float vH; varying vec3 vC;
        void main(){ vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
          vec3 s2 = vec3(dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz), dot(instanceMatrix[1].xyz, instanceMatrix[1].xyz), dot(instanceMatrix[2].xyz, instanceMatrix[2].xyz));
          vec3 n = normalize(mat3(instanceMatrix) * (normal / s2)); vF = abs(dot(n, normalize(cameraPosition - wp.xyz))); vH = uv.y; vC = instanceColor;
          gl_Position = projectionMatrix * viewMatrix * wp; }`,
      fragmentShader: `varying float vF; varying float vH; varying vec3 vC;
        void main(){ float a = vF * vF * (0.08 + 0.92 * vH * vH * vH) * smoothstep(0.0, 0.12, vH); gl_FragColor = vec4(vC * a, 1.0); }`,
      blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, side: THREE.DoubleSide,
    }), plots + 6, scene);
    // headlights light the road ahead
    this.spot = new THREE.SpotLight(0xfff0d8, 1400, 120, 0.5, 0.75, 2);
    scene.add(this.spot, this.spot.target);
    // rain: short streaks kept in a box round the camera
    const drops = { low: 0, medium: 900, high: 1700, ultra: 2800 }[level] || 0;
    this.rain = null;
    if (drops) {
      const p = new Float32Array(drops * 6), e = new Float32Array(drops * 2);
      for (let i = 0; i < drops; i++) {
        const x = Math.random(), y = Math.random(), z = Math.random();
        p.set([x, y, z, x, y, z], i * 6);
        e[i * 2 + 1] = 1;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(p, 3));
      g.setAttribute('aEnd', new THREE.BufferAttribute(e, 1));
      this.rainU = { uCam: { value: new THREE.Vector3() }, uT: { value: 0 }, uStreak: { value: new THREE.Vector3(0, -1, 0) } };
      this.rain = new THREE.LineSegments(g, new THREE.ShaderMaterial({
        uniforms: this.rainU,
        vertexShader: `attribute float aEnd; uniform vec3 uCam, uStreak; uniform float uT; varying float vA;
          void main(){ vec3 box = vec3(34.0, 18.0, 34.0); vec3 p = position * box + vec3(1.2, -24.0, 0.5) * uT;
            p = mod(p - uCam, box) - box * 0.5 + uCam + uStreak * aEnd; vA = 0.4 - 0.22 * aEnd;
            gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
        fragmentShader: 'varying float vA; void main(){ gl_FragColor = vec4(vec3(0.62, 0.72, 0.8) * vA, vA); }',
        blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
      }));
      this.rain.frustumCulled = false;
      this.rain.layers.set(1); // not drawn in the road's mirror picture
      scene.add(this.rain);
    }
    this._t = { x: 0, y: 0, z: 0, th: 0, slope: 0 };
    this._sorted = [];
  }

  // Lay out every plot from `back` behind the car to `ahead` in front. Same seed, same city.
  fill(slot, origin) {
    this.slot = slot; this.ox = origin.x; this.oz = origin.z;
    const road = this.road, hw = road.hw, seed = road.seed, t = this._t, { bA, bB, dark, lit, glow, cones } = this;
    let nA = 0, nB = 0, nD = 0, nL = 0, nG = 0, nC = 0;
    this.lamps.length = 0;
    const at = (s, lat) => { road.at(s, lat, t); t.x -= origin.x; t.z -= origin.z; return t; };
    const wall = (style, s, lat, y, w, h, d, col, sd) => {
      const m = style ? bB : bA, n = style ? nB++ : nA++;
      if (n >= m.instanceMatrix.count) { if (style) nB--; else nA--; return; }
      at(s, lat);
      put(m, n, t.x, y, t.z, w, h, d, t.th);
      tint(m, n, col);
      m.geometry.attributes.aSeed.array[n] = sd;
    };
    const box = (m, s, lat, y, sx, sy, sz, col, k = 1) => {
      const n = m === dark ? nD++ : nL++;
      if (n >= m.instanceMatrix.count) { if (m === dark) nD--; else nL--; return; }
      at(s, lat);
      put(m, n, t.x, y, t.z, sx, sy, sz, t.th);
      tint(m, n, col, k);
    };
    const halo = (s, lat, y, size, col, k) => {
      if (nG >= glow.instanceMatrix.count) return;
      at(s, lat);
      put(glow, nG, t.x, y, t.z, size, size, size, 0);
      tint(glow, nG++, col, k);
    };
    for (let k = slot - this.back; k <= slot + this.ahead; k++) {
      const s0 = k * PLOT, mid = s0 + PLOT / 2;
      for (const side of [1, -1]) {
        const r1 = hash2(k, side * 10 + 1, seed), r2 = hash2(k, side * 10 + 2, seed), r3 = hash2(k, side * 10 + 3, seed), r4 = hash2(k, side * 10 + 4, seed);
        const district = 0.5 + 0.5 * noise2(k / 9, side * 3.7, seed + 5);
        const line = side * (hw + FRONT);
        // street-front building (now and then an alley instead)
        if (r1 > 0.07) {
          const W = PLOT - (0.4 + r2 * 2.2), D = 16 + r3 * 10;
          const floors = 3 + Math.floor(Math.pow(district, 1.6) * 24 * (0.45 + 0.55 * r4));
          const H = floors * FLOOR, style = floors >= 11 && r2 > 0.35 ? 1 : 0;
          const col = style ? GLASS[Math.floor(r3 * GLASS.length)] : WALLS[Math.floor(r4 * WALLS.length)];
          wall(style, mid, line + side * D / 2, -0.5, W, H + 0.5, D, col, r1 * 91 + k);
          if (floors >= 14) {
            const top = (4 + Math.floor(r3 * 8)) * FLOOR;
            wall(style, mid, line + side * D / 2, H, W * 0.62, top, D * 0.62, col, r2 * 57 + k);
            halo(mid, line + side * D / 2, H + top + 1.2, 2.4, NEON[5], 1.6); // red roof beacon
          }
          if (!style && r3 < 0.5) {
            // neon blade sign standing out from the wall
            const c = NEON[Math.floor(r2 * NEON.length)], y = 5 + r2 * 7, hgt = 3 + r1 * 5, a = (r4 - 0.5) * W * 0.6;
            box(lit, mid + a, line - side * 0.75, y, 0.22, hgt, 1.2, c, 2.6);
            halo(mid + a, line - side * 0.75, y + hgt / 2, 4.5, c, 0.5);
          }
          if (r2 > 0.4) {
            // lit shop sign above the ground floor
            const c = NEON[Math.floor(r4 * NEON.length)];
            box(lit, mid, line - side * 0.12, 3.55, W * (0.35 + 0.3 * r1), 0.7, 0.18, c, 1.9);
          }
        }
        // a taller tower behind, every second plot
        if ((k & 1) === 0) {
          const q1 = hash2(k, side * 10 + 5, seed), q2 = hash2(k, side * 10 + 6, seed);
          const floors = 14 + Math.floor(40 * q1 * (0.35 + 0.65 * district)), style = q2 < 0.72 ? 1 : 0;
          const col = style ? GLASS[Math.floor(q1 * GLASS.length)] : WALLS[Math.floor(q1 * WALLS.length)];
          wall(style, s0 + PLOT, line + side * 52, -0.5, 40, floors * FLOOR + 0.5, 40, col, q2 * 71 + k);
          if (floors > 30) halo(s0 + PLOT, line + side * 52, floors * FLOOR + 1.5, 3, NEON[5], 1.6);
        }
      }
      // street lamp, alternating sides
      {
        const side = ((k % 2) + 2) % 2 ? -1 : 1, lat = side * (hw + 1.1);
        box(dark, s0, lat, 0, 0.2, 9.2, 0.2, STEEL);
        box(dark, s0, lat - side * 1.5, 9.0, 0.14, 0.14, 3.2, STEEL);
        box(lit, s0, lat - side * 2.9, 8.84, 0.95, 0.14, 0.5, LAMP_C, 7);
        at(s0, lat - side * 2.9);
        if (this.mist && nC < cones.instanceMatrix.count - 2) { put(cones, nC, t.x, 8.84, t.z, 6.2, 8.84, 6.2, 0); tint(cones, nC++, LAMP_C, 0.45); }
        halo(s0, lat - side * 2.9, 8.7, 2.2, LAMP_C, 1.0);
        this.lamps.push({ x: t.x + origin.x, y: 8.84, z: t.z + origin.z, s: s0 });
      }
      const m14 = ((k % 14) + 14) % 14, m31 = ((k % 31) + 31) % 31;
      if (m14 === 5) {
        // signal mast each way, showing green
        for (const side of [1, -1]) {
          const lat = side * (hw + 0.9), sx = s0 + side * 3;
          box(dark, sx, lat, 0, 0.24, 6.9, 0.24, STEEL);
          box(dark, sx, lat - side * (hw * 0.5), 6.6, 0.18, 0.18, hw, STEEL);
          for (let l = 0; l < road.lanesPerSide; l++) {
            const ll = side * road.laneWidth * (l + 0.5);
            box(dark, sx, ll, 5.5, 0.34, 1.1, 0.4, STEEL);
            box(lit, sx - side * 0.2, ll, 5.62, 0.06, 0.26, 0.26, NEON[4], 3.2);
            halo(sx - side * 0.2, ll, 5.75, 1.3, NEON[4], 0.9);
          }
        }
      }
      if (m31 === 12) {
        // walkway bridge between two buildings, with lit windows
        const span = 2 * (hw + FRONT) + 3;
        wall(0, mid, 0, 12.6, 7, 4.4, span, WALLS[2], k * 0.37);
        box(dark, mid, 0, 12.45, 7.2, 0.18, span, STEEL);
      }
    }
    this.nCones = nC;
    for (const [m, n] of [[bA, nA], [bB, nB], [dark, nD], [lit, nL], [glow, nG]]) {
      m.count = n;
      m.instanceMatrix.needsUpdate = true;
      m.instanceColor.needsUpdate = true;
    }
    bA.geometry.attributes.aSeed.needsUpdate = true;
    bB.geometry.attributes.aSeed.needsUpdate = true;
  }

  // Every frame: lamps near the car light the road, car lights glow, headlight beams and rain follow.
  update(dt, time, car, visualY, origin, camera, traffic) {
    const slot = Math.floor(car.loc.i / SL);
    if (slot !== this.slot || origin.x !== this.ox || origin.z !== this.oz) this.fill(slot, origin);
    const U = this.U, NL = this.NL;
    U.uOrg.value.set(((origin.x % 32) + 32) % 32, ((origin.z % 32) + 32) % 32);
    const carS = car.loc.i * DS + car.loc.along, focus = carS + 40, R = NL * 13;
    this.lamps.sort((a, b) => Math.abs(a.s - focus) - Math.abs(b.s - focus));
    for (let i = 0; i < NL; i++) {
      const l = this.lamps[i], v = U.uLamps.value[i];
      if (!l) { v.set(0, -100, 0, 0); continue; }
      v.set(l.x - origin.x, l.y, l.z - origin.z, 6.0 * clamp((R - Math.abs(l.s - focus)) / (R * 0.3), 0, 1));
    }
    // lights on the player's car and on traffic
    const dyn = this.dyn, cap = dyn.instanceMatrix.count;
    let n = 0;
    const pair = (x, y, z, fx, fz, len, half, front) => {
      if (n + 2 > cap) return;
      const k = front ? 1 : -1, bx = x + fx * len * 0.5 * k, bz = z + fz * len * 0.5 * k;
      for (const sgn of [-1, 1]) {
        put(dyn, n, bx + fz * half * sgn, y, bz - fx * half * sgn, front.size, front.size, front.size, 0);
        tint(dyn, n++, front.col, front.k);
      }
    };
    const fx = Math.sin(car.yaw), fz = Math.cos(car.yaw), lx = car.x - origin.x, lz = car.z - origin.z, L = car.spec.len, half = car.spec.half * 0.72;
    pair(lx, visualY + 0.62, lz, fx, fz, L - 0.3, half, HEAD);
    TAIL.k = car.braking ? 3.4 : 1.3;
    pair(lx, visualY + 0.74, lz, -fx, -fz, L - 0.2, half, TAIL);
    if (traffic) {
      TAIL.k = 1.3;
      for (const tc of traffic.cars) {
        const p = tc.mesh.position, ry = tc.mesh.rotation.y, tx = Math.sin(ry), tz = Math.cos(ry);
        pair(p.x, p.y + 0.6, p.z, tx, tz, tc.len - 0.3, 0.62, HEAD);
        pair(p.x, p.y + 0.72, p.z, -tx, -tz, tc.len - 0.2, 0.62, TAIL);
      }
    }
    dyn.count = n;
    dyn.instanceMatrix.needsUpdate = true;
    dyn.instanceColor.needsUpdate = true;
    // headlights: a real light on the road, plus two beams of lit mist
    const hx = lx + fx * (L / 2 - 0.2), hz = lz + fz * (L / 2 - 0.2), hy = visualY + 0.66;
    this.spot.position.set(hx, hy + 0.25, hz);
    this.spot.target.position.set(hx + fx * 40, hy - 2.2, hz + fz * 40);
    const cones = this.cones;
    let c = this.nCones;
    if (this.mist) {
      const len = 17, r = 2.1, a = cones.instanceMatrix.array;
      for (const sgn of [-1, 1]) {
        const i = c * 16, dx = fx, dy = -0.045, dz = fz;
        // the cone's axis (its -y) points forward; x and z span the beam's width
        a[i] = fz * r; a[i + 1] = 0; a[i + 2] = -fx * r; a[i + 3] = 0;
        a[i + 4] = -dx * len; a[i + 5] = -dy * len; a[i + 6] = -dz * len; a[i + 7] = 0;
        a[i + 8] = 0; a[i + 9] = r; a[i + 10] = 0; a[i + 11] = 0;
        a[i + 12] = hx + fz * half * sgn; a[i + 13] = hy; a[i + 14] = hz - fx * half * sgn; a[i + 15] = 1;
        tint(cones, c++, HEAD.col, 0.3);
      }
    }
    cones.count = c;
    cones.instanceMatrix.needsUpdate = true;
    cones.instanceColor.needsUpdate = true;
    if (this.rain) {
      const u = this.rainU, sp = car.v;
      u.uCam.value.copy(camera.position);
      u.uT.value = time % 3600;
      u.uStreak.value.set(1.2 - fx * sp * 0.55, -24, 0.5 - fz * sp * 0.55).normalize().multiplyScalar(0.7 + Math.abs(sp) * 0.02);
    }
  }

  // The mirror picture must not look itself up while it is being drawn.
  reflectBegin() { this.U.tRefl.value = BLACK; this.U.uReflOn.value = 0; }
  reflectEnd(refl) { this.U.tRefl.value = refl.texture; this.U.uReflM.value.copy(refl.matrix); this.U.uReflOn.value = 1; }

  dispose() {
    for (const m of [this.bA, this.bB, this.dark, this.lit, this.glow, this.dyn, this.cones, this.rain]) {
      if (!m) continue;
      this.scene.remove(m);
      m.geometry.dispose();
      m.material.dispose();
      if (m.dispose) m.dispose();
    }
    this.scene.remove(this.spot, this.spot.target);
    this.spot.dispose();
    for (const t of this.tex) { if (t.isTexture) t.dispose(); else { t.map.dispose(); t.normalMap.dispose(); t.roughnessMap.dispose(); } }
    this.ground.dispose();
  }
}
const HEAD = { col: [1.0, 0.95, 0.84], k: 2.6, size: 1.0 };
const TAIL = { col: [1.0, 0.06, 0.04], k: 1.3, size: 0.85 };
