/**
 * ryokan-bg.js — 旅館中庭 3D 背景（由 Blender 腳本 build_scene.py 的幾何輸出而來）
 *
 *   import { createClassroomBackground } from './ryokan-bg.js';
 *   const bg = await createClassroomBackground(container, { mode: 'day' });
 *   bg.setMode('night');
 *
 * 光照在建置時預先算成 6 方向的 3D 光照格（light.png），執行時只做一次格點取樣，
 * 所以幾十盞燈也只是幾次貼圖讀取。API 與舊的教室背景相同（setMode / dispose / webgl）。
 */
import * as THREE from 'three';

const DEFAULTS = {
  assets: new URL('./assets/', import.meta.url).href,
  mode: 'auto',          // 'day'(黃昏) | 'night'(月夜) | 'auto'
  parallax: 1,
  dust: true,
  focus: [0.5, 0.5],
  maxPixelRatio: 1.75,
  transition: 1.6,
  onReady: null,
};

/* ------------------------------------------------------------ materials */
// k: wood | floor | stone | flat | emit | rock | water | foliage | hill | gold
const MATS = {
  wood_mid:   { k: 'wood', a: '#6a3210', b: '#a85a1e' },
  wood_light: { k: 'wood', a: '#8a4614', b: '#c8782c' },
  wood_dark:  { k: 'wood', a: '#1e0e06', b: '#3a1d0c' },
  wood_beam:  { k: 'wood', a: '#4a2008', b: '#7c3c14' },
  stairbody:  { k: 'wood', a: '#24140a', b: '#3a2210' },
  floor:      { k: 'floor', c: ['#4a2410', '#6c3818', '#5c2e12', '#7c4420'], m: '#1a0c05', pw: 1.8, ph: 0.15 },
  floor_up:   { k: 'floor', c: ['#5a3418', '#7a4a24', '#664020', '#86562c'], m: '#2a1a0c', pw: 1.8, ph: 0.15 },
  ceiling:    { k: 'floor', c: ['#1c0d05', '#2e170a', '#24110a', '#36190c'], m: '#0c0603', pw: 3.0, ph: 0.12 },
  tread:      { k: 'stone', a: '#2c241e', b: '#40342a', s: 6 },
  wall_brown: { k: 'flat', a: '#3c2818' },
  plaster:       { k: 'flat', a: '#8a6a48', v: 0.09 },
  plaster_dark:  { k: 'flat', a: '#3a2c20', v: 0.09 },
  plaster_light: { k: 'flat', a: '#b8956a', v: 0.07 },
  paper:        { k: 'emit', c: '#ff9a38', s: 3.2 },
  paper_dim:    { k: 'emit', c: '#ff943a', s: 1.7 },
  shoji:        { k: 'emit', c: '#ff7a2b', s: 1.5 },
  lattice_glow: { k: 'emit', c: '#ff7526', s: 1.8 },
  sign:         { k: 'emit', c: '#d9a46c', s: 0.9 },
  led:          { k: 'emit', c: '#ff8021', s: 6.0 },
  led_soft:     { k: 'emit', c: '#ff8429', s: 3.2 },
  bulb:         { k: 'emit', c: '#ffd9a6', s: 7.0 },
  water:      { k: 'water' },
  pond_bed:   { k: 'stone', a: '#0d0b09', b: '#2a251d', s: 1.5 },
  rock:       { k: 'rock', a: '#2a2824', b: '#5c5850', c: '#9a958a' },
  rock_dark:  { k: 'rock', a: '#141312', b: '#2e2c28', c: '#55524a' },
  stone_pale: { k: 'rock', a: '#6a665e', b: '#a09a8e', c: '#cfc8b8' },
  stone_foot: { k: 'stone', a: '#5a5650', b: '#8a857a', s: 3 },
  roof:       { k: 'flat', a: '#15181d', v: 0.12 },
  louver:     { k: 'flat', a: '#2a2d30', v: 0.1 },
  metal:      { k: 'flat', a: '#141414', v: 0.15 },
  cloth_red:  { k: 'flat', a: '#94002e', v: 0.12 },
  cloth_pink: { k: 'flat', a: '#e8909e', v: 0.1 },
  byobu:      { k: 'flat', a: '#e0a85c', v: 0.1 },
  art_paper:  { k: 'flat', a: '#efe6d6', v: 0.05 },
  ink:        { k: 'flat', a: '#151210' },
  ceramic:    { k: 'flat', a: '#1a1410', v: 0.12 },
  branch:     { k: 'flat', a: '#2a1a10' },
  blossom:    { k: 'emit', c: '#f4c4c8', s: 0.9 },
  flower_or:  { k: 'flat', a: '#e0601a' },
  leaf:       { k: 'flat', a: '#2e4a1a' },
  cushion:    { k: 'flat', a: '#3a2a20', v: 0.08 },
  glass_frame:{ k: 'flat', a: '#120a06', v: 0.1 },
  foliage:    { k: 'foliage' },
  hill:       { k: 'hill' },
  backdrop:   { k: 'emit', c: '#1d4a0c', s: 0.35 },
};

