/* Shared setup for the register-flow scenarios. Each *.test.mjs runs in
   its own Node process, so every scenario file imports main.js afresh
   against its own DOM; these helpers keep that setup in one place. */
import { waitFor, openSignIn } from "./harness.mjs";

export function baseHandler(seen, overrides = {}) {
  return (path, init) => {
    if (path.startsWith("/public/books")) return { body: [] };
    if (path === "/auth/register/request-code") {
      seen.request = JSON.parse(init.body);
      return overrides.requestCode ? overrides.requestCode() : { body: { message: "Code sent." } };
    }
    if (path === "/auth/register/verify") { seen.verify = JSON.parse(init.body); return { body: { role: "STUDENT" } }; }
    return { status: 401, body: {} };
  };
}

export async function openRegister(document) {
  await import("../js/main.js");
  await waitFor(() => document.getElementById("result-count").textContent === "0 books", "guest catalogue loaded");
  openSignIn(document, "student");
  document.getElementById("show-register").click();
}

export function fillDetails(document, values = {}) {
  const form = document.getElementById("register-request-form");
  form.elements.fullName.value = values.fullName ?? "New Student";
  form.elements.email.value = values.email ?? "new@ugrad.iiuc.ac.bd";
  form.elements.phone.value = values.phone ?? "01700000000";
  form.elements.password.value = values.password ?? "password123";
  form.elements.confirmPassword.value = values.confirmPassword ?? values.password ?? "password123";
  return form;
}

export async function reachOtpScreen(document) {
  fillDetails(document).requestSubmit();
  await waitFor(() => document.getElementById("register-code-form").hidden === false, "step 2: OTP screen");
}

export function typeCode(document, value) {
  const input = document.getElementById("register-code-form").elements.code;
  input.value = value;
  input.dispatchEvent(new document.defaultView.Event("input", { bubbles: true }));
}

export const step = (document, n) => document.querySelector('#register-stepper li[data-step="' + n + '"]');
