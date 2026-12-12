// Motion helpers: scroll reveal + stat count-up. Progressive enhancement
// only — if this file fails, the UI works exactly as before.
(function () {
  'use strict';
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // --- scroll reveal -----------------------------------------------------
  var revealEls = document.querySelectorAll(
    '.catalogue, .admin-panel, .patron-panel, .dashboard, .section-head');
  if (!reduced && 'IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add('revealed'); io.unobserve(e.target); }
      });
    }, { threshold: 0.06 });
    revealEls.forEach(function (el) { el.classList.add('reveal'); io.observe(el); });
  }


  // --- hero bookshelf parallax tilt --------------------------------------
  var hero = document.querySelector('.hero');
  var heroArt = document.querySelector('.hero-art');
  if (!reduced && hero && heroArt &&
      window.matchMedia('(pointer: fine)').matches) {
    hero.addEventListener('pointermove', function (e) {
      var r = hero.getBoundingClientRect();
      var x = (e.clientX - r.left) / r.width - .5;
      var y = (e.clientY - r.top) / r.height - .5;
      heroArt.style.setProperty('--hero-tilt-x', (x * 7).toFixed(2) + 'deg');
      heroArt.style.setProperty('--hero-tilt-y', (-y * 5).toFixed(2) + 'deg');
    });
    hero.addEventListener('pointerleave', function () {
      heroArt.style.setProperty('--hero-tilt-x', '0deg');
      heroArt.style.setProperty('--hero-tilt-y', '0deg');
    });
  }

  // --- stat count-up ------------------------------------------------------
  // Animate plain-integer stat values when they first appear/change.
  if (reduced || !('MutationObserver' in window)) return;
  var animating = new WeakSet();
  function countUp(el) {
    var raw = (el.textContent || '').trim();
    var match = raw.match(/^([\d,]+)(\s.*)?$/);
    if (!match || animating.has(el)) return;
    var target = parseInt(match[1].replace(/,/g, ''), 10);
    if (!isFinite(target) || target <= 0) return;
    if (el.dataset.countedTo === String(target)) return;
    el.dataset.countedTo = String(target);
    var suffix = match[2] || '';
    animating.add(el);
    var start = performance.now(), dur = 800;
    function frame(now) {
      var t = Math.min((now - start) / dur, 1);
      var eased = 1 - Math.pow(1 - t, 3);
      el.textContent = Math.round(target * eased).toLocaleString('en-US') + suffix;
      if (t < 1) requestAnimationFrame(frame);
      else { el.textContent = target.toLocaleString('en-US') + suffix; animating.delete(el); }
    }
    requestAnimationFrame(frame);
  }
  function watch(root) {
    root.querySelectorAll('.stat strong, .pstat strong').forEach(countUp);
  }
  var mo = new MutationObserver(function () { watch(document); });
  mo.observe(document.body, { childList: true, subtree: true, characterData: true });
  watch(document);
})();
