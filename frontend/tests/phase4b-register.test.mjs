import test from "node:test";
import assert from "node:assert/strict";
import { setupDom, waitFor, openSignIn } from "./harness.mjs";

test("register: 3-step stepper email -> code -> set password posts one verify payload", async () => {
  const seen = {};
  const handler = (path, init) => {
    if (path.startsWith("/public/books")) return { body: [] };
    if (path === "/auth/register/request-code") { seen.request = JSON.parse(init.body); return { body: { message: "Code sent." } }; }
    if (path === "/auth/register/verify") { seen.verify = JSON.parse(init.body); return { body: { role: "STUDENT" } }; }
    return { status: 401, body: {} };
  };
  const { document } = setupDom({ handler });
  await import("../js/main.js");
  await waitFor(() => document.getElementById("result-count").textContent === "0 books", "guest catalogue loaded");
  openSignIn(document, "student");
  document.getElementById("show-register").click();

  const step = n => document.querySelector('#register-stepper li[data-step="' + n + '"]');
  assert.equal(document.getElementById("register-form").hidden, false);
  assert.equal(document.getElementById("register-request-form").hidden, false, "step 1: email form");
  assert.equal(document.getElementById("register-code-form").hidden, true);
  assert.equal(step(1).classList.contains("active"), true);

  const requestForm = document.getElementById("register-request-form");
  requestForm.elements.email.value = "new@ugrad.iiuc.ac.bd";
  requestForm.requestSubmit();
  await waitFor(() => document.getElementById("register-code-form").hidden === false, "step 2: code form");
  assert.deepEqual(seen.request, { email: "new@ugrad.iiuc.ac.bd" });
  assert.equal(step(1).classList.contains("done"), true);
  assert.equal(step(2).classList.contains("active"), true);
  assert.equal(step(2).getAttribute("aria-current"), "step");

  const codeForm = document.getElementById("register-code-form");
  codeForm.elements.code.value = "123456";
  codeForm.requestSubmit();
  await waitFor(() => document.getElementById("register-verify-form").hidden === false, "step 3: password form");
  assert.equal(step(3).classList.contains("active"), true);

  const verifyForm = document.getElementById("register-verify-form");
  verifyForm.elements.fullName.value = "New Student";
  verifyForm.elements.password.value = "password123";
  verifyForm.requestSubmit();
  await waitFor(() => document.getElementById("auth-message").textContent.includes("Account created as STUDENT"), "success message");
  assert.deepEqual(seen.verify, {
    email: "new@ugrad.iiuc.ac.bd", code: "123456", fullName: "New Student", password: "password123"
  }, "verify payload reuses the existing endpoint shape");
  assert.equal(document.getElementById("login-form").hidden, false, "back on the sign-in form after registering");
  assert.ok(document.querySelector(".toast"), "success is toasted");
});
