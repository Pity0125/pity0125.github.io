// 在樣式載入前決定光線（日光／夜色），減少重新整理時閃過錯誤底色。
// 預設跟隨系統：深色 → 夜色，淺色 → 日光；手動選擇後保存。
(() => {
  const root = document.documentElement;
  const storageKey = 'yuu-tone-v3';
  const tones = ['day', 'night'];
  const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let preference = null;
  let group = null;
  let transitioning = false;
  const announce = (name, detail) => window.dispatchEvent(new CustomEvent(name, { detail }));

  root.classList.add('js');
  try {
    const saved = window.localStorage.getItem(storageKey);
    if (tones.includes(saved)) preference = saved;
  } catch { /* 私密瀏覽或儲存受限時，仍可在本頁切換。 */ }

  const resolve = () => preference || (systemDark.matches ? 'night' : 'day');

  // instant：true 表示畫面不會再有過渡（View Transition 內或減少動態效果），背景需立即換色。
  function apply(instant) {
    const tone = resolve();
    const changed = root.dataset.tone !== tone;
    root.dataset.tone = tone;
    root.dataset.theme = tone === 'night' ? 'dark' : 'light';
    group?.querySelectorAll('[data-tone]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.tone === tone));
    });
    if (changed) announce('portfolio:tone-change', { tone, instant });
  }

  async function choose(tone, button) {
    if (transitioning || tone === resolve()) return;
    preference = tone;
    try { window.localStorage.setItem(storageKey, tone); } catch { /* 保留本頁選擇。 */ }

    // 舊瀏覽器用柔和漸變；減少動態效果時直接更新。
    if (!document.startViewTransition || reducedMotion.matches) {
      if (!reducedMotion.matches) root.classList.add('theme-fade');
      apply(reducedMotion.matches);
      if (!reducedMotion.matches) await new Promise((resolve) => setTimeout(resolve, 900));
      root.classList.remove('theme-fade');
      announce('portfolio:tone-ready', { tone });
      return;
    }

    transitioning = true;
    const bounds = button.getBoundingClientRect();
    const x = bounds.left + bounds.width / 2;
    const y = bounds.top + bounds.height / 2;
    // 暈開半徑覆蓋最遠的角落，避免動畫結束時邊緣跳色。
    const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y)) / 0.7;
    root.style.setProperty('--bloom-x', `${x}px`);
    root.style.setProperty('--bloom-y', `${y}px`);
    root.style.setProperty('--bloom-radius', `${radius}px`);
    root.style.setProperty('--bloom-diameter', `${radius * 2}px`);
    root.classList.add('theme-bloom');
    try {
      await document.startViewTransition(() => apply(true)).finished;
    } catch {
      apply(true); // 分頁切換等情況可能取消畫面快照，色調仍需更新。
    } finally {
      root.classList.remove('theme-bloom');
      transitioning = false;
      announce('portfolio:tone-ready', { tone });
    }
  }

  apply(true);
  systemDark.addEventListener('change', () => { if (!preference) apply(false); });
  window.addEventListener('storage', (event) => {
    if (event.key !== 'yuu-tone-v3' && event.key !== null) return;
    preference = tones.includes(event.newValue) ? event.newValue : null;
    apply(false);
  });

  document.addEventListener('DOMContentLoaded', () => {
    group = document.querySelector('.tone-switch');
    if (!group) return;
    apply(false);
    group.hidden = false;
    group.querySelectorAll('[data-tone]').forEach((button) => {
      button.addEventListener('click', () => choose(button.dataset.tone, button));
    });
  });
})();
