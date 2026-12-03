/* Sign-in, sign-out and the three role panels (Student / Teacher / Administrator).
   The panels are a guide for the user, never a second password check: after the
   credentials authenticate, /auth/me reports the real role, and the login only
   completes when that role belongs to the chosen panel. The backend enforces
   permissions on every request regardless of what this page shows. */
import { api, probeLogin, toBasicToken, setToken, clearToken, hasToken } from "./api.js";
import { emit, on } from "./events.js";
import { state } from "./state.js";
import { $, setText } from "./ui.js";

export const PANELS = {
  student: { label: "Student", roles: ["STUDENT", "GENERAL", "MEMBER"] },
  teacher: { label: "Teacher", roles: ["TEACHER"] },
  admin: { label: "Administrator", roles: ["ADMIN", "LIBRARIAN"] }
};

const DEFAULT_HINT = "Choose a panel above, then sign in with the account for that panel.";
let selectedPanel = null;

export function panelForRole(role) {
  const name = String(role || "").toUpperCase();
  return Object.keys(PANELS).find(key => PANELS[key].roles.includes(name)) || null;
}

function hideAccountForms() {
  $("register-form").hidden = true;
  $("forgot-form").hidden = true;
}

/* "login" shows the panel picker / sign-in form; "register" and "forgot"
   show the two-step email-code forms instead. */
function showAuthForm(name) {
  $("role-picker").hidden = name !== "login";
  $("login-form").hidden = true;
  hideAccountForms();
  if (name === "register") $("register-form").hidden = false;
  if (name === "forgot") $("forgot-form").hidden = false;
}

function showRolePicker() {
  selectedPanel = null;
  showAuthForm("login");
}

function selectPanel(key) {
  selectedPanel = key;
  hideAccountForms();
  $("role-picker").hidden = true;
  const form = $("login-form");
  form.hidden = false;
  setText($("login-panel-title"), PANELS[key].label + " sign in");
  setText($("auth-message"), "Sign in with your " + PANELS[key].label.toLowerCase() + " account.");
  form.elements.email?.focus();
}

function showLoggedIn(me) {
  state.me = me;
  $("login-box").hidden = true;
  $("user-box").hidden = false;
  setText($("current-user"), me.fullName + " (" + me.email + ")");
  setText($("current-role"), me.role);
  setText($("auth-message"), "");
  emit("auth:changed");
}

function showLoggedOut(message = DEFAULT_HINT) {
  state.me = null;
  $("login-box").hidden = false;
  $("user-box").hidden = true;
  $("login-form").reset();
  setText($("auth-message"), message);
  showRolePicker();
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
    setText($("auth-message"), "Login failed: " + error.message);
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
    $("register-verify-form").hidden = false;
    $("register-verify-form").elements.email.value = email;
  }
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
    setText($("register-message"), "Account created as " + result.role + ". You can sign in now.");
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
    setText($("forgot-message"), result.message || "Password updated. You can sign in now.");
    showAuthForm("login");
  } catch (error) {
    setText($("forgot-message"), "Reset failed: " + error.message);
  }
}

export async function initAuth() {
  document.querySelectorAll(".role-card").forEach(card =>
    card.addEventListener("click", () => selectPanel(card.dataset.panel)));
  $("change-panel").addEventListener("click", () => {
    $("login-form").reset();
    setText($("auth-message"), DEFAULT_HINT);
    showRolePicker();
  });
  $("login-form").addEventListener("submit", submitLogin);
  $("show-register").addEventListener("click", () => showAuthForm("register"));
  $("show-forgot").addEventListener("click", () => showAuthForm("forgot"));
  document.querySelectorAll(".back-to-login").forEach(button =>
    button.addEventListener("click", () => showAuthForm("login")));
  $("register-request-form").addEventListener("submit", submitRegisterRequest);
  $("register-verify-form").addEventListener("submit", submitRegisterVerify);
  $("forgot-request-form").addEventListener("submit", submitForgotRequest);
  $("forgot-reset-form").addEventListener("submit", submitForgotReset);
  $("logout-button").addEventListener("click", () => { clearToken(); showLoggedOut(); });
  on("auth:expired", () => {
    if (!hasToken()) return;
    clearToken();
    showLoggedOut("Your session ended. Please sign in again.");
  });

  // Restore a session that survived a page reload (sessionStorage), or start as a guest.
  if (hasToken()) {
    try { showLoggedIn(await api("/auth/me")); return; }
    catch (_) { clearToken(); }
  }
  showLoggedOut();
}

