// 首頁拍立得：點擊後套用對應分類（categories.js 會負責篩選並捲動到作品區）
(() => {
  document.querySelectorAll('.polaroid[data-polaroid]').forEach((card) => {
    card.addEventListener('click', () => {
      const tag = document.querySelector(`.category-tag[data-filter="${card.dataset.polaroid}"]`);
      if (tag) tag.click();
      else document.querySelector('#work')?.scrollIntoView({ behavior: 'smooth' });
    });
  });
})();
