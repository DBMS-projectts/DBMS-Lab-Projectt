import test from "node:test";
import assert from "node:assert/strict";
import { setupDom, waitFor } from "./harness.mjs";
import { baseHandler, openRegister, reachOtpScreen } from "./register-flow.mjs";

test("register: resend surfaces the server rate-limit message", async () => {
  const seen = {};
  let calls = 0;
  const handler = baseHandler(seen, {
    requestCode: () => (++calls === 1
      ? { body: { message: "Code sent." } }
      : { status: 429, body: { detail: "Too many codes requested. Please wait before requesting another." } })
  });
  const { document } = setupDom({ handler });
  await openRegister(document);
  await reachOtpScreen(document);

  document.getElementById("register-resend").click();
  await waitFor(() => document.getElementById("register-message").textContent.includes("Too many codes requested"),
    "429 detail shown");
  assert.equal(calls, 2, "resend re-posted request-code with the same details");
  assert.deepEqual(seen.request, { email: "new@ugrad.iiuc.ac.bd", fullName: "New Student" });
  assert.match(document.getElementById("register-countdown").textContent, /\d{2}:\d{2}/,
    "the countdown is still shown after a refused resend");
});
