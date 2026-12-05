/**
 * layers-bg.js — 分層教室背景（黃昏／月夜），純 DOM + CSS，無需 WebGL。
 * 與先前的 3D 背景同一組 API：createClassroomBackground(container, { mode, focus, parallax, dust, onReady })
 * 回傳 { setMode, mode, dispose, webgl:false }。
 */
const DAY = ['00_background', '05_curtain_left', '06_curtain_middle', '07_curtain_right', '01_teacher_desk', '02_desks_back', '03_desks_middle', '04_desks_front', '08_light_beams'];
const DEPTH = { '00_background': 2, '05_curtain_left': 5, '06_curtain_middle': 3, '07_curtain_right': 2, '01_teacher_desk': 2, '02_desks_back': 4, '03_desks_middle': 7, '04_desks_front': 11, '08_light_beams': 3 };
const CURTAIN = { '05_curtain_left': 'c1', '06_curtain_middle': 'c2', '07_curtain_right': 'c3' };
const W = 1672, H = 941;

const CSS = `
.lb-wrap{position:absolute;inset:0;overflow:hidden;background:#1a1008}
.lb-stage{position:absolute;aspect-ratio:1672/941;transition:opacity var(--lb-t,1.6s) ease}
.lb-stage img,.lb-stage canvas{position:absolute;inset:0;width:100%;height:100%;will-change:translate;user-select:none}
.lb-stage .curtain{animation:lb-sway 6s ease-in-out infinite alternate}
.lb-stage .c1{transform-origin:3% 0}
.lb-stage .c2{transform-origin:25% 4%;animation-duration:5s;animation-delay:-2s}
.lb-stage .c3{transform-origin:34% 16%;animation-duration:7s;animation-delay:-4s}
.lb-shafts{position:absolute;inset:0;mix-blend-mode:screen;pointer-events:none;will-change:translate}
.lb-shafts i{position:absolute;display:block;transform-origin:0 50%;border-radius:50%/50%;filter:blur(var(--lb-blur,12px));opacity:var(--lb-o,.5);animation:lb-shaft var(--lb-d,9s) ease-in-out infinite alternate;animation-delay:var(--lb-dl,0s)}
.lb-shafts .glow{position:absolute;border-radius:50%;filter:blur(28px);animation:lb-shaft 10s ease-in-out infinite alternate}
@keyframes lb-shaft{from{opacity:calc(var(--lb-o,.5)*.7);translate:0 0}to{opacity:var(--lb-o,.5);translate:1.2% .8%}}
.lb-stage .beams{mix-blend-mode:screen;animation:lb-glow 8s ease-in-out infinite alternate}
@keyframes lb-sway{from{transform:skewX(0) scaleX(1)}to{transform:skewX(-.9deg) scaleX(1.008)}}
@keyframes lb-glow{from{opacity:.35}to{opacity:.9}}
@media (prefers-reduced-motion:reduce){.lb-stage *{animation:none!important}}
`;

// 窗光：從窗戶往右下（與畫面上的光束同方向 ≈ 31°）照進教室的柔光束
function makeShafts(night) {
  const wrap = document.createElement('div');
  wrap.className = 'lb-shafts';
  wrap.dataset.depth = 3;
  const c = night ? [165, 195, 255] : [255, 214, 150];
  const ANG = 31;
  const strips = [                       // [left%, top%, length%, thickness%, opacity]
    [13, 7, 74, 6.5, 0.62], [16, 15, 82, 8.5, 0.72], [19, 23, 78, 7.0, 0.64],
    [22, 31, 84, 10, 0.78], [25, 39, 76, 7.5, 0.62], [28, 47, 70, 6.0, 0.5], [31, 54, 62, 5.0, 0.4],
  ];
  strips.forEach(([l, t, len, th, op], i) => {
    const el = document.createElement('i');
    el.style.cssText = `left:${l}%;top:${t}%;width:${len}%;height:${th}%;transform:rotate(${ANG}deg);--lb-o:${op};--lb-d:${7 + i * 1.3}s;--lb-dl:${-i * 1.7}s;`
      + `background:linear-gradient(90deg,rgba(${c},0) 0%,rgba(${c},.55) 12%,rgba(${c},.8) 30%,rgba(${c},.34) 72%,rgba(${c},0) 100%);`
      + `-webkit-mask-image:linear-gradient(90deg,transparent 0%,#000 26%);mask-image:linear-gradient(90deg,transparent 0%,#000 26%);`;
    wrap.appendChild(el);
  });
  const g = document.createElement('div');   // 窗口的亮暈
  g.className = 'glow';
  g.style.cssText = `left:6%;top:2%;width:30%;height:52%;background:radial-gradient(closest-side,rgba(${c},.8),rgba(${c},0));opacity:.8`;
  wrap.appendChild(g);
  return wrap;
}

