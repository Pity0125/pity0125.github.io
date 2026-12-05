/**
 * Classroom background (sunset / moonlight) for three.js.
 *
 *   import { createClassroomBackground } from './classroom-bg.js';
 *   const bg = await createClassroomBackground(document.querySelector('#bg'), { mode: 'auto' });
 *   bg.setMode('night');
 *
 * Everything you see is baked in Blender (Cycles) into one texture atlas per variant (the sheer curtains
 * use the camera-projected still instead), so the GPU cost is a few draw calls of unlit geometry. The poster image shows instantly; the 3D scene fades in on top of
 * it with the same crop (CSS background-size: cover), then adds parallax, swaying curtains, light shafts
 * and dust.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

const DEFAULTS = {
  assets: new URL('./assets/', import.meta.url).href, // folder with classroom.glb, scene.json, textures/, posters
  mode: 'auto',          // 'day' | 'night' | 'auto' (day 06:00-18:00 local time)
  quality: 'auto',       // 'high' = 4K atlas, 'low' = 2K atlas, 'auto' = pick by screen size
  parallax: 1,           // 0 turns pointer parallax off
  dust: true,
  focus: [0.5, 0.5],     // crop focus, same meaning as CSS background-position (0..1)
  maxPixelRatio: 1.75,
  transition: 1.6,       // seconds for a day <-> night crossfade
  preloadOther: true,    // fetch the other variant in the background once the first one is shown
  dracoPath: 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/',
  fxStrength: 1.9,       // light shaft / glow overlay strength
  dustAmount: 2.2,       // particle count multiplier (1 = original)
  dustSize: 17,
  onReady: null,
};

/* ------------------------------------------------------------------ shaders */
const BAKED_VERT = /* glsl */`
  uniform float uTime;
  uniform float uSway;
  uniform vec2 uSwayRange;   // x = top height, y = bottom height
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec3 p = position;
    if (uSway > 0.0) {
      float w = clamp((uSwayRange.x - p.y) / (uSwayRange.x - uSwayRange.y), 0.0, 1.0);
      w *= w;
      float ph = p.z * 1.7;
      p.x += (sin(uTime * 0.85 + ph) * 0.045 + sin(uTime * 2.05 + ph * 2.3 + p.y * 3.0) * 0.012) * w * uSway;
      p.z += sin(uTime * 0.63 + ph * 0.8) * 0.022 * w * uSway;
    }
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }`;

const BAKED_FRAG = /* glsl */`
  uniform sampler2D uMapA;
  uniform sampler2D uMapB;
  uniform float uMix;
  varying vec2 vUv;
  void main() {
    vec3 a = texture2D(uMapA, vUv).rgb;
    vec3 b = texture2D(uMapB, vUv).rgb;
    gl_FragColor = vec4(mix(a, b, uMix), 1.0);
    #include <colorspace_fragment>
  }`;

// sheer curtains: the clean Cycles still is projected from the base camera onto the curtain mesh (rest pose),
// so the see-through look (frames, tree, sky behind the fabric) matches the render while the cloth sways
const CURTAIN_VERT = /* glsl */`
  uniform float uTime;
  uniform float uSway;
  uniform vec2 uSwayRange;
  uniform mat4 uProj;        // base camera (overscan frame) view-projection
  varying vec4 vProj;
  void main() {
    vProj = uProj * modelMatrix * vec4(position, 1.0);
    vec3 p = position;
    if (uSway > 0.0) {
      float w = clamp((uSwayRange.x - p.y) / (uSwayRange.x - uSwayRange.y), 0.0, 1.0);
      w *= w;
      float ph = p.z * 1.7;
      p.x += (sin(uTime * 0.85 + ph) * 0.045 + sin(uTime * 2.05 + ph * 2.3 + p.y * 3.0) * 0.012) * w * uSway;
      p.z += sin(uTime * 0.63 + ph * 0.8) * 0.022 * w * uSway;
    }
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }`;

