import test from "node:test";
import assert from "node:assert/strict";
import { setupDom, waitFor } from "./harness.mjs";
import { baseHandler, openRegister, fillDetails, typeCode, step } from "./register-flow.mjs";

/* Register is a 2-step stepper: step 1 collects the full details
   (name, email, phone, password + confirmation) and sends the code;
   step 2 is the OTP screen (countdown, resend, change email) whose
   Verify button posts the details + code in the existing payload shape. */

test("register: details first, then the OTP screen verifies with one payload", async () => {
  const seen = {};
  const { document } = setupDom({ handler: baseHandler(seen) });
  await openRegister(document);

  assert.equal(document.getElementById("register-form").hidden, false);
  assert.equal(document.getElementById("register-request-form").hidden, false, "step 1: details form");
  assert.equal(document.getElementById("register-code-form").hidden, true);
  assert.equal(step(document, 1).textContent, "Your details");
  assert.equal(step(document, 2).textContent, "Verify email");
  assert.equal(step(document, 1).classList.contains("active"), true);

  fillDetails(document).requestSubmit();
  await waitFor(() => document.getElementById("register-code-form").hidden === false, "step 2: OTP screen");
  assert.deepEqual(seen.request, { email: "new@ugrad.iiuc.ac.bd", fullName: "New Student" },
    "request-code carries the email and the optional full name");
  assert.equal(step(document, 1).classList.contains("done"), true);
  assert.equal(step(document, 2).classList.contains("active"), true);
  assert.equal(step(document, 2).getAttribute("aria-current"), "step");
  assert.match(document.getElementById("register-countdown").textContent, /\d{2}:\d{2}/,
    "the 10-minute countdown is visible");

  typeCode(document, "123456");
  document.getElementById("register-code-form").requestSubmit();
  await waitFor(() => document.getElementById("auth-message").textContent.includes("Account created as STUDENT"), "success message");
  assert.deepEqual(seen.verify, {
    fullName: "New Student", email: "new@ugrad.iiuc.ac.bd", phone: "01700000000",
    password: "password123", code: "123456"
  }, "verify payload reuses the existing endpoint shape");
  assert.equal(document.getElementById("login-form").hidden, false, "back on the sign-in form after registering");
  assert.ok(document.querySelector(".toast"), "success is toasted");
});
