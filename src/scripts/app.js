// App 作品卡：切換畫面（放大檢視沿用 models.js 的對話框）。
(() => {
  const project = document.querySelector('.app-project');
  if (!project) return;
  const buttons = [...project.querySelectorAll('[data-app-target]')];
  const panels = [...project.querySelectorAll('.app-panel')];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let version = 0;
  buttons.forEach((button) => button.addEventListener('click', async () => {
    if (button.getAttribute('aria-pressed') === 'true') return;
    const current = ++version;
    buttons.forEach((item) => item.setAttribute('aria-pressed', String(item === button)));
    const previous = panels.find((panel) => !panel.hidden);
    if (previous && !reduced.matches && previous.animate) {
      const opacity = getComputedStyle(previous).opacity;
      previous.getAnimations().forEach((a) => a.cancel());
      await previous.animate([{ opacity }, { opacity: 0 }], { duration: 180, fill: 'forwards' }).finished.catch(() => {});
    }
    if (current !== version) return;
    panels.forEach((panel) => {
      panel.hidden = panel.id !== button.dataset.appTarget;
      panel.getAnimations().forEach((a) => a.cancel());
      if (!panel.hidden && !reduced.matches && panel.animate) {
        panel.animate([{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'translateY(0)' }], { duration: 700, easing: 'ease-out' });
      }
    });
  }));
})();
