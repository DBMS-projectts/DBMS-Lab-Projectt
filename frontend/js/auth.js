/* Sign-in, sign-out and the three role panels (Student / Teacher / Administrator),
   presented as tabs inside a <dialog> opened from the top-bar "Sign in" button.
   The panels are a guide for the user, never a second password check: after the
   credentials authenticate, /auth/me reports the real role, and the login only
   completes when that role belongs to the chosen panel. The backend enforces
   permissions on every request regardless of what this page shows.
   Create account is a 2-step stepper (your details -> verify email): the
   details are collected first, a 6-digit code is emailed, and the account
   is created only when the code verifies. Like Forgot password, it is
   never offered on the Administrator tab: staff accounts are created by
   an administrator, not self-registered. */
import { api, probeLogin, toBasicToken, setToken, clearToken, hasToken, ApiError } from "./api.js";
import { emit, on } from "./events.js";
import { state } from "./state.js";
import { $, setText, openDialog, closeDialog, showToast, withBusy, withBusyButton } from "./ui.js";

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
  stopCodeCountdown();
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

/* --- Create-account stepper: 1 your details -> 2 verify email. ----------
   The details from step 1 are kept in memory (pendingRegistration) and in
   the still-filled form, and are posted once - with the code - when the
   user verifies. The endpoint payloads are unchanged; request-code may
   additionally carry the full name so the email can greet the user. */
function setRegisterStep(step) {
  $("register-request-form").hidden = step !== 1;
  $("register-code-form").hidden = step !== 2;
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
  setText($("current-user"), me.fullName);
  setText($("current-user-menu"), me.fullName);
  setText($("current-email"), me.email);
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
      ? "Incorrect email or password."
      : "Login failed: " + error.message);
  }
}

/* --- 10-minute code countdown, shared by the register and forgot flows.
   One countdown runs at a time: starting one stops the previous. -------- */
let countdownTimer = null;

function stopCodeCountdown() {
  if (countdownTimer) { clearInterval(countdownTimer); countdownTimer = null; }
}

function startCodeCountdown(elementId) {
  stopCodeCountdown();
  const node = $(elementId);
  let remaining = 600;
  const render = () => {
    if (remaining <= 0) {
      stopCodeCountdown();
      setText(node, "Code expired — resend a new code.");
      return;
    }
    const mm = String(Math.floor(remaining / 60)).padStart(2, "0");
    const ss = String(remaining % 60).padStart(2, "0");
    setText(node, "Code expires in " + mm + ":" + ss);
    remaining -= 1;
  };
  render();
  countdownTimer = setInterval(render, 1000);
  // In Node-based test runs the timer is a Timeout object: unref it so a
  // pending countdown never keeps a test process alive. Browsers return a
  // number here and are unaffected.
  if (countdownTimer && typeof countdownTimer.unref === "function") countdownTimer.unref();
}

/* The full name is sent only when the caller has one (registration); the
   backend treats it as an optional greeting personalisation. */
async function requestCode(path, email, messageId, fullName = null, onAccountExists = null) {
  setText($(messageId), "Sending code…");
  try {
    const payload = { email };
    if (fullName) payload.fullName = fullName;
    const result = await api(path, { method: "POST", body: JSON.stringify(payload) });
    setText($(messageId), result.message || "If the email is eligible, a code has been sent.");
    return true;
  } catch (error) {
    if (onAccountExists && error instanceof ApiError && error.code === "ACCOUNT_EXISTS") {
      setText($(messageId), "An account already exists for " + email + ".");
      onAccountExists(email);
      return false;
    }
    setText($(messageId), "Could not send code: " + error.message);
    return false;
  }
}

/* Details captured at step 1; posted once, with the code, at verify time. */
let pendingRegistration = null;

/* Popup when registering with an email that already has an account:
   point the user at sign-in or password reset instead of leaving them
   waiting for a code that will never arrive. */
let registerExistsEmail = "";
function showRegisterExistsPopup(email) {
  registerExistsEmail = email;
  setText($("register-exists-message"),
    "Account already exists for " + email
    + ". Please sign in instead, or reset your password if you forgot it.");
  openDialog($("register-exists-dialog"));
}

