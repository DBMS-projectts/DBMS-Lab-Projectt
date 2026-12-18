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
import { api, probeLogin, toBasicToken, setToken, clearToken, hasToken, ApiError } from "./api.js?v=20261218-refreshswr";
import { emit, on } from "./events.js";
import { state } from "./state.js";
import { $, setText, openDialog, closeDialog, showToast, withBusy, withBusyButton } from "./ui.js";
const REJECTION_LABELS = {
  BOOK_UNAVAILABLE: "Book unavailable", BORROWING_LIMIT_REACHED: "Borrowing limit reached",
  OVERDUE_BOOK: "Overdue book", UNPAID_FINE: "Unpaid fine",
  INCOMPLETE_INFORMATION: "Incomplete information", DUPLICATE_REQUEST: "Duplicate request",
  MEMBERSHIP_NOT_ACTIVE: "Membership not active", OTHER: "Other"
};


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

function resetLoginForm() {
  $("login-form")?.reset();
  /* Fresh empty fields every open: clear any browser-autofilled value and
     keep the inputs readonly until the user actually interacts, so a
     saved-login autofill cannot prefill the email on dialog open. */
  for (const input of [$("login-email"), $("login-password")]) {
    if (input) { input.value = ""; input.readOnly = true; }
  }
  const password = $("login-password");
  if (password) password.type = "password";
  const toggle = $("toggle-password");
  if (toggle) { setText(toggle, "Show"); toggle.setAttribute("aria-pressed", "false"); }
  if ($("caps-warning")) $("caps-warning").hidden = true;
  setText($("auth-message"), "");
}

function selectPanel(key) {
  // Switching panels clears credentials: a student email left on the
  // Administrator tab caused confusing wrong-panel login failures.
  if (selectedPanel && selectedPanel !== key) resetLoginForm();
  selectedPanel = key;
  rememberPanel(key);
  document.querySelectorAll(".auth-tab").forEach(tab => {
    const active = tab.dataset.panel === key;
    tab.classList.toggle("active", active);
    tab.setAttribute("aria-selected", String(active));
    tab.tabIndex = active ? 0 : -1;
  });
  const emailInput = $("login-form")?.elements.email;
  if (emailInput) {
    emailInput.placeholder = key === "student" ? "Your student email" : "Your IIUC email";
  }
  if (!$("register-form").hidden || !$("forgot-form").hidden) showAuthForm("login");
  else $("auth-links").hidden = key === "admin";
}

