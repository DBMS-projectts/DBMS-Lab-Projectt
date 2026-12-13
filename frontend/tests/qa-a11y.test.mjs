import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setupDom, waitFor, makeBooks } from "./harness.mjs";
import { confirmAction } from "../js/ui.js";

const guestHandler = (path) => {
  if (path.startsWith("/public/books/search")) {
    return { body: { content: makeBooks(3), totalElements: 3 } };
  }
  if (path.startsWith("/public/books")) return { body: makeBooks(3) };
  if (path.startsWith("/public/categories")) return { body: [] };
  if (path.startsWith("/public/catalogue-stats")) return { body: { total_books: 3, available_copies: 2 } };
  return { status: 401, body: {} };
};

test("qa: auth tabs arrow keys, confirm focuses Cancel, title is a Details button, login busy", async () => {
  const { document, window } = setupDom({ handler: guestHandler });
  await import("../js/main.js");
  await waitFor(() => document.getElementById("result-count").textContent.includes("3 books"), "guest catalogue");

  /* Book title is a keyboard-focusable button that opens Details. */
  const titleButton = document.querySelector(".book .book-title-button");
  assert.ok(titleButton, "book title renders as a button");
  assert.equal(titleButton.tagName, "BUTTON");
  assert.match(titleButton.getAttribute("aria-label"), /^Details for /);
  titleButton.focus();
  assert.equal(document.activeElement, titleButton);
  titleButton.click();
  await waitFor(() => document.getElementById("book-dialog").hasAttribute("open"), "book dialog opens");
  document.getElementById("book-dialog-close").click();

  /* Auth tablist: ArrowRight/Left wrap, Home/End jump, selection follows focus. */
  document.getElementById("sign-in-button").click();
  const student = document.querySelector('.auth-tab[data-panel="student"]');
  const teacher = document.querySelector('.auth-tab[data-panel="teacher"]');
  const admin = document.querySelector('.auth-tab[data-panel="admin"]');
  student.focus();
  student.dispatchEvent(new window.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
  assert.equal(teacher.getAttribute("aria-selected"), "true");
  assert.equal(document.activeElement, teacher);
  teacher.dispatchEvent(new window.KeyboardEvent("keydown", { key: "End", bubbles: true }));
  assert.equal(admin.getAttribute("aria-selected"), "true");
  admin.dispatchEvent(new window.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
  assert.equal(student.getAttribute("aria-selected"), "true", "arrow wraps to first tab");
  student.dispatchEvent(new window.KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
  assert.equal(admin.getAttribute("aria-selected"), "true", "arrow wraps backwards");
  admin.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Home", bubbles: true }));
  assert.equal(student.getAttribute("aria-selected"), "true");

  /* Confirm dialog focuses the safe Cancel button, not Yes. */
  const pending = confirmAction("Delete this book?");
  assert.equal(document.activeElement.id, "confirm-no");
  document.getElementById("confirm-no").click();
  assert.equal(await pending, false);

  /* Login submit disables while in flight (no duplicate submits). */
  const form = document.getElementById("login-form");
  form.elements.email.value = "sam@ugrad.iiuc.ac.bd";
  form.elements.password.value = "secret-password";
  const submit = form.querySelector('button[type="submit"]');
  form.requestSubmit();
  assert.equal(submit.disabled, true, "submit disabled while signing in");
  await waitFor(() => submit.disabled === false, "submit re-enabled after failure");
});

test("qa: toast sits above Ask AI and dark themes use contrast-safe hover tokens", () => {
  const components = readFileSync(new URL("../css/components.css", import.meta.url), "utf8");
  const themes = readFileSync(new URL("../css/themes.css", import.meta.url), "utf8");
  const aiChat = readFileSync(new URL("../css/ai-chat.css", import.meta.url), "utf8");
  assert.match(components, /\.toast-region \{[^}]*bottom: 88px; z-index: 1250;/);
  for (const token of ["--accent-hover: #065f46", "--accent-hover: #1d4ed8",
      "--accent-hover: #6d28d9", "--accent-hover: #155e75", "--danger-ink: #450a0a"]) {
    assert.ok(themes.includes(token), "themes.css carries " + token);
  }
  assert.match(aiChat, /\.btn:hover:not\(:disabled\) \{ background: var\(--accent-hover\);/);
  assert.ok(!aiChat.includes("background: var(--accent-strong)"),
    "bright accent-strong is never a hover background behind white text");
});

test("qa: hero 'great read.' solid per-theme colour, AA over worst-case slide, no blur", () => {
  const polish = readFileSync(new URL("../css/polish.css", import.meta.url), "utf8");
  const slideshow = readFileSync(new URL("../css/hero-slideshow.css", import.meta.url), "utf8");
  const lum = ([r, g, b]) => {
    const f = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const contrast = (a, b) => {
    const [la, lb] = [lum(a), lum(b)];
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  };
  const hex = s => [1, 3, 5].map(i => parseInt(s.slice(i, i + 2), 16));
  /* All 6 themes: parse --hero-rgb scrim + --hero-great colour, then
     composite the scrim at its .86 minimum over a pure-white slide
     (light building worst case) and require WCAG AA for large text
     with margin (>= 4.5:1). */
  const blocks = [...polish.matchAll(/(?::root|html\[data-theme="(\w+)"\]) \{ --hero-rgb: ([\d ]+);[^}]*--hero-great: (#[0-9a-f]{6});/g)];
  assert.equal(blocks.length, 6, "every theme defines hero scrim + great colour");
  for (const [, theme, rgb, great] of blocks) {
    const scrim = rgb.trim().split(/\s+/).map(Number);
    const bg = scrim.map(c => 0.86 * c + 0.14 * 255);
    assert.ok(contrast(hex(great), bg) >= 4.5,
      (theme || "emerald") + " great-read contrast " + contrast(hex(great), bg).toFixed(2));
    assert.ok(contrast([255, 255, 255], bg) >= 4.5, (theme || "emerald") + " white line contrast");
  }
  const finalBlock = slideshow.slice(slideshow.indexOf('solid bright colour'));
  assert.match(finalBlock, /font-style:normal/);
  assert.match(finalBlock, /var\(--hero-great/);
  assert.match(finalBlock, /filter:none/);
  assert.match(finalBlock, /text-shadow:none/);
  assert.ok(!finalBlock.includes("filter:drop-shadow"), "no blur/glow on great read");
  assert.match(finalBlock, /animation:hero-light-sweep 9s/, "slow light sweep only");
});
