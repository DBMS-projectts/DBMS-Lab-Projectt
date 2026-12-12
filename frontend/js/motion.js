// Motion helpers: scroll reveal + stat count-up. Progressive enhancement
// only — if this file fails, the UI works exactly as before.
(function () {
  'use strict';
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // --- scroll reveal -----------------------------------------------------
  var revealEls = document.querySelectorAll(
    '.catalogue, .admin-panel, .patron-panel, .dashboard, .section-head, .inside-library');
  if (!reduced && 'IntersectionObserver' in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add('revealed'); io.unobserve(e.target); }
      });
    }, { threshold: 0.06 });
    revealEls.forEach(function (el) { el.classList.add('reveal'); io.observe(el); });
  } else {
    revealEls.forEach(function (el) { el.classList.add('revealed'); });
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


  // --- button star sparkles ---------------------------------------------
  // Inject real twinkling stars into primary buttons (incl. ones added
  // later by app rendering). Decorative only.
  // Stars on ALL buttons, not just primary: nav, e-Resources, Advanced
  // search, chips, tabs, table actions, dialog buttons, AI launcher.
  // Primary/active get 5 stars; light secondary surfaces get 3 subtler
  // ones (CSS shrinks/softens them) so labels stay readable.
  var STAR_SELECTOR = '.btn, .chip, .user-chip, .app-nav a, .auth-tab,' +
    ' .loan-tab, .theme-picker, .ai-fab,' +
    ' button:not(.btn-link):not(.th-sort):not(.back-to-top)';
  function isPrimary(btn) {
    return btn.classList.contains('active') ||
      (btn.classList.contains('btn') &&
        !btn.classList.contains('btn-secondary') &&
        !btn.classList.contains('btn-ghost'));
  }
  function addStars(root) {
    var els = [];
    if (root.nodeType === 1 && root.matches && root.matches(STAR_SELECTOR)) {
      els.push(root);
    }
    root.querySelectorAll(STAR_SELECTOR).forEach(function (el) { els.push(el); });
    els.forEach(function (btn) {
      if (btn.querySelector(':scope > .btn-stars')) return;
      var wrap = document.createElement('span');
      wrap.className = 'btn-stars';
      wrap.setAttribute('aria-hidden', 'true');
      var count = isPrimary(btn) ? 5 : 3;
      for (var i = 0; i < count; i++) wrap.appendChild(document.createElement('i'));
      btn.appendChild(wrap);
    });
  }
  addStars(document);
  if ('MutationObserver' in window) {
    var starMo = new MutationObserver(function (muts) {
      muts.forEach(function (m) {
        m.addedNodes.forEach(function (n) {
          if (n.nodeType === 1) addStars(n.parentNode || document);
        });
      });
    });
    starMo.observe(document.body, { childList: true, subtree: true });
  }

  // --- click glow burst on every button ----------------------------------
  if (!reduced) {
    document.addEventListener('pointerdown', function (e) {
      var btn = e.target.closest ? e.target.closest(STAR_SELECTOR + ', .theme-picker') : null;
      if (!btn || btn.disabled) return;
      var r = btn.getBoundingClientRect();
      var glow = document.createElement('span');
      glow.className = 'btn-click-glow';
      glow.setAttribute('aria-hidden', 'true');
      glow.style.left = (e.clientX - r.left) + 'px';
      glow.style.top = (e.clientY - r.top) + 'px';
      btn.appendChild(glow);
      btn.classList.add('btn-clicked');
      setTimeout(function () {
        glow.remove();
        btn.classList.remove('btn-clicked');
      }, 580);
    }, { passive: true });
  }

  // --- scrolling motion ---------------------------------------------------
  var progress = document.createElement('div');
  progress.className = 'scroll-progress';
  progress.setAttribute('aria-hidden', 'true');
  document.body.appendChild(progress);

  var toTop = document.createElement('button');
  toTop.type = 'button';
  toTop.className = 'back-to-top';
  toTop.setAttribute('aria-label', 'Back to top');
  toTop.textContent = '\u2191';
  toTop.addEventListener('click', function () {
    window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
  });
  document.body.appendChild(toTop);

  var topbar = document.querySelector('.topbar');
  var insideLib = document.querySelector('.inside-library');
  var ticking = false;
  function onScroll() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(function () {
      ticking = false;
      var y = window.scrollY || 0;
      var max = document.documentElement.scrollHeight - window.innerHeight;
      progress.style.width = (max > 0 ? Math.min(y / max, 1) * 100 : 0) + '%';
      if (topbar) topbar.classList.toggle('scrolled', y > 24);
      toTop.classList.toggle('show', y > 600);
      if (!reduced && heroArt) {
        var shift = Math.max(-46, Math.min(46, y * 0.12));
        heroArt.style.setProperty('--scroll-parallax', shift.toFixed(1) + 'px');
      }
      if (!reduced && insideLib) {
        var r = insideLib.getBoundingClientRect();
        var p = (r.top + r.height / 2 - window.innerHeight / 2) / window.innerHeight;
        var py = Math.max(-26, Math.min(26, -p * 30));
        insideLib.style.setProperty('--inside-parallax', py.toFixed(1) + 'px');
      }
    });
  }
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });
  onScroll();

  // Reveal cards/sections with direction + stagger as they scroll in,
  // including catalogue cards rendered after load.
  if (!reduced && 'IntersectionObserver' in window) {
    var revealCount = 0;
    var io2 = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) { e.target.classList.add('revealed'); io2.unobserve(e.target); }
      });
    }, { threshold: 0.08, rootMargin: '0px 0px -6% 0px' });
    var REVEAL_SELECTOR = '.book, .stat, .info-card, .pstat, .desk-card, ' +
      '.category-chips, .advanced-panel, .section-head';
    function watchReveal(root) {
      root.querySelectorAll(REVEAL_SELECTOR).forEach(function (el) {
        if (el.dataset.scrollReveal) return;
        el.dataset.scrollReveal = '1';
        var variant = el.classList.contains('book') || el.classList.contains('stat')
          ? 'reveal-up'
          : (revealCount++ % 2 ? 'reveal-right' : 'reveal-left');
        el.classList.add(variant);
        el.style.transitionDelay = ((revealCount % 6) * 55) + 'ms';
        io2.observe(el);
      });
    }
    watchReveal(document);
    if ('MutationObserver' in window) {
      var revealMo = new MutationObserver(function () { watchReveal(document); });
      revealMo.observe(document.body, { childList: true, subtree: true });
    }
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
    root.querySelectorAll('.stat strong, .pstat strong, .inside-stat strong').forEach(countUp);
  }
  var mo = new MutationObserver(function () { watch(document); });
  mo.observe(document.body, { childList: true, subtree: true, characterData: true });
  watch(document);
})();
