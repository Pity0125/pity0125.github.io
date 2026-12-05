// 背景：Blender 烘焙的 3D 教室（黃昏／月夜）。模組在 public/classroom/，由 three.js 顯示。
// 載入前先顯示海報圖（CSS .stage-fallback）；three.js 或 WebGL 不可用時，維持靜態海報。
const root = document.documentElement;
const container = document.getElementById('classroom-bg');
const portrait = window.matchMedia('(max-aspect-ratio: 1/1)').matches;

async function init() {
  if (!container) return;
  const { createClassroomBackground } = await import('../../public/classroom/classroom-bg.js');
  const toMode = (tone) => (tone === 'night' ? 'night' : 'day');
  const bg = await createClassroomBackground(container, {
    assets: new URL('../../public/classroom/assets/', import.meta.url).href,
    mode: toMode(root.dataset.tone),
    focus: portrait ? [0.3, 0.5] : [0.5, 0.5],
    onReady: (api) => { root.dataset.bg = api.webgl ? 'webgl' : 'poster'; },
  });
  // 海報已疊在容器裡，靜態備援不再需要。
  root.classList.add('bg-ready');
  window.addEventListener('portfolio:tone-change', (event) => bg.setMode(toMode(event.detail.tone)));
}

init().catch((error) => {
  console.warn('[stage] 3D 背景未啟用，維持靜態海報。', error);
});
