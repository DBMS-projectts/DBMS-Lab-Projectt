import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setupDom, waitFor, makeBooks } from "./harness.mjs";
import { confirmAction } from "../js/ui.js";

const guestHandler = (path) => {
  if (path.startsWith("/public/books")) return { body: makeBooks(3) };
  if (path.startsWith("/public/categories")) return { body: [] };
  return { status: 401, body: {} };
};

test("qa: auth tabs arrow keys, confirm focuses Cancel, title is a Details button, login busy", async () => {
  const { document, window } = setupDom({ handler: guestHandler });
  await import("../js/main.js");
  await waitFor(() => document.getElementById("result-count").textContent === "3 books", "guest catalogue");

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