const KIND = { flat: 0, wood: 1, floor: 2, stone: 3, rock: 4, emit: 5, water: 6, foliage: 7, hill: 8 };

const VERT = /* glsl */`
  varying vec3 vW;
  varying vec3 vN;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xyz;
    vN = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

const FRAG = /* glsl */`
  precision highp sampler3D;
  uniform sampler3D tPX, tNX, tPY, tNY, tPZ, tNZ;
  uniform vec3 uOrg;
  uniform vec3 uInv;
  uniform float uVmax;
  uniform float uExposure;
  uniform float uNight;
  uniform float uTime;
  uniform float uEmitK;
  uniform float uKind;
  uniform vec3 uA, uB, uC, uD, uM;
  uniform vec2 uP;       // x: scale / plank width, y: variation / plank height
  uniform vec3 uCam;
  varying vec3 vW;
  varying vec3 vN;
  varying vec2 vUv;

  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float hash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float vnoise3(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    float a = mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x), mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y);
    float b = mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x), mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y);
    return mix(a, b, f.z);
  }
  float fbm3(vec3 p) { return vnoise3(p) * 0.55 + vnoise3(p * 2.1) * 0.3 + vnoise3(p * 4.6) * 0.15; }

  vec3 dec(vec3 c) { return c * c * uVmax; }
  vec3 irradiance(vec3 wp, vec3 n) {
    vec3 bp = vec3(wp.x, -wp.z, wp.y);          // three (y up) -> blender (z up)
    vec3 bn = vec3(n.x, -n.z, n.y);
    vec3 uvw = (bp + bn * 0.32 - uOrg) * uInv;
    vec3 w = bn * bn;
    vec3 sx = mix(dec(texture(tNX, uvw).rgb), dec(texture(tPX, uvw).rgb), step(0.0, bn.x));
    vec3 sy = mix(dec(texture(tNY, uvw).rgb), dec(texture(tPY, uvw).rgb), step(0.0, bn.y));
    vec3 sz = mix(dec(texture(tNZ, uvw).rgb), dec(texture(tPZ, uvw).rgb), step(0.0, bn.z));
    return w.x * sx + w.y * sy + w.z * sz;
  }
  vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }

  void main() {
    vec3 n = normalize(vN);
    if (!gl_FrontFacing) n = -n;
    vec3 wp = vW;
    vec3 albedo = uA;
    vec3 emit = vec3(0.0);
    float lit = 1.0;
    float alpha = 1.0;
    vec2 uv = vUv;

    if (uKind < 0.5) {                                   // flat, slight variation
      float v = vnoise3(wp * 7.0) - 0.5;
      albedo = uA * (1.0 + v * uP.y * 2.0);
    } else if (uKind < 1.5) {                            // wood grain
      float g = vnoise(vec2(uv.x * 0.45 + 7.0, uv.y * 22.0));
      float g2 = vnoise(vec2(uv.x * 1.6, uv.y * 70.0));
      float t = clamp(g * 0.75 + g2 * 0.25, 0.0, 1.0);
      albedo = mix(uA, uB, smoothstep(0.2, 0.85, t));
    } else if (uKind < 2.5) {                            // plank floor
      float row = floor(uv.y / uP.y);
      float off = hash(vec2(row, 3.1)) * uP.x;
      float col = floor((uv.x + off) / uP.x);
      float id = hash(vec2(row, col));
      vec3 c = id < 0.25 ? uA : id < 0.5 ? uB : id < 0.75 ? uC : uD;
      float g = vnoise(vec2((uv.x + off) * 1.5, uv.y * 60.0));
      c *= 0.88 + 0.24 * g;
      vec2 f = vec2(fract((uv.x + off) / uP.x) * uP.x, fract(uv.y / uP.y) * uP.y);
      float edge = smoothstep(0.0, 0.012, min(f.y, uP.y - f.y)) * smoothstep(0.0, 0.012, min(f.x, uP.x - f.x));
      albedo = mix(uM, c, edge);
    } else if (uKind < 3.5) {                            // stone
      float t = fbm3(wp * uP.x * 1.5);
      albedo = mix(uA, uB, smoothstep(0.25, 0.8, t));
    } else if (uKind < 4.5) {                            // rock
      float t = fbm3(wp * 1.7);
      float t2 = vnoise3(wp * 9.0);
      vec3 c = mix(uA, uB, smoothstep(0.25, 0.7, t));
      c = mix(c, uC, smoothstep(0.55, 0.95, t * 0.7 + t2 * 0.5) * 0.7);
      albedo = c * (0.82 + 0.3 * t2);
    } else if (uKind < 5.5) {                            // emissive (paper / led / bulb)
      float t = 0.9 + 0.1 * vnoise(uv * 40.0);
      emit = uA * uP.x * t * uEmitK;
      albedo = uA * 0.3;
      lit = 0.0;
    } else if (uKind < 6.5) {                            // water
      albedo = vec3(0.012, 0.014, 0.013);
      alpha = 0.84;
    } else if (uKind < 7.5) {                            // foliage (sun-lit, outside the windows)
      float h = clamp((wp.y - 2.0) / 10.0, 0.0, 1.0);
      vec3 sunDir = normalize(vec3(-0.45, 0.65, 0.5));   // direction toward the sun, three space
      float d = dot(n, sunDir) * 0.5 + 0.5;
      float t = fbm3(wp * 0.9);
      vec3 shade = vec3(0.012, 0.05, 0.02);
      vec3 sun = mix(vec3(0.16, 0.5, 0.02), vec3(0.62, 0.95, 0.12), t);
      vec3 col = mix(shade, sun, smoothstep(0.28, 0.85, d * (0.7 + 0.5 * t)));
      col *= 0.7 + 0.5 * h;
      vec3 dayCol = col * col * 2.6;
      vec3 nightCol = col * vec3(0.08, 0.15, 0.2) * 1.3 + vec3(0.002, 0.006, 0.012);
      emit = mix(dayCol, nightCol, uNight);
      lit = 0.0;
    } else {                                             // hill
      emit = mix(vec3(0.05, 0.12, 0.02) * 0.9, vec3(0.006, 0.014, 0.02), uNight);
      lit = 0.0;
    }

    vec3 col = emit;
    if (lit > 0.5) {
      vec3 E = irradiance(wp, n);
      vec3 amb = mix(vec3(0.55, 0.35, 0.22), vec3(0.2, 0.28, 0.5), uNight) * 0.012;
      vec3 shaded = albedo * (E + amb) * uExposure;
      if (uKind > 5.5 && uKind < 6.5) {                  // water: dark mirror + warm glints
        vec3 V = normalize(uCam - wp);
        float fr = pow(1.0 - clamp(dot(V, n), 0.0, 1.0), 4.0);
        float rip = vnoise(wp.xz * 6.0 + vec2(uTime * 0.35, -uTime * 0.2)) + vnoise(wp.xz * 13.0 - vec2(uTime * 0.5, uTime * 0.3));
        shaded = min(E, vec3(4.0)) * 0.02 * uExposure * (0.5 + rip) + vec3(0.9, 0.5, 0.25) * fr * 0.035 * (0.4 + rip * 0.6)
               + mix(vec3(0.0035, 0.003, 0.0025), vec3(0.0015, 0.003, 0.006), uNight);
      }
      col = shaded;
    }
    col = aces(col * 1.0);
    gl_FragColor = vec4(col, alpha);
    #include <colorspace_fragment>
  }`;

/* ------------------------------------------------------------ dust + lantern glow */
const SPRITE_VERT = /* glsl */`
  uniform float uTime;
  uniform float uSize;
  attribute vec4 aSeed;      // x,y,z: phase, w: size factor
  attribute vec3 aColor;
  varying vec3 vC;
  varying float vA;
  void main() {
    vec3 p = position;
    float tw = 0.55 + 0.45 * sin(uTime * (0.6 + aSeed.x) + aSeed.y * 6.28);
    p.y += sin(uTime * 0.18 * (0.5 + aSeed.z) + aSeed.x * 9.0) * 0.18 * step(aSeed.w, 0.3);
    p.x += sin(uTime * 0.13 + aSeed.y * 12.0) * 0.12 * step(aSeed.w, 0.3);
    vec4 mv = viewMatrix * modelMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = clamp(uSize * aSeed.w * (10.0 / max(-mv.z, 1.0)), 1.0, 220.0);
    vC = aColor;
    vA = tw;
  }`;
const SPRITE_FRAG = /* glsl */`
  uniform float uAlpha;
  varying vec3 vC;
  varying float vA;
  void main() {
    vec2 d = gl_PointCoord - 0.5;
    float r = length(d) * 2.0;
    float a = pow(max(1.0 - r, 0.0), 2.2);
    gl_FragColor = vec4(vC * a * vA * uAlpha, 1.0);
  }`;

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const ease = (t) => t * t * (3 - 2 * t);
const autoMode = () => { const h = new Date().getHours(); return h >= 6 && h < 18 ? 'day' : 'night'; };
function hasWebGL2() {
  try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; }
}

/* ------------------------------------------------------------ main */
export async function createClassroomBackground(container, options = {}) {
  const o = { ...DEFAULTS, ...options };
  const base = new URL(o.assets, document.baseURI).href.replace(/\/?$/, '/');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let mode = o.mode === 'auto' ? autoMode() : o.mode;

  if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
  container.style.overflow = 'hidden';

  /* posters: instant first paint + fallback */
  const posters = {};
  for (const v of ['day', 'night']) {
    const el = document.createElement('div');
    el.className = 'classroom-bg-poster';
    Object.assign(el.style, {
      position: 'absolute', inset: '0', backgroundSize: 'cover', backgroundRepeat: 'no-repeat',
      backgroundPosition: `${o.focus[0] * 100}% ${o.focus[1] * 100}%`,
      opacity: v === mode ? '1' : '0', transition: `opacity ${o.transition}s ease`,
    });
    el.style.backgroundImage = `url("${base}poster_${v}_small.webp")`;
    const img = new Image();
    img.onload = () => { el.style.backgroundImage = `url("${base}poster_${v}.webp")`; };
    if (v === mode) img.src = `${base}poster_${v}.webp`; else setTimeout(() => { img.src = `${base}poster_${v}.webp`; }, 4000);
    container.appendChild(el);
    posters[v] = el;
  }
  const api = {
    mode: () => mode,
    setMode: async (m) => { if (m === 'auto') m = autoMode(); for (const [v, el] of Object.entries(posters)) el.style.opacity = v === m ? '1' : '0'; mode = m; },
    dispose: () => { for (const el of Object.values(posters)) el.remove(); },
    webgl: false,
  };
  if (!hasWebGL2()) { o.onReady?.(api); return api; }

  /* data */
  const [info, bin, lightImg] = await Promise.all([
    fetch(base + 'ryokan.json').then((r) => r.json()),
    fetch(base + 'ryokan.bin').then((r) => r.arrayBuffer()),
    fetch(base + 'light.png').then((r) => r.blob()).then((b) => createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })),
  ]);

  /* renderer */
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, o.maxPixelRatio));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  const canvas = renderer.domElement;
  Object.assign(canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', display: 'block', opacity: '0', transition: 'opacity 1.2s ease' });
  container.appendChild(canvas);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050302);

  /* light grid → 6 x 3D textures */
  const g = info.grid, [nx, ny, nz] = g.dims;
  const cv = document.createElement('canvas');
  cv.width = lightImg.width; cv.height = lightImg.height;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  cx.drawImage(lightImg, 0, 0);
  const px = cx.getImageData(0, 0, cv.width, cv.height).data;
  const gridTex = [];
  for (let d = 0; d < 6; d++) {
    const arr = new Uint8Array(nx * ny * nz * 4);
    for (let z = 0; z < nz; z++) {
      const r = Math.floor(z / g.cols), c = z % g.cols;
      for (let y = 0; y < ny; y++) {
        const srow = (d * g.th + r * ny + y) * cv.width + c * nx;
        for (let x = 0; x < nx; x++) {
          const s = (srow + x) * 4, t = ((z * ny + y) * nx + x) * 4;
          arr[t] = px[s]; arr[t + 1] = px[s + 1]; arr[t + 2] = px[s + 2]; arr[t + 3] = 255;
        }
      }
    }
    const tex = new THREE.Data3DTexture(arr, nx, ny, nz);
    tex.format = THREE.RGBAFormat; tex.type = THREE.UnsignedByteType;
    tex.minFilter = tex.magFilter = THREE.LinearFilter;
    tex.wrapS = tex.wrapT = tex.wrapR = THREE.ClampToEdgeWrapping;
    tex.unpackAlignment = 1; tex.needsUpdate = true;
    gridTex.push(tex);
  }

  /* shared uniforms */
  const shared = {
    tPX: { value: gridTex[0] }, tNX: { value: gridTex[1] }, tPY: { value: gridTex[2] },
    tNY: { value: gridTex[3] }, tPZ: { value: gridTex[4] }, tNZ: { value: gridTex[5] },
    uOrg: { value: new THREE.Vector3(...g.origin) },
    uInv: { value: new THREE.Vector3(1 / (nx * g.step), 1 / (ny * g.step), 1 / (nz * g.step)) },
    uVmax: { value: g.vmax }, uExposure: { value: 1 }, uNight: { value: mode === 'night' ? 1 : 0 },
    uTime: { value: 0 }, uEmitK: { value: 0.5 }, uCam: { value: new THREE.Vector3() },
  };
  const col = (h) => new THREE.Color(h);
  function makeMaterial(name) {
    const m = MATS[name] || { k: 'flat', a: '#555555' };
    const U = {
      ...shared,
      uKind: { value: KIND[m.k] }, uA: { value: col(m.a || m.c || '#888888') }, uB: { value: col(m.b || '#888888') },
      uC: { value: col(m.c && m.k !== 'emit' ? m.c : '#888888') }, uD: { value: col('#888888') }, uM: { value: col('#000000') },
      uP: { value: new THREE.Vector2(1, 0.1) },
    };
    if (m.k === 'floor') { U.uA.value = col(m.c[0]); U.uB.value = col(m.c[1]); U.uC.value = col(m.c[2]); U.uD.value = col(m.c[3]); U.uM.value = col(m.m); U.uP.value.set(m.pw, m.ph); }
    if (m.k === 'stone') U.uP.value.set(m.s || 2, 0);
    if (m.k === 'flat') U.uP.value.set(1, m.v || 0.04);
    if (m.k === 'emit') { U.uA.value = col(m.c); U.uP.value.set(m.s, 0); }
    return new THREE.ShaderMaterial({ uniforms: U, vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide, transparent: m.k === 'water', depthWrite: m.k !== 'water' });
  }

  /* geometry (blender z-up -> three y-up) */
  const root = new THREE.Group();
  scene.add(root);
  for (const [name, e] of Object.entries(info.meshes)) {
    const P = new Float32Array(bin, e.p, e.n * 3);
    const pos = new Float32Array(e.n * 3);
    for (let i = 0; i < e.n; i++) { pos[i * 3] = P[i * 3]; pos[i * 3 + 1] = P[i * 3 + 2]; pos[i * 3 + 2] = -P[i * 3 + 1]; }
    const idx = e.i32 ? new Uint32Array(bin, e.i, e.ni) : new Uint16Array(bin, e.i, e.ni);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const uvs = new Uint16Array(bin, e.uv, e.n * 2);
    const uvf = new Float32Array(e.n * 2);
    for (let i = 0; i < uvf.length; i++) uvf[i] = THREE.DataUtils.fromHalfFloat(uvs[i]);
    geo.setAttribute('uv', new THREE.BufferAttribute(uvf, 2));
    geo.setIndex(new THREE.BufferAttribute(idx.slice(), 1));
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, makeMaterial(name));
    mesh.name = name;
    mesh.frustumCulled = false;
    if (name === 'water') mesh.renderOrder = 2;
    root.add(mesh);
  }

  /* glow sprites at lanterns + dust motes */
  const glowN = info.glow.length;
  const dustN = o.dust ? 260 : 0;
  const total = glowN + dustN;
  const gp = new Float32Array(total * 3), gs = new Float32Array(total * 4), gc = new Float32Array(total * 3);
  info.glow.forEach((l, i) => {
    gp.set([l.p[0], l.p[2] + 0.1, -l.p[1]], i * 3);
    gs.set([Math.random(), Math.random(), Math.random(), 3.4 * l.s], i * 4);
    gc.set([1.0, 0.55, 0.2], i * 3);
  });
  for (let i = glowN; i < total; i++) {
    gp.set([-18 + Math.random() * 34, 0.3 + Math.random() * 7, -12 + Math.random() * 20], i * 3);
    gs.set([Math.random(), Math.random(), Math.random(), 0.08 + Math.random() * 0.14], i * 4);
    gc.set([1.0, 0.72, 0.45], i * 3);
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.BufferAttribute(gp, 3));
  sg.setAttribute('aSeed', new THREE.BufferAttribute(gs, 4));
  sg.setAttribute('aColor', new THREE.BufferAttribute(gc, 3));
  const spriteMat = new THREE.ShaderMaterial({
    uniforms: { uTime: shared.uTime, uSize: { value: 120 }, uAlpha: { value: 0.55 } },
    vertexShader: SPRITE_VERT, fragmentShader: SPRITE_FRAG,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const sprites = new THREE.Points(sg, spriteMat);
  sprites.frustumCulled = false;
  sprites.renderOrder = 5;
  scene.add(sprites);

  /* camera: Blender camera, 20mm on a 36mm sensor, pitch 19°, shift -0.038 */
  const ASPECT = 16 / 9;
  const camera = new THREE.PerspectiveCamera(2 * Math.atan(18 / 20 / ASPECT) * 180 / Math.PI, ASPECT, 0.1, 300);
  camera.filmGauge = 36;
  camera.filmOffset = -0.0383 * 36;
  const basePos = new THREE.Vector3(0, 6.5, 10);
  const pitch = THREE.MathUtils.degToRad(19);
  const dir = new THREE.Vector3(0, -Math.sin(pitch), -Math.cos(pitch));
  const lookTarget = basePos.clone().addScaledVector(dir, 20);
  const right = new THREE.Vector3(1, 0, 0), up = new THREE.Vector3(0, 1, 0);
  camera.position.copy(basePos);
  camera.lookAt(lookTarget);

  const EXPOSURE = { day: 0.19, night: 0.1 };
  let night = mode === 'night' ? 1 : 0;
  const applyNight = () => {
    shared.uNight.value = night;
    shared.uExposure.value = THREE.MathUtils.lerp(EXPOSURE.day, EXPOSURE.night, night);
    spriteMat.uniforms.uAlpha.value = THREE.MathUtils.lerp(0.5, 0.7, night);
  };
  applyNight();

  function resize() {
    const w = Math.max(1, container.clientWidth), h = Math.max(1, container.clientHeight);
    renderer.setSize(w, h, false);
    const s = Math.max(w / ASPECT, h);
    const fw = s * ASPECT, fh = s;
    camera.aspect = ASPECT;
    camera.setViewOffset(fw, fh, (fw - w) * o.focus[0], (fh - h) * o.focus[1], w, h);
    camera.updateProjectionMatrix();
    spriteMat.uniforms.uSize.value = 120 * renderer.getPixelRatio() * (h / 1080);
    requestRender();
  }

  /* pointer parallax */
  const ptr = new THREE.Vector2(), cur = new THREE.Vector2();
  let lastMove = -1e9;
  function onPointer(e) {
    ptr.set((e.clientX / innerWidth) * 2 - 1, -((e.clientY / innerHeight) * 2 - 1));
    lastMove = performance.now();
  }
  if (o.parallax > 0 && !reducedMotion) addEventListener('pointermove', onPointer, { passive: true });

  /* day / night */
  let transition = null;
  async function setMode(m) {
    if (m === 'auto') m = autoMode();
    if (m === mode && !transition) return;
    for (const [v, el] of Object.entries(posters)) el.style.opacity = v === m ? '1' : '0';
    transition = { start: performance.now(), from: night, to: m === 'night' ? 1 : 0 };
    mode = m;
    requestRender();
  }

  /* loop */
  const clock = new THREE.Clock();
  let raf = 0, running = false, visible = true, revealed = false;
  function requestRender() { if (!running) frame(); }
  function frame() {
    raf = 0;
    const dt = Math.min(clock.getDelta(), 0.1);
    const now = performance.now();
    const animate = !reducedMotion;
    if (animate) shared.uTime.value += dt;
    if (transition) {
      const k = clamp01((now - transition.start) / (o.transition * 1000));
      night = THREE.MathUtils.lerp(transition.from, transition.to, ease(k));
      if (k >= 1) transition = null;
      applyNight();
    }
    if (animate && o.parallax > 0) {
      const idle = now - lastMove > 4000;
      const t = shared.uTime.value;
      const tx = idle ? Math.sin(t * 0.13) * 0.35 : ptr.x;
      const ty = idle ? Math.sin(t * 0.17) * 0.25 : ptr.y;
      const k = 1 - Math.exp(-dt * 2.2);
      cur.x += (tx - cur.x) * k; cur.y += (ty - cur.y) * k;
      camera.position.copy(basePos).addScaledVector(right, cur.x * 0.45 * o.parallax).addScaledVector(up, cur.y * 0.2 * o.parallax);
      camera.lookAt(lookTarget);
    }
    shared.uCam.value.copy(camera.position);
    renderer.render(scene, camera);
    if (!revealed) {
      revealed = true;
      requestAnimationFrame(() => { canvas.style.opacity = '1'; });
      setTimeout(() => { for (const el of Object.values(posters)) el.style.visibility = 'hidden'; }, 1400);
      o.onReady?.(api);
    }
    running = visible && (animate || transition !== null);
    if (running) raf = requestAnimationFrame(frame);
  }
  function setVisible(v) { visible = v; if (v && !running) { clock.getDelta(); frame(); } }
  document.addEventListener('visibilitychange', () => setVisible(!document.hidden));
  const io = new IntersectionObserver((e) => setVisible(e[0].isIntersecting && !document.hidden));
  io.observe(container);
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  let autoTimer = o.mode === 'auto' ? setInterval(() => setMode('auto'), 5 * 60 * 1000) : null;

  Object.assign(api, {
    webgl: true, renderer, scene, camera, shared,
    setMode: (m) => { if (autoTimer && m !== 'auto') { clearInterval(autoTimer); autoTimer = null; } return setMode(m); },
    dispose() {
      cancelAnimationFrame(raf); running = false; clearInterval(autoTimer);
      ro.disconnect(); io.disconnect(); removeEventListener('pointermove', onPointer);
      scene.traverse((n) => { n.geometry?.dispose(); n.material?.dispose?.(); });
      gridTex.forEach((t) => t.dispose());
      renderer.dispose(); canvas.remove();
      for (const el of Object.values(posters)) el.remove();
    },
  });
  resize();
  return api;
}
