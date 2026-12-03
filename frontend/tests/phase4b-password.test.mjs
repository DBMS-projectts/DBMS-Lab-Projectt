import test from "node:test";
import assert from "node:assert/strict";
import { setupDom, waitFor, makeBooks, openSignIn } from "./harness.mjs";

const guestHandler = (path) => {
  if (path.startsWith("/public/books")) return { body: makeBooks(3) };
  return { status: 401, body: {} };
};

test("dialog: password show/hide toggle and Caps Lock warning", async () => {
  const { document, window } = setupDom({ handler: guestHandler });
  await import("../js/main.js");
  await waitFor(() => document.getElementById("result-count").textContent === "3 books", "guest catalogue");
  openSignIn(document, "student");

  const input = document.getElementById("login-password");
  const toggle = document.getElementById("toggle-password");
  assert.equal(input.type, "password");
  toggle.click();
  assert.equal(input.type, "text", "toggle reveals the password");
  assert.equal(toggle.getAttribute("aria-pressed"), "true");
  toggle.click();
  assert.equal(input.type, "password");

  const capsEvent = new window.KeyboardEvent("keydown", { key: "a" });
  capsEvent.getModifierState = () => true;
  input.dispatchEvent(capsEvent);
  assert.equal(document.getElementById("caps-warning").hidden, false, "Caps Lock warning appears");
  const plainEvent = new window.KeyboardEvent("keyup", { key: "a" });
  plainEvent.getModifierState = () => false;
  input.dispatchEvent(plainEvent);
  assert.equal(document.getElementById("caps-warning").hidden, true, "warning clears when Caps Lock is off");
});