export async function createClassroomBackground(container, options = {}) {
  const o = { assets: new URL('./assets/', import.meta.url).href, mode: 'day', focus: [0.5, 0.5], parallax: 1, dust: true, transition: 1.6, onReady: null, ...options };
  const base = new URL(o.assets, document.baseURI).href.replace(/\/?$/, '/');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const autoMode = () => { const h = new Date().getHours(); return h >= 6 && h < 18 ? 'day' : 'night'; };
  let mode = o.mode === 'auto' ? autoMode() : o.mode;

  if (!document.getElementById('lb-css')) { const st = document.createElement('style'); st.id = 'lb-css'; st.textContent = CSS; document.head.appendChild(st); }
  const wrap = document.createElement('div');
  wrap.className = 'lb-wrap';
  wrap.style.setProperty('--lb-t', `${o.transition}s`);
  container.appendChild(wrap);

  const stages = {}, layers = [], canvases = [];
  const loads = [];
  for (const v of ['day', 'night']) {
    const st = document.createElement('div');
    st.className = 'lb-stage';
    st.style.opacity = v === mode ? '1' : '0';
    for (const name of DAY) {
      const img = new Image();
      img.alt = ''; img.decoding = 'async'; img.draggable = false;
      img.src = `${base}${v === 'night' ? 'night/' : ''}${name}.webp`;
      if (CURTAIN[name]) img.classList.add('curtain', CURTAIN[name]);
      if (name === '08_light_beams') img.classList.add('beams');
      img.dataset.depth = DEPTH[name];
      if (v === mode) loads.push(img.decode().catch(() => {}));
      st.appendChild(img); layers.push(img);
    }
    st.appendChild(makeShafts(v === 'night'));
    if (o.dust) {
      const cv = document.createElement('canvas'); cv.width = W; cv.height = H; st.appendChild(cv); canvases.push({ cv, night: v === 'night' });
    }
    wrap.appendChild(st); stages[v] = st;
  }
  await Promise.all(loads);

  function layout() {
    const w = container.clientWidth, h = container.clientHeight;
    const sw = Math.max(w, h * W / H) * 1.04, sh = sw * H / W;
    for (const st of Object.values(stages)) {
      st.style.width = `${sw}px`; st.style.height = `${sh}px`;
      st.style.left = `${(w - sw) * o.focus[0]}px`; st.style.top = `${(h - sh) * o.focus[1]}px`;
    }
  }
  layout();
  const ro = new ResizeObserver(layout); ro.observe(container);

  let tx = 0, ty = 0, x = 0, y = 0, raf = 0, visible = true;
  const onPointer = (e) => { tx = e.clientX / innerWidth * 2 - 1; ty = e.clientY / innerHeight * 2 - 1; };
  if (!reduced && o.parallax > 0) addEventListener('pointermove', onPointer, { passive: true });
  const dust = Array.from({ length: 260 }, () => { const t = Math.random(); return { x: 330 + t * 900 + (Math.random() - 0.5) * 260, y: 120 + t * 540 + (Math.random() - 0.5) * 300, r: 0.7 + Math.random() * 2.4, p: Math.random() * 6.28 }; });
  function frame(t) {
    raf = 0;
    x += (tx - x) * 0.04; y += (ty - y) * 0.04;
    const k = o.parallax;
    for (const l of layers) { const d = +l.dataset.depth * k; l.style.translate = `${-x * d}px ${-y * d * 0.4}px`; }
    for (const { cv, night } of canvases) {
      if (night !== (mode === 'night')) continue;
      const ctx = cv.getContext('2d');
      ctx.clearRect(0, 0, W, H);
      const color = night ? '200,220,255' : '255,232,180';
      for (const p of dust) {
        const s = (t || 0) / 4000 + p.p;
        ctx.fillStyle = `rgba(${color},${0.35 + 0.45 * Math.sin(s * 3)})`;
        ctx.beginPath(); ctx.arc(p.x + Math.sin(s) * 26 + (t || 0) * 0.006 % 40, p.y + Math.cos(s * 0.7) * 20, p.r, 0, 6.28); ctx.fill();
      }
    }
    if (visible && !reduced) raf = requestAnimationFrame(frame);
  }
  frame(0);
  const io = new IntersectionObserver((e) => { visible = e[0].isIntersecting && !document.hidden; if (visible && !raf && !reduced) raf = requestAnimationFrame(frame); });
  io.observe(container);
  const onVis = () => { visible = !document.hidden; if (visible && !raf && !reduced) raf = requestAnimationFrame(frame); };
  document.addEventListener('visibilitychange', onVis);

  const api = {
    webgl: false,
    mode: () => mode,
    setMode: async (m) => {
      if (m === 'auto') m = autoMode();
      mode = m;
      for (const [v, st] of Object.entries(stages)) st.style.opacity = v === m ? '1' : '0';
      if (reduced) frame(0);
    },
    dispose() {
      cancelAnimationFrame(raf); ro.disconnect(); io.disconnect();
      removeEventListener('pointermove', onPointer); document.removeEventListener('visibilitychange', onVis);
      wrap.remove();
    },
  };
  o.onReady?.(api);
  return api;
}
