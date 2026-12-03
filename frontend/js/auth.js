/* Sign-in, sign-out and the three role panels (Student / Teacher / Administrator),
   presented as tabs inside a <dialog> opened from the top-bar "Sign in" button.
   The panels are a guide for the user, never a second password check: after the
   credentials authenticate, /auth/me reports the real role, and the login only
   completes when that role belongs to the chosen panel. The backend enforces
   permissions on every request regardless of what this page shows.
   Create account is a 3-step stepper (IIUC email -> code -> set password) and,
   like Forgot password, is never offered on the Administrator tab: staff
   accounts are created by an administrator, not self-registered. */
import { api, probeLogin, toBasicToken, setToken, clearToken, hasToken, ApiError } from "./api.js";
import { emit, on } from "./events.js";
import { state } from "./state.js";
import { $, setText, openDialog, closeDialog, showToast } from "./ui.js";

export const PANELS = {
  student: { label: "Student", roles: ["STUDENT", "GENERAL", "MEMBER"] },
  teacher: { label: "Teacher", roles: ["TEACHER"] },
  admin: { label: "Administrator", roles: ["ADMIN", "LIBRARIAN"] }
};

const PANEL_KEY = "limsPanel";
let selectedPanel = null;

export function panelForRole(role) {
  const name = String(role || "").toUpperCase();
  return Object.keys(PANELS).find(key => PANELS[key].roles.includes(name)) || null;
}

function storedPanel() {
  try {
    const value = window.localStorage.getItem(PANEL_KEY);
    return PANELS[value] ? value : "student";
  } catch (_) { return "student"; }
}

function rememberPanel(key) {
  try { window.localStorage.setItem(PANEL_KEY, key); } catch (_) { /* storage unavailable */ }
}

function hideAccountForms() {
  $("register-form").hidden = true;
  $("forgot-form").hidden = true;
}

/* "login" shows the tabbed sign-in form; "register" and "forgot" show the
   email-code forms instead. The account links only exist outside the
   Administrator tab (enforced again in selectPanel). */
function showAuthForm(name) {
  $("login-form").hidden = name !== "login";
  $("auth-links").hidden = name !== "login" || selectedPanel === "admin";
  hideAccountForms();
  if (name === "register") { $("register-form").hidden = false; setRegisterStep(1); }
  if (name === "forgot") $("forgot-form").hidden = false;
}

function selectPanel(key) {
  selectedPanel = key;
  rememberPanel(key);
  document.querySelectorAll(".auth-tab").forEach(tab => {
    const active = tab.dataset.panel === key;
    tab.classList.toggle("active", active);
    tab.setAttribute("aria-selected", String(active));
    tab.tabIndex = active ? 0 : -1;
  });
  if (!$("register-form").hidden || !$("forgot-form").hidden) showAuthForm("login");
  else $("auth-links").hidden = key === "admin";
}

function openAuthDialog() {
  selectPanel(selectedPanel || storedPanel());
  showAuthForm("login");
  openDialog($("auth-dialog"));
  $("login-form").elements.email?.focus();
}

/* --- Create-account stepper: 1 email -> 2 code -> 3 name + password. ------
   The verify endpoint still receives one payload; the email and code from
   steps 1-2 ride along in hidden fields of the step-3 form. */
function setRegisterStep(step) {
  $("register-request-form").hidden = step !== 1;
  $("register-code-form").hidden = step !== 2;
  $("register-verify-form").hidden = step !== 3;
  document.querySelectorAll("#register-stepper li").forEach(item => {
    const n = Number(item.dataset.step);
    item.classList.toggle("active", n === step);
    item.classList.toggle("done", n < step);
    if (n === step) item.setAttribute("aria-current", "step");
    else item.removeAttribute("aria-current");
  });
}

function showLoggedIn(me) {
  state.me = me;
  closeDialog($("auth-dialog"));
  $("sign-in-button").hidden = true;
  $("user-box").hidden = false;
  setText($("current-user"), me.fullName + " (" + me.email + ")");
  setText($("current-role"), me.role);
  setText($("auth-message"), "");
  emit("auth:changed");
}

function showLoggedOut(message = "") {
  state.me = null;
  $("sign-in-button").hidden = false;
  $("user-box").hidden = true;
  $("login-form").reset();
  setText($("auth-message"), message);
  showAuthForm("login");
  emit("auth:changed");
}

async function submitLogin(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  const token = toBasicToken(String(data.get("email")).trim(), String(data.get("password")));
  setText($("auth-message"), "Signing in…");
  try {
    const me = await probeLogin(token);
    const actual = panelForRole(me.role);
    if (selectedPanel && actual !== selectedPanel) {
      throw new Error(actual
        ? "This account belongs to the " + PANELS[actual].label + " panel, not "
          + PANELS[selectedPanel].label + ". Go back and choose the " + PANELS[actual].label + " panel."
        : "This account's role (" + me.role + ") has no sign-in panel.");
    }
    setToken(token);
    form.reset();
    showLoggedIn(me);
  } catch (error) {
    clearToken();
    /* Rejected credentials get one short line; anything else (wrong panel,
       server errors) keeps its detail. */
    setText($("auth-message"), error instanceof ApiError && error.status === 401
      ? "Email ba password bhul."
      : "Login failed: " + error.message);
  }
}

