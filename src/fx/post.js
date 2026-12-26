// The finishing pass for every frame: the scene is drawn into a high-range picture, bright
// lights get a soft glow (bloom), then the whole picture is tone mapped and colour graded.
import * as THREE from 'three';

const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const mk = (fragmentShader, uniforms) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false });

const PREFILTER = `
uniform sampler2D tMap; uniform float uTh, uKnee; varying vec2 vUv;
void main(){
  vec3 c = min(texture2D(tMap, vUv).rgb, vec3(48.0));
  float br = max(c.r, max(c.g, c.b));
  float soft = clamp(br - uTh + uKnee, 0.0, 2.0 * uKnee);
  soft = soft * soft / (4.0 * uKnee + 1e-4);
  gl_FragColor = vec4(c * max(soft, br - uTh) / max(br, 1e-4), 1.0);
}`;
const DOWN = `
uniform sampler2D tMap; uniform vec2 uTexel; varying vec2 vUv;
void main(){
  vec3 c = texture2D(tMap, vUv + uTexel * vec2(-1.0, -1.0)).rgb + texture2D(tMap, vUv + uTexel * vec2(1.0, -1.0)).rgb
         + texture2D(tMap, vUv + uTexel * vec2(-1.0, 1.0)).rgb + texture2D(tMap, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  gl_FragColor = vec4(c * 0.25, 1.0);
}`;
const UP = `
uniform sampler2D tMap, tBase; uniform vec2 uTexel; varying vec2 vUv;
void main(){
  vec2 d = uTexel;
  vec3 s = texture2D(tMap, vUv).rgb * 4.0;
  s += (texture2D(tMap, vUv + vec2(d.x, 0.0)).rgb + texture2D(tMap, vUv - vec2(d.x, 0.0)).rgb + texture2D(tMap, vUv + vec2(0.0, d.y)).rgb + texture2D(tMap, vUv - vec2(0.0, d.y)).rgb) * 2.0;
  s += texture2D(tMap, vUv + d).rgb + texture2D(tMap, vUv - d).rgb + texture2D(tMap, vUv + vec2(d.x, -d.y)).rgb + texture2D(tMap, vUv + vec2(-d.x, d.y)).rgb;
  gl_FragColor = vec4(s / 16.0 + texture2D(tBase, vUv).rgb, 1.0);
}`;
const FINAL = `
uniform sampler2D tMap, tBloom;
uniform float uBloom, uExposure, uAces, uSat, uContrast, uVignette, uGrain, uTime, uAspect;
uniform vec3 uShadow, uHigh;
varying vec2 vUv;
vec3 rrt(vec3 v){ vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
vec3 aces(vec3 c){
  const mat3 I = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
  const mat3 O = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
  return clamp(O * rrt(I * (c / 0.6)), 0.0, 1.0);
}
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main(){
  vec3 c = texture2D(tMap, vUv).rgb + texture2D(tBloom, vUv).rgb * uBloom;
  c *= uExposure;
  c = uAces > 0.5 ? aces(c) : clamp(c, 0.0, 1.0);
  // to screen brightness, then grade there (the way a colourist works)
  c = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, uSat);
  c = (c - 0.5) * uContrast + 0.5;
  c *= mix(uShadow, uHigh, smoothstep(0.0, 1.0, l));
  vec2 q = (vUv - 0.5) * vec2(uAspect, 1.0);
  c *= 1.0 - uVignette * smoothstep(0.25, 1.05, length(q) * 1.25);
  c += (hash(gl_FragCoord.xy + fract(uTime) * 91.7) - 0.5) * uGrain;
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

export const LOOK = { aces: false, exposure: 1, bloom: 0.2, threshold: 0.85, knee: 0.2, sat: 1, contrast: 1, shadow: [1, 1, 1], high: [1, 1, 1], vignette: 0, grain: 0 };

export class Post {
  // levels = how many times the glow is spread wider (more = softer and larger); samples = edge smoothing
  constructor(renderer, { levels = 5, samples = 4 } = {}) {
    this.renderer = renderer;
    const ext = renderer.extensions;
    this.type = renderer.capabilities.isWebGL2 && (ext.has('EXT_color_buffer_float') || ext.has('EXT_color_buffer_half_float')) ? THREE.HalfFloatType : THREE.UnsignedByteType;
    this.levels = levels;
    this.scene = new THREE.WebGLRenderTarget(4, 4, { type: this.type, samples, depthBuffer: true });
    const opt = { type: this.type, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    this.down = []; this.up = [];
    for (let i = 0; i < levels; i++) { this.down.push(new THREE.WebGLRenderTarget(2, 2, opt)); this.up.push(new THREE.WebGLRenderTarget(2, 2, opt)); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.quad = new THREE.Mesh(geo, null);
    this.quad.frustumCulled = false;
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.mPre = mk(PREFILTER, { tMap: { value: null }, uTh: { value: 1 }, uKnee: { value: 0.5 } });
    this.mDown = mk(DOWN, { tMap: { value: null }, uTexel: { value: new THREE.Vector2() } });
    this.mUp = mk(UP, { tMap: { value: null }, tBase: { value: null }, uTexel: { value: new THREE.Vector2() } });
    this.mFinal = mk(FINAL, {
      tMap: { value: null }, tBloom: { value: null }, uBloom: { value: 0.2 }, uExposure: { value: 1 }, uAces: { value: 0 }, uSat: { value: 1 }, uContrast: { value: 1 },
      uVignette: { value: 0 }, uGrain: { value: 0 }, uTime: { value: 0 }, uAspect: { value: 1 }, uShadow: { value: new THREE.Vector3(1, 1, 1) }, uHigh: { value: new THREE.Vector3(1, 1, 1) },
    });
    this.setLook(LOOK);
  }

  setLook(look) {
    const k = { ...LOOK, ...look }, u = this.mFinal.uniforms;
    u.uBloom.value = k.bloom / this.levels * 2.2;
    u.uExposure.value = k.exposure;
    u.uAces.value = k.aces ? 1 : 0;
    u.uSat.value = k.sat;
    u.uContrast.value = k.contrast;
    u.uVignette.value = k.vignette;
    u.uGrain.value = k.grain;
    u.uShadow.value.set(...k.shadow);
    u.uHigh.value.set(...k.high);
    this.mPre.uniforms.uTh.value = k.threshold;
    this.mPre.uniforms.uKnee.value = k.knee;
  }

  setSize(w, h) {
    w = Math.max(2, Math.round(w)); h = Math.max(2, Math.round(h));
    this.scene.setSize(w, h);
    let bw = Math.max(2, w >> 1), bh = Math.max(2, h >> 1);
    for (let i = 0; i < this.levels; i++) {
      this.down[i].setSize(bw, bh); this.up[i].setSize(bw, bh);
      bw = Math.max(1, bw >> 1); bh = Math.max(1, bh >> 1);
    }
    this.mFinal.uniforms.uAspect.value = w / h;
  }

  _pass(mat, target) {
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quad, this.cam);
  }

  render(scene, camera, time) {
    const r = this.renderer, n = this.levels;
    r.setRenderTarget(this.scene);
    r.render(scene, camera);
    // glow: keep only the bright parts, shrink them step by step, then add the steps back together
    this.mPre.uniforms.tMap.value = this.scene.texture;
    this._pass(this.mPre, this.down[0]);
    for (let i = 1; i < n; i++) {
      this.mDown.uniforms.tMap.value = this.down[i - 1].texture;
      this.mDown.uniforms.uTexel.value.set(1 / this.down[i - 1].width, 1 / this.down[i - 1].height);
      this._pass(this.mDown, this.down[i]);
    }
    let low = this.down[n - 1];
    for (let i = n - 2; i >= 0; i--) {
      this.mUp.uniforms.tMap.value = low.texture;
      this.mUp.uniforms.tBase.value = this.down[i].texture;
      this.mUp.uniforms.uTexel.value.set(1 / low.width, 1 / low.height);
      this._pass(this.mUp, this.up[i]);
      low = this.up[i];
    }
    const u = this.mFinal.uniforms;
    u.tMap.value = this.scene.texture;
    u.tBloom.value = low.texture;
    u.uTime.value = time;
    this._pass(this.mFinal, null);
  }
}

// A mirror picture of the scene as seen in a flat, level surface (the wet road). The ground
// material looks this picture up to show reflections.
export class PlanarReflection {
  constructor(renderer, type) {
    this.renderer = renderer;
    this.target = new THREE.WebGLRenderTarget(4, 4, { type, depthBuffer: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true });
    this.cam = new THREE.PerspectiveCamera();
    this.matrix = new THREE.Matrix4();
    this._rot = new THREE.Matrix4(); this._pos = new THREE.Vector3(); this._look = new THREE.Vector3();
  }
  setSize(w, h) { this.target.setSize(Math.max(2, Math.round(w)), Math.max(2, Math.round(h))); }
  get texture() { return this.target.texture; }
  render(scene, camera, y) {
    const v = this.cam, p = this._pos, t = this._look;
    camera.updateMatrixWorld();
    p.setFromMatrixPosition(camera.matrixWorld);
    this._rot.extractRotation(camera.matrixWorld);
    t.set(0, 0, -1).applyMatrix4(this._rot).add(p);
    v.position.set(p.x, 2 * y - p.y, p.z);
    v.up.set(0, 1, 0).applyMatrix4(this._rot);
    v.up.y = -v.up.y;
    v.lookAt(t.x, 2 * y - t.y, t.z);
    v.near = camera.near; v.far = camera.far;
    v.updateMatrixWorld();
    v.projectionMatrix.copy(camera.projectionMatrix);
    v.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    this.matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(v.projectionMatrix).multiply(v.matrixWorldInverse);
    const r = this.renderer;
    r.setRenderTarget(this.target);
    r.render(scene, v);
    r.setRenderTarget(null);
  }
}
