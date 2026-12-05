// 共用頁面行為：年份、區塊進場。
document.querySelectorAll('[data-year]').forEach((element) => {
  element.textContent = String(new Date().getFullYear());
});

// 區塊進入畫面時淡入。減少動態效果時由 CSS 直接顯示；不支援 IntersectionObserver 時一律顯示。
const revealItems = [...document.querySelectorAll('.reveal')];
const showAll = () => revealItems.forEach((item) => item.classList.add('is-in'));
if (!('IntersectionObserver' in window) || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
  showAll();
} else {
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add('is-in');
      observer.unobserve(entry.target);
    });
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
  revealItems.forEach((item) => observer.observe(item));
  // 從網址錨點直接跳到下方時，所有已經超過視窗的區塊也要顯示。
  window.addEventListener('hashchange', () => {
    revealItems.forEach((item) => {
      if (item.getBoundingClientRect().top < window.innerHeight) item.classList.add('is-in');
    });
  });
}
