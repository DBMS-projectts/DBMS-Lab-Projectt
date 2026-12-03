import test from "node:test";
import assert from "node:assert/strict";
import { setupDom, waitFor } from "./harness.mjs";
import { baseHandler, openRegister, fillDetails, step } from "./register-flow.mjs";

test("register: Change Email returns to step 1 with the details preserved", async () => {
  const seen = {};
  const { document } = setupDom({ handler: baseHandler(seen) });
  await openRegister(document);
  const form = fillDetails(document, { fullName: "Keep Me", email: "keep@ugrad.iiuc.ac.bd" });
  form.requestSubmit();
  await waitFor(() => document.getElementById("register-code-form").hidden === false, "step 2: OTP screen");

  document.getElementById("register-change-email").click();

  assert.equal(document.getElementById("register-request-form").hidden, false, "back on step 1");
  assert.equal(document.getElementById("register-code-form").hidden, true);
  assert.equal(form.elements.fullName.value, "Keep Me");
  assert.equal(form.elements.email.value, "keep@ugrad.iiuc.ac.bd");
  assert.equal(form.elements.password.value, "password123");
  assert.equal(step(document, 1).classList.contains("active"), true);
});
