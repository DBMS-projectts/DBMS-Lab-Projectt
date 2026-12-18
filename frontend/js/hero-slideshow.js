/* Hero library slideshow — library views incl. supplied outside/inside photos, lazy extra slides. */
(function () {
  var hero = document.querySelector('.hero');
  var first = hero && hero.querySelector('.hero-photo');
  if (!hero || !first) return;
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var slidesBox = document.createElement('div');
  slidesBox.className = 'hero-slides';
  slidesBox.setAttribute('aria-hidden', 'true');
  first.classList.add('hero-slide', 'is-active');
  hero.insertBefore(slidesBox, first);
  slidesBox.appendChild(first);

  var defs = [
    { src: 'assets/library-photo.svg', cls: 'hero-slide--shelves' },
    { src: 'assets/library-photo.svg', cls: 'hero-slide--tables' },
    { src: 'assets/library-outside-photo.svg', cls: 'hero-slide--outside' },
    { src: 'assets/library-inside-photo.svg', cls: 'hero-slide--inside' },
    { src: 'assets/hero-bookshelf.svg', cls: 'hero-slide--art' }
  ];
  var slides = [first];
  defs.forEach(function (d) {
    var img = document.createElement('img');
    img.className = 'hero-slide ' + d.cls;
    img.alt = '';
    img.decoding = 'async';
    img.loading = 'lazy';
    img.dataset.src = d.src; /* set after first paint: lazy */
    slidesBox.appendChild(img);
    slides.push(img);
  });

  var dotsBox = document.createElement('div');
  dotsBox.className = 'hero-dots';
  dotsBox.setAttribute('role', 'group');
  dotsBox.setAttribute('aria-label', 'Library photos');
  var dots = slides.map(function (_, i) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'hero-dot' + (i === 0 ? ' is-active' : '');
    b.setAttribute('aria-label', 'Show slide ' + (i + 1));
    if (i === 0) b.setAttribute('aria-current', 'true');
    b.addEventListener('click', function () { go(i); restart(); });
    dotsBox.appendChild(b);
    return b;
  });
  hero.appendChild(dotsBox);

  var index = 0, timer = null, paused = false;
  function go(i) {
    slides[index].classList.remove('is-active');
    dots[index].classList.remove('is-active');
    dots[index].removeAttribute('aria-current');
    index = i;
    var img = slides[index];
    if (img.dataset.src) { img.src = img.dataset.src; delete img.dataset.src; }
    /* restart Ken Burns */
    img.classList.remove('is-active'); void img.offsetWidth;
    img.classList.add('is-active');
    dots[index].classList.add('is-active');
    dots[index].setAttribute('aria-current', 'true');
  }
  function tick() { if (!paused && !document.hidden) go((index + 1) % slides.length); }
  function restart() {
    if (reduced) return;
    clearInterval(timer);
    timer = setInterval(tick, 5000);
  }
  hero.addEventListener('mouseenter', function () { paused = true; });
  hero.addEventListener('mouseleave', function () { paused = false; });
  hero.addEventListener('focusin', function () { paused = true; });
  hero.addEventListener('focusout', function () { paused = false; });

  /* Preload remaining slides only when browser is idle. */
  var preload = function () {
    slides.forEach(function (img) {
      if (img.dataset.src) { img.src = img.dataset.src; delete img.dataset.src; }
    });
  };
  if ('requestIdleCallback' in window) requestIdleCallback(preload, { timeout: 4000 });
  else setTimeout(preload, 1500);

  restart();
})();
