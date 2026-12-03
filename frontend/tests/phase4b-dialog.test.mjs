import test from "node:test";
import assert from "node:assert/strict";
import { setupDom, waitFor, makeBooks, dialogOpen } from "./harness.mjs";

const guestHandler = (path) => {
  if (path.startsWith("/public/books")) return { body: makeBooks(3) };
  return { status: 401, body: {} };
};

test("dialog: tabs switch panels, admin hides account links, last tab is remembered", async () => {
  const { document, window } = setupDom({ handler: guestHandler });
  await import("../js/main.js");
  await waitFor(() => document.getElementById("result-count").textContent === "3 books", "guest catalogue");

  document.getElementById("sign-in-button").click();
  assert.equal(dialogOpen(document), true, "dialog opens from the top-bar button");
  const studentTab = document.querySelector('.auth-tab[data-panel="student"]');
  const adminTab = document.querySelector('.auth-tab[data-panel="admin"]');
  const teacherTab = document.querySelector('.auth-tab[data-panel="teacher"]');
  assert.equal(studentTab.classList.contains("active"), true, "student is the default tab");
  assert.equal(document.getElementById("auth-links").hidden, false, "account links visible for students");

  adminTab.click();
  assert.equal(adminTab.getAttribute("aria-selected"), "true");
  assert.equal(document.getElementById("auth-links").hidden, true, "no Create account / Forgot on the Administrator tab");

  teacherTab.click();
  assert.equal(document.getElementById("auth-links").hidden, false, "account links return for teachers");
  assert.equal(window.localStorage.getItem("limsPanel"), "teacher", "last tab persisted in localStorage");

  document.getElementById("auth-close").click();
  assert.equal(dialogOpen(document), false, "dialog closes");
  document.getElementById("sign-in-button").click();
  assert.equal(teacherTab.classList.contains("active"), true, "reopening restores the last tab");
});