async function requestCode(path, email, messageId) {
  setText($(messageId), "Sending code…");
  try {
    const result = await api(path, { method: "POST", body: JSON.stringify({ email }) });
    setText($(messageId), result.message || "If the email is eligible, a code has been sent.");
    return true;
  } catch (error) {
    setText($(messageId), "Could not send code: " + error.message);
    return false;
  }
}

async function submitRegisterRequest(event) {
  event.preventDefault();
  const email = String(new FormData(event.currentTarget).get("email")).trim();
  if (await requestCode("/auth/register/request-code", email, "register-message")) {
    $("register-verify-form").elements.email.value = email;
    setRegisterStep(2);
    $("register-code-form").elements.code?.focus();
  }
}

function submitRegisterCode(event) {
  event.preventDefault();
  const code = String(new FormData(event.currentTarget).get("code")).trim();
  if (!code) return;
  $("register-verify-form").elements.code.value = code;
  setRegisterStep(3);
  $("register-verify-form").elements.fullName?.focus();
}

async function submitRegisterVerify(event) {
  event.preventDefault();
  const data = new FormData(event.currentTarget);
  try {
    const result = await api("/auth/register/verify", {
      method: "POST",
      body: JSON.stringify({
        email: String(data.get("email")).trim(), code: String(data.get("code")).trim(),
        fullName: String(data.get("fullName")).trim(), password: String(data.get("password"))
      })
    });
    showToast("Account created as " + result.role + ". You can sign in now.");
    setText($("auth-message"), "Account created as " + result.role + ". You can sign in now.");
    showAuthForm("login");
  } catch (error) {
    setText($("register-message"), "Registration failed: " + error.message);
  }
}

async function submitForgotRequest(event) {
  event.preventDefault();
  const email = String(new FormData(event.currentTarget).get("email")).trim();
  if (await requestCode("/auth/forgot-password/request-code", email, "forgot-message")) {
    $("forgot-reset-form").hidden = false;
    $("forgot-reset-form").elements.email.value = email;
  }
}

async function submitForgotReset(event) {
  event.preventDefault();
  const data = new FormData(event.currentTarget);
  try {
    const result = await api("/auth/forgot-password/reset", {
      method: "POST",
      body: JSON.stringify({
        email: String(data.get("email")).trim(), code: String(data.get("code")).trim(),
        newPassword: String(data.get("newPassword"))
      })
    });
    showToast(result.message || "Password updated. You can sign in now.");
    setText($("auth-message"), result.message || "Password updated. You can sign in now.");
    showAuthForm("login");
  } catch (error) {
    setText($("forgot-message"), "Reset failed: " + error.message);
  }
}

function wirePasswordTools() {
  const input = $("login-password");
  const toggle = $("toggle-password");
  toggle.addEventListener("click", () => {
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    setText(toggle, show ? "Hide" : "Show");
    toggle.setAttribute("aria-pressed", String(show));
    input.focus();
  });
  const caps = event => {
    const on = typeof event.getModifierState === "function" && event.getModifierState("CapsLock");
    $("caps-warning").hidden = !on;
  };
  input.addEventListener("keydown", caps);
  input.addEventListener("keyup", caps);
}

export async function initAuth() {
  document.querySelectorAll(".auth-tab").forEach(tab =>
    tab.addEventListener("click", () => selectPanel(tab.dataset.panel)));
  $("sign-in-button").addEventListener("click", openAuthDialog);
  $("auth-close").addEventListener("click", () => closeDialog($("auth-dialog")));
  $("auth-dialog").addEventListener("click", event => {
    if (event.target === event.currentTarget) closeDialog($("auth-dialog"));
  });
  $("login-form").addEventListener("submit", submitLogin);
  $("show-register").addEventListener("click", () => showAuthForm("register"));
  $("show-forgot").addEventListener("click", () => showAuthForm("forgot"));
  document.querySelectorAll(".back-to-login").forEach(button =>
    button.addEventListener("click", () => showAuthForm("login")));
  $("register-request-form").addEventListener("submit", submitRegisterRequest);
  $("register-code-form").addEventListener("submit", submitRegisterCode);
  $("register-verify-form").addEventListener("submit", submitRegisterVerify);
  $("forgot-request-form").addEventListener("submit", submitForgotRequest);
  $("forgot-reset-form").addEventListener("submit", submitForgotReset);
  $("logout-button").addEventListener("click", () => { clearToken(); showLoggedOut(); });
  wirePasswordTools();
  selectPanel(storedPanel());
  on("auth:expired", () => {
    if (!hasToken()) return;
    clearToken();
    showLoggedOut("Your session ended. Please sign in again.");
    showToast("Your session ended. Please sign in again.");
  });

  // Restore a session that survived a page reload (sessionStorage), or start as a guest.
  if (hasToken()) {
    try { showLoggedIn(await api("/auth/me")); return; }
    catch (_) { clearToken(); }
  }
  showLoggedOut();
}
