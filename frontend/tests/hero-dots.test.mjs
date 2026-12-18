/* Hero slideshow dots (Rakib screenshot 2026-12-18): clicking a dot
   did not change the slide. The stats bar (z-index 4, -30px overlap)
   sat over the hero bottom strip where the dots live (z-index 3),
   and the 10px dot was a tiny target. Dots must be real buttons
   above every overlay, with a bigger hit area, aria-current on the
   active dot, and a click that jumps straight to that slide. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const js = readFileSync(new URL("../js/hero-slideshow.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../css/hero-slideshow.css", import.meta.url), "utf8");
const index = readFileSync(new URL("../index.html", import.meta.url), "utf8");

function el(tag) {
  const classes = new Set();
  return {
    tag, children: [], dataset: {}, attrs: {}, listeners: {},
    classList: {
      add: (...c) => c.forEach(x => classes.add(x)),
      remove: (...c) => c.forEach(x => classes.delete(x)),
      contains: c => classes.has(c)
    },
    set className(v) { classes.clear(); v.split(/\s+/).filter(Boolean).forEach(c => classes.add(c)); },
    get className() { return [...classes].join(" "); },
    setAttribute(k, v) { this.attrs[k] = v; },
    removeAttribute(k) { delete this.attrs[k]; },
    addEventListener(k, fn) { this.listeners[k] = fn; },
    appendChild(c) { this.children.push(c); return c; },
    insertBefore(c) { this.children.unshift(c); return c; },
    querySelector() { return this.firstPhoto || null; },
    offsetWidth: 100
  };
}

function runSlideshow() {
  const hero = el("section");
  const photo = el("img");
  hero.firstPhoto = photo;
  const timers = [];
  const sandbox = {
    document: {
      querySelector: sel => (sel === ".hero" ? hero : null),
      createElement: tag => el(tag),
      hidden: false
    },
    window: { matchMedia: () => ({ matches: false }) },
    setInterval: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearInterval: () => {},
    setTimeout: () => 0
  };
  sandbox.requestIdleCallback = () => {};
  sandbox.window.requestIdleCallback = sandbox.requestIdleCallback;
  vm.createContext(sandbox);
  vm.runInContext(js, sandbox);
  const dotsBox = hero.children.find(c => c.className === "hero-dots");
  const slidesBox = hero.children.find(c => c.className === "hero-slides");
  return { hero, dots: dotsBox.children, slides: slidesBox.children, timers };
}

test("hero dots: real buttons, click jumps to that slide, aria-current moves", () => {
  const { dots, slides, timers } = runSlideshow();
  assert.equal(dots.length, 6);
  assert.ok(dots.every(d => d.tag === "button" && d.type === "button"));
  assert.equal(dots[3].attrs["aria-label"], "Show slide 4");
  assert.equal(dots[0].attrs["aria-current"], "true");

  const timersBefore = timers.length;
  dots[3].listeners.click();
  assert.ok(slides[3].classList.contains("is-active"), "slide 4 active after dot click");
  assert.ok(!slides[0].classList.contains("is-active"));
  assert.ok(dots[3].classList.contains("is-active"));
  assert.equal(dots[3].attrs["aria-current"], "true");
  assert.equal(dots[0].attrs["aria-current"], undefined);
  assert.ok(timers.length > timersBefore, "autoplay timer reset after manual click");

  dots[5].listeners.click();
  assert.ok(slides[5].classList.contains("is-active"));
  assert.equal(dots[5].attrs["aria-current"], "true");
});

test("hero dots: above stats/overlays, pointer events, bigger hit area", () => {
  assert.match(css, /\.hero>\.hero-dots\{[^}]*z-index:6[^}]*pointer-events:auto/);
  assert.match(css, /\.hero \.hero-dot\{[^}]*overflow:visible[^}]*pointer-events:auto/);
  assert.match(css, /\.hero \.hero-dot::after\{[^}]*inset:-11px -7px/);
});

test("hero dots: cache-bust so laptops get the fix", () => {
  assert.match(index, /hero-slideshow\.css\?v=20261218-dots/);
  assert.match(index, /hero-slideshow\.js\?v=20261218-dots/);
});
