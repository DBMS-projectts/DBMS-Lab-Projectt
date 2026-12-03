import test from "node:test";
import assert from "node:assert/strict";
import { setupDom } from "./harness.mjs";
import { baseHandler, openRegister, fillDetails } from "./register-flow.mjs";

test("register: a confirm-password mismatch blocks the code request", async () => {
  const seen = {};
  const { document } = setupDom({ handler: baseHandler(seen) });
  await openRegister(document);

  fillDetails(document, { confirmPassword: "password999" }).requestSubmit();

  assert.equal(seen.request, undefined, "request-code is never called");
  assert.equal(document.getElementById("register-request-form").hidden, false, "still on step 1");
  assert.match(document.getElementById("register-message").textContent, /do not match/);
});