const CURTAIN_FRAG = /* glsl */`
  uniform sampler2D uMapA;
  uniform sampler2D uMapB;
  uniform float uMix;
  uniform vec4 uRect;        // u0, v0, u1, v1 of the texture inside the overscan frame (v up)
  varying vec4 vProj;
  void main() {
    vec2 s = vProj.xy / vProj.w * 0.5 + 0.5;
    vec2 t = (s - uRect.xy) / (uRect.zw - uRect.xy);
    t.y = 1.0 - t.y;
    vec3 c = mix(texture2D(uMapA, t).rgb, texture2D(uMapB, t).rgb, uMix);
    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
  }`;

// light shafts + glow, stored as (poster - clean render) in display space -> added straight to the canvas
const FX_VERT = /* glsl */`
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const FX_FRAG = /* glsl */`
  uniform sampler2D uFxA;
  uniform sampler2D uFxB;
  uniform float uMix;
  uniform float uTime;
  uniform float uStrength;
  varying vec2 vUv;
  void main() {
    vec3 c = mix(texture2D(uFxA, vUv).rgb, texture2D(uFxB, vUv).rgb, uMix);
    float breathe = 0.9 + 0.1 * sin(uTime * 0.55 + vUv.x * 2.2 - vUv.y * 1.4);
    gl_FragColor = vec4(c * uStrength * breathe, 1.0);
  }`;

const DUST_VERT = /* glsl */`
  attribute vec3 seed;
  uniform float uTime;
  uniform float uSize;
  uniform float uMix;
  uniform mat4 uFxMatrix;
  uniform sampler2D uFxA;
  uniform sampler2D uFxB;
  varying float vAlpha;
  void main() {
    vec3 p = position + vec3(
      sin(uTime * 0.11 + seed.x * 40.0) * 0.32,
      sin(uTime * 0.07 + seed.y * 40.0) * 0.22,
      cos(uTime * 0.09 + seed.z * 40.0) * 0.32);
    vec4 c = uFxMatrix * vec4(p, 1.0);
    vec2 suv = c.xy / c.w * 0.5 + 0.5;
    vec3 fx = mix(texture2D(uFxA, vec2(suv.x, 1.0 - suv.y)).rgb, texture2D(uFxB, vec2(suv.x, 1.0 - suv.y)).rgb, uMix);
    float lit = smoothstep(0.006, 0.1, dot(fx, vec3(0.333)));
    float tw = 0.55 + 0.45 * sin(uTime * (0.8 + seed.x) + seed.y * 60.0);
    vAlpha = (0.16 + 1.5 * lit) * tw;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = uSize * (0.6 + seed.z) / -mv.z;
    gl_Position = projectionMatrix * mv;
  }`;

const DUST_FRAG = /* glsl */`
  uniform vec3 uColor;
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.0, d);
    gl_FragColor = vec4(uColor * a * a * vAlpha, 1.0);
  }`;

/* ------------------------------------------------------------------ helpers */
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const ease = (t) => t * t * (3 - 2 * t);

function autoMode() {
  const h = new Date().getHours() + new Date().getMinutes() / 60;
  return h >= 6 && h < 18 ? 'day' : 'night';
}

function hasWebGL2() {
  try {
    return !!document.createElement('canvas').getContext('webgl2');
  } catch {
    return false;
  }
}

async function fetchTexture(url, srgb, renderer, mips = true) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  const blob = await res.blob();
  let source;
  try {
    source = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  } catch {
    source = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = URL.createObjectURL(blob);
    });
  }
  const tex = new THREE.Texture(source);
  tex.flipY = false;                                   // glTF UV convention (row 0 = top)
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  // the baked atlas is laid out for ~1 texel per screen pixel, so it needs no mipmaps (they would only
  // bleed neighbouring UV islands into each other)
  tex.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = mips;
  tex.needsUpdate = true;
  return tex;
}

/* ------------------------------------------------------------------ main */
export async function createClassroomBackground(container, options = {}) {
  const o = { ...DEFAULTS, ...options };
  const base = new URL(o.assets, document.baseURI).href.replace(/\/?$/, '/');
  const info = await fetch(base + 'scene.json').then((r) => r.json());
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let mode = o.mode === 'auto' ? autoMode() : o.mode;

  if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
  container.style.overflow = 'hidden';

  /* ---------- posters (instant first paint + no-WebGL fallback) ---------- */
  const posters = {};
  for (const v of ['day', 'night']) {
    const el = document.createElement('div');
    el.className = 'classroom-bg-poster';
    Object.assign(el.style, {
      position: 'absolute', inset: '0', backgroundSize: 'cover', backgroundRepeat: 'no-repeat',
      backgroundPosition: `${o.focus[0] * 100}% ${o.focus[1] * 100}%`,
      opacity: v === mode ? '1' : '0', transition: `opacity ${o.transition}s ease`,
    });
    const small = base + info.textures[v].poster_small;
    const full = base + info.textures[v].poster;
    el.style.backgroundImage = `url("${small}")`;
    const img = new Image();
    img.onload = () => { el.style.backgroundImage = `url("${full}")`; };
    if (v === mode) img.src = full; else setTimeout(() => { img.src = full; }, 4000);
    container.appendChild(el);
    posters[v] = el;
  }

  const api = {
    mode: () => mode,
    setMode: async (m) => { if (m === 'auto') m = autoMode(); showPoster(m); mode = m; },
    dispose: () => { for (const el of Object.values(posters)) el.remove(); },
    webgl: false,
  };
  function showPoster(m) {
    for (const [v, el] of Object.entries(posters)) el.style.opacity = v === m ? '1' : '0';
  }
  if (!hasWebGL2()) {
    o.onReady?.(api);
    return api;
  }

  /* ---------- renderer ---------- */
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, o.maxPixelRatio));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  const canvas = renderer.domElement;
  Object.assign(canvas.style, {
    position: 'absolute', inset: '0', width: '100%', height: '100%', display: 'block',
    opacity: '0', transition: 'opacity 1.2s ease',
  });
  container.appendChild(canvas);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);

  /* ---------- camera ---------- */
  const cam = info.camera;
  const basePos = new THREE.Vector3(...cam.position);
  const baseQuat = new THREE.Quaternion(...cam.quaternion);
  const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(baseQuat);
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(baseQuat);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(baseQuat);
  const lookTarget = basePos.clone().addScaledVector(forward, 7);
  const camera = new THREE.PerspectiveCamera(cam.fov, cam.aspect, cam.near, cam.far);
  camera.position.copy(basePos);
  camera.quaternion.copy(baseQuat);

  const tanV = Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2);
  const fxCam = new THREE.PerspectiveCamera(THREE.MathUtils.radToDeg(2 * Math.atan(tanV * cam.overscan)), cam.aspect, 0.05, 100);
  fxCam.position.copy(basePos);
  fxCam.quaternion.copy(baseQuat);
  fxCam.updateMatrixWorld();
  const fxMatrix = new THREE.Matrix4().multiplyMatrices(fxCam.projectionMatrix, fxCam.matrixWorldInverse);

  /* ---------- quality ---------- */
  const screenPx = Math.max(screen.width, screen.height) * Math.min(window.devicePixelRatio || 1, o.maxPixelRatio);
  const maxTex = renderer.capabilities.maxTextureSize;
  const useSmall = o.quality === 'low' || maxTex < 4096 || (o.quality === 'auto' && (screenPx <= 1500 || navigator.connection?.saveData));

  /* ---------- load geometry + first variant ---------- */
  const draco = new DRACOLoader().setDecoderPath(o.dracoPath);
  const gltfLoader = new GLTFLoader().setDRACOLoader(draco);
  const variants = {};
  const projectedCurtains = !!(info.curtainRect && info.textures.day.curtains);
  function loadVariant(v) {
    if (!variants[v]) {
      const t = info.textures[v];
      const jobs = {
        room_arch: fetchTexture(base + (useSmall ? t.room_arch_small : t.room_arch), true, renderer),
        room_furn: fetchTexture(base + (useSmall ? t.room_furn_small : t.room_furn), true, renderer),
        room_parq: fetchTexture(base + (useSmall ? t.room_parq_small : t.room_parq), true, renderer),
        outside: fetchTexture(base + t.outside, true, renderer),
        fx: fetchTexture(base + t.fx, false, renderer),
      };
      if (projectedCurtains) jobs.curtains = fetchTexture(base + (useSmall ? t.curtains_small : t.curtains), true, renderer);
      const keys = Object.keys(jobs);
      variants[v] = Promise.all(Object.values(jobs)).then((texs) => {
        const out = {};
        texs.forEach((tex, i) => {
          tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
          renderer.initTexture(tex);
          out[keys[i]] = tex;
        });
        return out;
      });
    }
    return variants[v];
  }
  const [gltf, first, roomGltf] = await Promise.all([gltfLoader.loadAsync(base + 'classroom.glb'), loadVariant(mode), gltfLoader.loadAsync(base + info.roomModel)]);
  draco.dispose();

  const uniforms = { uTime: { value: 0 }, uMix: { value: 0 } };
  const swaps = [];                       // texture pairs crossfaded on day <-> night: { a, b, key }
  const swayRange = new THREE.Vector2(info.curtains.top, info.curtains.bottom);
  function track(m, a, b, key) {
    swaps.push({ a: m.uniforms[a], b: m.uniforms[b], key });
    return m;
  }
  function bakedMaterial(key, sway, side = THREE.FrontSide) {
    return track(new THREE.ShaderMaterial({
      uniforms: {
        uTime: uniforms.uTime, uMix: uniforms.uMix,
        uMapA: { value: first[key] }, uMapB: { value: first[key] },
        uSway: { value: sway ? 1 : 0 }, uSwayRange: { value: swayRange },
      },
      vertexShader: BAKED_VERT, fragmentShader: BAKED_FRAG, side,
    }), 'uMapA', 'uMapB', key);
  }
  function curtainMaterial(sway) {
    return track(new THREE.ShaderMaterial({
      uniforms: {
        uTime: uniforms.uTime, uMix: uniforms.uMix,
        uMapA: { value: first.curtains }, uMapB: { value: first.curtains },
        uSway: { value: sway ? 1 : 0 }, uSwayRange: { value: swayRange },
        uProj: { value: fxMatrix }, uRect: { value: new THREE.Vector4(...info.curtainRect) },
      },
      vertexShader: CURTAIN_VERT, fragmentShader: CURTAIN_FRAG, side: THREE.DoubleSide,
    }), 'uMapA', 'uMapB', 'curtains');
  }
  gltf.scene.traverse((n) => {
    if (!n.isMesh) return;
    if (n.name.startsWith('Web_Outside')) n.material = bakedMaterial('outside', false, THREE.DoubleSide);
    else if (n.name.startsWith('Web_Curtains')) {
      n.material = projectedCurtains ? curtainMaterial(!reducedMotion)
        : bakedMaterial('room', !reducedMotion, THREE.DoubleSide);   // older assets: curtains in the atlas
    }
    else n.visible = false;               // the old room atlas is replaced by the new room models below
    n.frustumCulled = false;
  });
  scene.add(gltf.scene);
  // new room / furniture / floor: object-space baked textures (unlit), authored in the same world as the old room
  roomGltf.scene.traverse((n) => {
    if (!n.isMesh) return;
    n.material = bakedMaterial(n.name.replace('Web_Room_', 'room_'), false);
    n.frustumCulled = false;
  });
  scene.add(roomGltf.scene);

  /* ---------- light shaft / glow overlay ---------- */
  const fxDist = info.fxDistance;
  const fxGeo = new THREE.PlaneGeometry(
    2 * fxDist * tanV * cam.aspect * cam.overscan, 2 * fxDist * tanV * cam.overscan);
  const fxUv = fxGeo.attributes.uv;
  for (let i = 0; i < fxUv.count; i++) fxUv.setY(i, 1 - fxUv.getY(i));
  const fxMat = new THREE.ShaderMaterial({
    uniforms: { uFxA: { value: first.fx }, uFxB: { value: first.fx }, uMix: uniforms.uMix, uTime: uniforms.uTime, uStrength: { value: o.fxStrength } },
    vertexShader: FX_VERT, fragmentShader: FX_FRAG,
    transparent: true, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false,
  });
  track(fxMat, 'uFxA', 'uFxB', 'fx');
  const fxMesh = new THREE.Mesh(fxGeo, fxMat);
  fxMesh.position.copy(basePos).addScaledVector(forward, fxDist);
  fxMesh.quaternion.copy(baseQuat);
  fxMesh.renderOrder = 10;
  fxMesh.frustumCulled = false;
  scene.add(fxMesh);

  /* ---------- dust ---------- */
  let dustMat = null;
  if (o.dust && !reducedMotion) {
    const count = Math.round((useSmall ? 140 : 280) * o.dustAmount);
    const lo = new THREE.Vector3(...info.room.min), hi = new THREE.Vector3(...info.room.max);
    const min = lo.clone().min(hi), max = lo.clone().max(hi);
    const pos = new Float32Array(count * 3), seed = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = THREE.MathUtils.lerp(min.x, max.x, Math.random());
      pos[i * 3 + 1] = THREE.MathUtils.lerp(min.y + 0.3, max.y, Math.random());
      pos[i * 3 + 2] = THREE.MathUtils.lerp(min.z, max.z, Math.random());
      seed[i * 3] = Math.random(); seed[i * 3 + 1] = Math.random(); seed[i * 3 + 2] = Math.random();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('seed', new THREE.BufferAttribute(seed, 3));
    dustMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: uniforms.uTime, uMix: uniforms.uMix, uFxA: fxMat.uniforms.uFxA, uFxB: fxMat.uniforms.uFxB,
        uFxMatrix: { value: fxMatrix }, uSize: { value: o.dustSize }, uColor: { value: new THREE.Color() },
      },
      vertexShader: DUST_VERT, fragmentShader: DUST_FRAG,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const pts = new THREE.Points(g, dustMat);
    pts.frustumCulled = false;
    pts.renderOrder = 5;
    scene.add(pts);
  }
  const dustDay = new THREE.Color(1.0, 0.86, 0.66), dustNight = new THREE.Color(0.72, 0.8, 1.0);
  let night = mode === 'night' ? 1 : 0;

  /* ---------- sizing: same crop as CSS background-size: cover ---------- */
  function resize() {
    const w = Math.max(1, container.clientWidth), h = Math.max(1, container.clientHeight);
    renderer.setSize(w, h, false);
    const s = Math.max(w / cam.aspect, h);        // virtual 16:9 frame that covers the viewport
    const fw = s * cam.aspect, fh = s;
    camera.aspect = cam.aspect;
    camera.setViewOffset(fw, fh, (fw - w) * o.focus[0], (fh - h) * o.focus[1], w, h);
    camera.updateProjectionMatrix();
    if (dustMat) dustMat.uniforms.uSize.value = o.dustSize * renderer.getPixelRatio() * (h / 1080);
    requestRender();
  }

  /* ---------- pointer parallax ---------- */
  const ptr = new THREE.Vector2(), cur = new THREE.Vector2();
  let lastMove = -1e9;
  function onPointer(e) {
    ptr.set((e.clientX / innerWidth) * 2 - 1, -((e.clientY / innerHeight) * 2 - 1));
    lastMove = performance.now();
  }
  if (o.parallax > 0 && !reducedMotion) addEventListener('pointermove', onPointer, { passive: true });

  /* ---------- day / night ---------- */
  let transition = null;
  async function setMode(m) {
    if (m === 'auto') m = autoMode();
    if (m === mode && !transition) return;
    showPoster(m);
    const target = await loadVariant(m);
    if (transition) finishTransition();
    if (m === mode) return;
    for (const s of swaps) s.b.value = target[s.key];     // A keeps the current variant, B fades in
    uniforms.uMix.value = 0;
    transition = { start: performance.now(), target: m, nightFrom: night, nightTo: m === 'night' ? 1 : 0, tex: target };
    mode = m;
    requestRender();
  }
  function finishTransition() {
    const t = transition.tex;
    for (const s of swaps) s.a.value = s.b.value = t[s.key];
    uniforms.uMix.value = 0;
    transition = null;
  }

  /* ---------- loop ---------- */
  const clock = new THREE.Clock();
  let raf = 0, running = false, visible = true, needsRender = true, revealed = false;
  function requestRender() { needsRender = true; if (!running) frame(); }
  function frame() {
    raf = 0;
    const dt = Math.min(clock.getDelta(), 0.1);
    const now = performance.now();
    const animate = !reducedMotion;
    if (animate) uniforms.uTime.value += dt;

    if (transition) {
      const k = clamp01((now - transition.start) / (o.transition * 1000));
      uniforms.uMix.value = ease(k);
      night = THREE.MathUtils.lerp(transition.nightFrom, transition.nightTo, ease(k));
      if (k >= 1) finishTransition();
    }
    if (dustMat) dustMat.uniforms.uColor.value.copy(dustDay).lerp(dustNight, night);

    if (animate && o.parallax > 0) {
      const idle = now - lastMove > 4000;
      const tx = idle ? Math.sin(uniforms.uTime.value * 0.13) * 0.35 : ptr.x;
      const ty = idle ? Math.sin(uniforms.uTime.value * 0.17) * 0.25 : ptr.y;
      const k = 1 - Math.exp(-dt * 2.2);
      cur.x += (tx - cur.x) * k;
      cur.y += (ty - cur.y) * k;
      camera.position.copy(basePos)
        .addScaledVector(right, cur.x * 0.1 * o.parallax)
        .addScaledVector(up, cur.y * 0.045 * o.parallax);
      camera.lookAt(lookTarget);
    }
    renderer.render(scene, camera);
    needsRender = false;
    if (!revealed) {
      revealed = true;
      requestAnimationFrame(() => { canvas.style.opacity = '1'; });
      setTimeout(() => { for (const el of Object.values(posters)) el.style.visibility = 'hidden'; }, 1400);
      o.onReady?.(api);
      if (o.preloadOther) {
        const other = mode === 'day' ? 'night' : 'day';
        const later = (fn) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: 4000 }) : setTimeout(fn, 1500));
        later(() => loadVariant(other));
      }
    }
    running = visible && (animate || transition !== null);
    if (running) raf = requestAnimationFrame(frame);
  }
  function setVisible(v) {
    visible = v;
    if (v && !running) { clock.getDelta(); frame(); }
  }
  document.addEventListener('visibilitychange', () => setVisible(!document.hidden));
  const io = new IntersectionObserver((e) => setVisible(e[0].isIntersecting && !document.hidden));
  io.observe(container);
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  let autoTimer = o.mode === 'auto' ? setInterval(() => setMode('auto'), 5 * 60 * 1000) : null;

  Object.assign(api, {
    webgl: true,
    renderer, scene, camera,
    setMode: (m) => {
      if (autoTimer && m !== 'auto') { clearInterval(autoTimer); autoTimer = null; }
      return setMode(m);
    },
    dispose() {
      cancelAnimationFrame(raf);
      running = false;
      clearInterval(autoTimer);
      ro.disconnect();
      io.disconnect();
      removeEventListener('pointermove', onPointer);
      scene.traverse((n) => { n.geometry?.dispose(); n.material?.dispose?.(); });
      Promise.all(Object.values(variants)).then((vs) => vs.forEach((v) => Object.values(v).forEach((t) => t.dispose())));
      renderer.dispose();
      canvas.remove();
      for (const el of Object.values(posters)) el.remove();
    },
  });
  resize();
  return api;
}
