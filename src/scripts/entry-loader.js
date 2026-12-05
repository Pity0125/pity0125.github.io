(() => {
  const loader = document.querySelector('.entry-loader');
  if (typeof loader.showModal !== 'function') return;
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const poster = new Image();
  let leaving = false;

  function dismiss() {
    if (leaving) return;
    leaving = true;
    clearTimeout(deadline);
    if (reducedMotion) loader.close();
    else {
      loader.classList.add('is-leaving');
      setTimeout(() => loader.close(), 380);
    }
  }

  loader.showModal();
  const deadline = setTimeout(dismiss, 2800);
  window.addEventListener('pagehide', () => loader.close(), { once: true });
  poster.fetchPriority = 'high';
  const tone = document.documentElement.dataset.tone === 'night' ? 'night' : 'day';
  poster.src = './public/layers/assets/poster_' + tone + '.webp';
  Promise.all([
    poster.decode(),
    new Promise(resolve => setTimeout(resolve, reducedMotion ? 0 : 450)),
  ]).then(dismiss, dismiss);
})();