async function submitRegisterRequest(event) {
  event.preventDefault();
  const data = new FormData(event.currentTarget);
  const details = {
    fullName: String(data.get("fullName")).trim(),
    email: String(data.get("email")).trim(),
    phone: String(data.get("phone") || "").trim(),
    password: String(data.get("password"))
  };
  if (details.password.length < 8) {
    setText($("register-message"), "Password must be at least 8 characters.");
    return;
  }
  if (details.password !== String(data.get("confirmPassword"))) {
    setText($("register-message"), "Passwords do not match.");
    return;
  }
  if (await requestCode("/auth/register/request-code", details.email, "register-message", details.fullName, showRegisterExistsPopup)) {
    pendingRegistration = details;
    setRegisterStep(2);
    startCodeCountdown("register-countdown");
    $("register-code-form").elements.code?.focus();
  }
}

async function submitRegisterVerify(event) {
  event.preventDefault();
  if (!pendingRegistration) { setRegisterStep(1); return; }
  const code = String(new FormData(event.currentTarget).get("code")).trim();
  try {
    const result = await api("/auth/register/verify", {
      method: "POST",
      body: JSON.stringify({
        fullName: pendingRegistration.fullName,
        email: pendingRegistration.email,
        phone: pendingRegistration.phone || null,
        password: pendingRegistration.password,
        code
      })
    });
    stopCodeCountdown();
    pendingRegistration = null;
    showToast("Account created as " + result.role + ". You can sign in now.");
    setText($("auth-message"), "Account created as " + result.role + ". You can sign in now.");
    showAuthForm("login");
  } catch (error) {
    if (error instanceof ApiError && error.code === "ACCOUNT_EXISTS") {
      setText($("register-message"), "An account already exists for " + pendingRegistration.email + ".");
      showRegisterExistsPopup(pendingRegistration.email);
      return;
    }
    setText($("register-message"), "Registration failed: " + error.message);
  }
}

async function resendRegisterCode() {
  if (!pendingRegistration) return;
  if (await requestCode("/auth/register/request-code", pendingRegistration.email,
      "register-message", pendingRegistration.fullName, showRegisterExistsPopup)) {
    startCodeCountdown("register-countdown");
  }
}

function changeRegisterEmail() {
  stopCodeCountdown();
  setRegisterStep(1);
  $("register-request-form").elements.email?.focus();
}

async function submitForgotRequest(event) {
  event.preventDefault();
  const email = String(new FormData(event.currentTarget).get("email")).trim();
  if (await requestCode("/auth/forgot-password/request-code", email, "forgot-message")) {
    $("forgot-reset-form").hidden = false;
    $("forgot-reset-form").elements.email.value = email;
    startCodeCountdown("forgot-countdown");
  }
}

async function resendForgotCode() {
  const email = $("forgot-reset-form").elements.email.value.trim();
  if (!email) return;
  if (await requestCode("/auth/forgot-password/request-code", email, "forgot-message")) {
    startCodeCountdown("forgot-countdown");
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
    stopCodeCountdown();
    showToast(result.message || "Password updated. You can sign in now.");
    setText($("auth-message"), result.message || "Password updated. You can sign in now.");
    showAuthForm("login");
  } catch (error) {
    setText($("forgot-message"), "Reset failed: " + error.message);
  }
}

function wireShowToggle(input, toggle) {
  toggle.addEventListener("click", () => {
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    setText(toggle, show ? "Hide" : "Show");
    toggle.setAttribute("aria-pressed", String(show));
    input.focus();
  });
}

function wirePasswordTools() {
  const input = $("login-password");
  wireShowToggle(input, $("toggle-password"));
  wireShowToggle($("register-password"), $("toggle-register-password"));
  const caps = event => {
    const on = typeof event.getModifierState === "function" && event.getModifierState("CapsLock");
    $("caps-warning").hidden = !on;
  };
  input.addEventListener("keydown", caps);
  input.addEventListener("keyup", caps);
}