function openAuthDialog() {
  // Fresh dialog every time: Student panel default, no stale email,
  // password hidden again.
  resetLoginForm();
  selectPanel("student");
  showAuthForm("login");
  openDialog($("auth-dialog"));
  /* No auto-focus: focusing triggers saved-login autofill in some
     browsers. Clear once more after paint in case autofill raced us. */
  window.requestAnimationFrame?.(() => { if ($("login-email")?.readOnly) resetLoginForm(); });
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

const ME_CACHE_KEY = "limsMe";
/* Cache the profile fields the header/profile paint from, avatar
   included: caching only name/email/role made the profile photo
   vanish on refresh, because the restored cached user replaced the
   full /auth/me profile. Avatar is a small resized JPEG data URL
   (<550 KB); if storage quota rejects it, fall back to no avatar. */
export function cacheMe(me) {
  const cached = {
    fullName: me.fullName, email: me.email, role: me.role,
    phone: me.phone || null, semester: me.semester || null,
    address: me.address || null, memberType: me.memberType || null,
    membershipStatus: me.membershipStatus || null,
    avatarData: me.avatarData || null
  };
  try { window.localStorage.setItem(ME_CACHE_KEY, JSON.stringify(cached)); }
  catch (_) {
    try { window.localStorage.setItem(ME_CACHE_KEY, JSON.stringify(
      { ...cached, avatarData: null })); } catch (_) {}
  }
  try { window.sessionStorage.removeItem(ME_CACHE_KEY); } catch (_) {}
}
function cachedMe() {
  try {
    const value = window.localStorage.getItem(ME_CACHE_KEY)
      || window.sessionStorage.getItem(ME_CACHE_KEY);
    return JSON.parse(value || "null");
  } catch (_) { return null; }
}

function showLoggedIn(me) {
  state.me = me;
  cacheMe(me);
  document.documentElement.dataset.auth = "in";
  closeDialog($("auth-dialog"));
  $("sign-in-button").hidden = true;
  $("user-box").hidden = false;
  setText($("current-user"), me.fullName);
  setText($("current-user-menu"), me.fullName);
  setText($("current-email"), me.email);
  setText($("current-role"), me.role);
  setText($("user-menu-initials"), String(me.fullName || "?").trim().split(/\s+/)
    .slice(0, 2).map(w => w[0]).join("").toUpperCase());
  /* Dropdown avatar uses the same photo as the header pill; initials
     only when there is no photo. renderAvatars() in profile.js keeps
     it in sync after upload/remove. */
  const menuAvatar = $("user-menu-avatar-img");
  if (menuAvatar) {
    menuAvatar.onerror = () => {
      menuAvatar.hidden = true;
      menuAvatar.removeAttribute("src");
      $("user-menu-initials").hidden = false;
    };
    if (me.avatarData) {
      menuAvatar.src = me.avatarData;
      menuAvatar.hidden = false;
      $("user-menu-initials").hidden = true;
    } else {
      menuAvatar.hidden = true;
      menuAvatar.removeAttribute("src");
      $("user-menu-initials").hidden = false;
    }
  }
  $("notify-box").hidden = false;
  loadNotifications(me);
  setText($("auth-message"), "");
  emit("auth:changed");
}


/* Header notifications from real existing data only. Read state is local
   (no backend table): ids of seen items in localStorage per account. */
const NOTIFY_SEEN_KEY = "limsNotifySeen";
let notifyItems = [];
let notifySeq = 0;
function seenIds(email) {
  try { return new Set(JSON.parse(window.localStorage.getItem(NOTIFY_SEEN_KEY + ":" + email) || "[]")); }
  catch (_) { return new Set(); }
}
function saveSeen(email, ids) {
  try { window.localStorage.setItem(NOTIFY_SEEN_KEY + ":" + email, JSON.stringify([...ids].slice(-200))); }
  catch (_) { /* storage unavailable */ }
}
const NOTIFY_CACHE_KEY = "limsNotifyCache";
async function loadNotifications(me) {
  const seq = ++notifySeq;
  /* Paint the bell from the last known list instantly; the fetch
     below replaces it. Refresh used to leave the badge blank for
     as long as the slowest of 3-5 notification requests took. */
  try {
    const cached = JSON.parse(window.localStorage.getItem(
      NOTIFY_CACHE_KEY + ":" + me.email) || "null");
    if (Array.isArray(cached) && cached.length) {
      notifyItems = cached;
      renderNotifications(me);
    }
  } catch (_) { /* no cache yet */ }
  const staff = ["ADMIN", "LIBRARIAN"].includes(String(me.role || "").toUpperCase());
  const items = [];
  const safe = async (path) => { try { return await api(path); } catch (_) { return []; } };
  if (staff) {
    const [requests, reports, libraryRequests] = await Promise.all([safe("/borrow-requests"), safe("/reports/student"), safe("/requests?status=PENDING")]);
    (requests || []).filter(r => r.status === "PENDING").forEach(r => items.push({
      id: "req-" + r.id, href: "#/circulation",
      title: "Borrow request pending", sub: (r.memberName || "Member") + " · " + (r.bookTitle || "") }));
    (reports || []).filter(r => (r.status || r.reportStatus) === "NEW").forEach(r => items.push({
      id: "rep-" + (r.id ?? r.reportId), href: "#/reports",
      title: "New problem report", sub: r.subject || r.title || "" }));
    (libraryRequests || []).forEach(r => items.push({
      id: "libreq-" + r.id, href: "#/requests",
      title: "New book request",
      sub: (r.requesterName || "Member") + " · " + (r.title || "") }));
  } else {
    const [requests, loans, fines, libraryRequests, reports] = await Promise.all([
      safe("/borrow-requests/my"), safe("/borrowings/my"), safe("/fines/my"),
      safe("/requests/my"), safe("/reports/student/my")]);
    (requests || []).filter(r => ["APPROVED", "REJECTED"].includes(r.status)).forEach(r => items.push({
      id: "myreq-" + r.id + "-" + r.status, href: "#/loans",
      title: "Borrow request " + r.status.toLowerCase(),
      sub: (r.bookTitle || "") + (r.status === "REJECTED" && r.rejectionReason
        ? " · " + (REJECTION_LABELS[r.rejectionReason] || r.rejectionReason) : "") }));
    (loans || []).forEach(l => {
      if (Number(l.overdueDays) > 0) items.push({ id: "overdue-" + l.id + "-" + l.dueDate,
        href: "#/loans", title: "Book overdue", sub: (l.bookTitle || "") + " · due " + (l.dueDate || "") });
      else if (Number(l.daysRemaining) <= 3) items.push({ id: "due-" + l.id + "-" + l.dueDate,
        href: "#/loans", title: "Book due soon", sub: (l.bookTitle || "") + " · due " + (l.dueDate || "") });
    });
    (libraryRequests || []).forEach(r => {
      const label = { PENDING: "Book request submitted — waiting for admin review",
        APPROVED: "Book request approved",
        REJECTED_BY_ADMIN: "Book request rejected by admin",
        AUTO_REJECTED: "Book request automatically rejected" }[r.status];
      if (label) items.push({ id: "mylibreq-" + r.id + "-" + r.status,
        href: "#/requests", title: label,
        sub: (r.title || "") + (r.rejectionReason
          ? " · " + r.rejectionReason : "") });
    });
    (reports || []).filter(r => ["READ", "RESOLVED", "REJECTED"].includes(r.status)).forEach(r => items.push({
      id: "myreport-" + r.id + "-" + r.status, href: "#/report",
      title: r.status === "READ" ? "Problem report under review"
        : r.status === "RESOLVED" ? "Problem report resolved"
        : r.rejectionReason === "Community Guidelines"
          ? "Problem report automatically rejected" : "Problem report rejected by admin",
      sub: (r.subject || "") + (r.rejectionReason
        ? " · " + r.rejectionReason : "") }));
    (fines || []).filter(f => ["UNPAID", "PARTIALLY_PAID"].includes(f.fineStatus || f.status))
      .forEach(f => items.push({ id: "fine-" + (f.fineId ?? f.id), href: "#/fines",
        title: "Fine unpaid", sub: (f.fineAmount ?? f.amount ?? "") + " BDT" }));
  }
  if (seq !== notifySeq || state.me?.email !== me.email) return;
  // Badge and panel render from this one deduped list, so they can
  // never disagree (badge 2 while panel said "No notifications").
  notifyItems = [...new Map(items.map(i => [i.id, i])).values()];
  try { window.localStorage.setItem(NOTIFY_CACHE_KEY + ":" + me.email,
    JSON.stringify(notifyItems.slice(0, 50))); } catch (_) {}
  renderNotifications(me);
}
function renderNotifications(me) {
  const seen = seenIds(me.email);
  const unread = notifyItems.filter(i => !seen.has(i.id));
  const badge = $("notify-badge");
  badge.hidden = unread.length === 0;
  setText(badge, unread.length > 9 ? "9+" : String(unread.length));
  $("notify-empty").hidden = notifyItems.length > 0;
  $("notify-read-all").hidden = unread.length === 0;
  const list = $("notify-list");
  list.replaceChildren();
  notifyItems.forEach(item => {
    const a = document.createElement("a");
    a.className = "notify-item" + (seen.has(item.id) ? "" : " unread");
    a.href = item.href;
    const strong = document.createElement("strong"); strong.textContent = item.title;
    const small = document.createElement("small"); small.textContent = item.sub;
    a.append(strong, small);
    a.addEventListener("click", () => {
      const ids = seenIds(me.email); ids.add(item.id); saveSeen(me.email, ids);
      $("notify-panel").hidden = true; renderNotifications(me);
    });
    list.append(a);
  });
  $("notify-read-all").onclick = () => {
    saveSeen(me.email, new Set(notifyItems.map(i => i.id)));
    renderNotifications(me);
  };
}

function showLoggedOut(message = "") {
  state.me = null;
  /* Logout / session end clears the cached user and every account-tied
     cache (bell list, problem-report rows) from both storages, so the
     next person on this browser never sees the previous account. */
  try {
    for (const store of [window.localStorage, window.sessionStorage]) {
      store.removeItem(ME_CACHE_KEY);
      for (let i = store.length - 1; i >= 0; i--) {
        const key = store.key(i);
        if (key && (key.startsWith(NOTIFY_CACHE_KEY + ":")
            || key.startsWith("limsReportsCache:"))) store.removeItem(key);
      }
    }
  } catch (_) {}
  document.documentElement.dataset.auth = "out";
  /* Staff-only catalogue controls go away in the same tick as sign-out,
     not after the async refresh: a guest must never see the Add-a-book
     form left over from an admin session. */
  const adminPanel = $("admin-panel");
  if (adminPanel) adminPanel.hidden = true;
  $("sign-in-button").hidden = false;
  $("user-box").hidden = true;
  $("notify-box").hidden = true;
  $("notify-panel").hidden = true;
  notifyItems = [];
  notifySeq++;
  resetLoginForm();
  selectPanel("student");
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
  for (const input of [$("login-email"), $("login-password")]) {
    const unlock = () => { input.readOnly = false; };
    input?.addEventListener("pointerdown", unlock);
    input?.addEventListener("keydown", unlock);
  }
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
    $("login-form").elements.email.readOnly = false;
    $("login-form").elements.email.value = registerExistsEmail;
    $("login-form").elements.password.readOnly = false;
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
  const notifyBtn = $("notify-button");
  const notifyPanel = $("notify-panel");
  notifyBtn?.addEventListener("click", (event) => {
    event.stopPropagation();
    const open = notifyPanel.hidden;
    notifyPanel.hidden = !open;
    notifyBtn.setAttribute("aria-expanded", String(open));
    if (open && state.me) loadNotifications(state.me);
  });
  document.addEventListener("click", (event) => {
    if (notifyPanel && !notifyPanel.hidden && !$("notify-box").contains(event.target)) {
      notifyPanel.hidden = true;
      notifyBtn?.setAttribute("aria-expanded", "false");
    }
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

  // Restore the persistent login (localStorage), or start as a guest.
  if (hasToken()) {
    /* Paint the signed-in header (name, bell) from cache immediately,
       then verify with /auth/me in the background. Waiting for the
       network first flashed the guest "Sign in" header on refresh. */
    const cached = cachedMe();
    if (cached?.email) showLoggedIn(cached);
    try {
      /* Bounded wait: an unbounded /auth/me on a cold backend hung
         startup >100s with blank route content. On timeout/network
         error keep the cached session and retry in background; only
         a real 401 ends the session. */
      const me = await api("/auth/me", { timeoutMs: 20000 });
      /* Compare avatar/profile fields too: an older cache without
         avatarData must not keep the restored user photo-less when
         /auth/me returned the saved photo from the database. */
      if (!cached || cached.email !== me.email || cached.role !== me.role
          || cached.fullName !== me.fullName
          || (cached.avatarData || null) !== (me.avatarData || null)
          || (cached.phone || null) !== (me.phone || null)
          || (cached.semester || null) !== (me.semester || null)
          || (cached.address || null) !== (me.address || null)) showLoggedIn(me);
      else { state.me = me; cacheMe(me); }
      return;
    } catch (error) {
      if (error?.status === 401) { clearToken(); }
      else if (cached?.email) {
        setTimeout(() => api("/auth/me", { timeoutMs: 60000 })
          .then(me => { if (me.email !== cached.email
              || me.role !== cached.role
              || (me.avatarData || null) !== (cached.avatarData || null)) showLoggedIn(me);
              else { state.me = me; cacheMe(me); } })
          .catch(() => {}), 5000);
        return;
      } else { clearToken(); }
    }
  }
  showLoggedOut();
}
