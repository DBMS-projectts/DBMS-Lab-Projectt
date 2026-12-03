import test from "node:test";
import assert from "node:assert/strict";
import { setupDom } from "./harness.mjs";
import { baseHandler, openRegister, reachOtpScreen, typeCode } from "./register-flow.mjs";

test("register: Verify Account stays disabled until exactly six digits", async () => {
  const seen = {};
  const { document } = setupDom({ handler: baseHandler(seen) });
  await openRegister(document);
  await reachOtpScreen(document);

  const button = document.getElementById("register-verify-button");
  assert.equal(button.disabled, true, "disabled before any digit");
  typeCode(document, "12345");
  assert.equal(button.disabled, true, "disabled at five digits");
  typeCode(document, "123456");
  assert.equal(button.disabled, false, "enabled at six digits");
  typeCode(document, "12345");
  assert.equal(button.disabled, true, "disabled again when a digit is removed");
});