export async function initAuth() {
  const tabs = [...document.querySelectorAll(".auth-tab")];
  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => selectPanel(tab.dataset.panel));
    /* Tablist keyboard pattern: arrows move between panels (wrapping),
       Home/End jump to the ends; selection follows focus. */
    tab.addEventListener("keydown", event => {
      let next = null;
      if (event.key === "ArrowRight") next = tabs[(index + 1) % tabs.length];
      else if (event.key === "ArrowLeft") next = tabs[(index - 1 + tabs.length) % tabs.length];
      else if (event.key === "Home") next = tabs[0];
      else if (event.key === "End") next = tabs[tabs.length - 1];
      if (!next) return;
      event.preventDefault();
      selectPanel(next.dataset.panel);
      next.focus();
    });
  });
  $("sign-in-button").addEventListener("click", openAuthDialog);
  $("auth-close").addEventListener("click", () => closeDialog($("auth-dialog")));
  /* Backdrop click closes, but only when the press also started on the
     backdrop: selecting text inside the dialog and releasing outside it
     otherwise fires a backdrop click and closes the dialog mid-selection. */
  let authBackdropPress = false;
  $("auth-dialog").addEventListener("mousedown", event => {
    authBackdropPress = event.target === event.currentTarget;
  });
  $("auth-dialog").addEventListener("click", event => {
    if (authBackdropPress && event.target === event.currentTarget) closeDialog($("auth-dialog"));
    authBackdropPress = false;
  });
  $("login-form").addEventListener("submit", event => { event.preventDefault(); withBusy(event.currentTarget, () => submitLogin(event)); });
  $("show-register").addEventListener("click", () => showAuthForm("register"));
  $("show-forgot").addEventListener("click", () => showAuthForm("forgot"));
  document.querySelectorAll(".back-to-login").forEach(button =>
    button.addEventListener("click", () => showAuthForm("login")));
  $("register-request-form").addEventListener("submit", event => { event.preventDefault(); withBusy(event.currentTarget, () => submitRegisterRequest(event)); });
  $("register-code-form").addEventListener("submit", event => { event.preventDefault(); withBusy(event.currentTarget, () => submitRegisterVerify(event)); });
  $("register-resend").addEventListener("click", event => withBusyButton(event.currentTarget, resendRegisterCode));
  $("register-change-email").addEventListener("click", changeRegisterEmail);
  const registerCodeInput = $("register-code-form").elements.code;
  registerCodeInput.addEventListener("input", () => {
    $("register-verify-button").disabled = !/^\d{6}$/.test(registerCodeInput.value.trim());
  });
  $("register-exists-close").addEventListener("click", () =>
    closeDialog($("register-exists-dialog")));
  $("register-exists-signin").addEventListener("click", () => {
    closeDialog($("register-exists-dialog"));
    showAuthForm("login");
    $("login-form").elements.email.value = registerExistsEmail;
    $("login-form").elements.password?.focus();
  });
  $("register-exists-reset").addEventListener("click", () => {
    closeDialog($("register-exists-dialog"));
    showAuthForm("forgot");
    $("forgot-request-form").elements.email.value = registerExistsEmail;
  });
  $("forgot-request-form").addEventListener("submit", event => { event.preventDefault(); withBusy(event.currentTarget, () => submitForgotRequest(event)); });
  $("forgot-reset-form").addEventListener("submit", event => { event.preventDefault(); withBusy(event.currentTarget, () => submitForgotReset(event)); });
  $("forgot-resend").addEventListener("click", event => withBusyButton(event.currentTarget, resendForgotCode));
  $("logout-button").addEventListener("click", () => { clearToken(); showLoggedOut(); });
  /* Facebook-style account chip: the menu opens on click and closes on
     an outside click or navigation. */
  const chip = $("user-chip");
  const menu = $("user-menu");
  chip?.addEventListener("click", (event) => {
    event.stopPropagation();
    const open = menu.hidden;
    menu.hidden = !open;
    chip.setAttribute("aria-expanded", String(open));
  });
  document.addEventListener("click", (event) => {
    if (menu && !menu.hidden && !$("user-box").contains(event.target)) {
      menu.hidden = true;
      chip?.setAttribute("aria-expanded", "false");
    }
  });
  window.addEventListener("hashchange", () => {
    if (menu) menu.hidden = true;
    chip?.setAttribute("aria-expanded", "false");
  });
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
