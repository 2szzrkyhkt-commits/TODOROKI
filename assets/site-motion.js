/* Play decorative videos only while they are visible. */
(() => {
  const videos = document.querySelectorAll('.hero-video, .end-video video');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const visible = new Set();
  function update(video) {
    if (reduce.matches || document.hidden || !visible.has(video)) {
      video.pause();
    } else {
      video.play().catch(() => {});
    }
  }
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (entry.isIntersecting) visible.add(entry.target);
      else visible.delete(entry.target);
      update(entry.target);
    }
  });
  videos.forEach(video => observer.observe(video));
  reduce.addEventListener('change', () => videos.forEach(update));
  document.addEventListener('visibilitychange', () => videos.forEach(update));
})();
