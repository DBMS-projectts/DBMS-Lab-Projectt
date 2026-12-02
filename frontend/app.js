const API_BASE = window.LIMS_API_BASE || "http://localhost:8080/api";
const list = document.getElementById("book-list");
const message = document.getElementById("message");
const count = document.getElementById("result-count");
const form = document.getElementById("search-form");
const input = document.getElementById("search-input");
const bookForm = document.getElementById("book-form");
const formMessage = document.getElementById("form-message");
const loginForm = document.getElementById("login-form");
const authMessage = document.getElementById("auth-message");
const loginBox = document.getElementById("login-box");
const userBox = document.getElementById("user-box");
const currentUser = document.getElementById("current-user");
const currentRole = document.getElementById("current-role");
const logoutButton = document.getElementById("logout-button");
const rolePicker = document.getElementById("role-picker");
const loginPanelTitle = document.getElementById("login-panel-title");
const changePanelButton = document.getElementById("change-panel");
const roleCards = document.querySelectorAll(".role-card");
const dashboard = document.getElementById("dashboard");
const statGrid = document.getElementById("stat-grid");
const authorSearch = document.getElementById("author-search");
const authorList = document.getElementById("author-list");
const authorStatus = document.getElementById("author-status");
const adminPanel = document.querySelector(".admin-panel");
let isStaff = false;

// Keep administrative controls hidden until /auth/me verifies a staff role.
adminPanel.hidden = true;

function authToken() { return sessionStorage.getItem("limsAuth"); }
function authHeader() {
  const token = authToken();
  return token ? { "Authorization": "Basic " + token } : {};
}
function showMessage(text) { message.textContent = text; }
function renderBooks(books) {
  list.replaceChildren();
  count.textContent = books.length + (books.length === 1 ? " book" : " books");
  if (!books.length) { showMessage("No books found. Try another search."); return; }
  showMessage("");
  books.forEach(book => {
    const card = document.createElement("article");
    card.className = "book";
    if (book.coverImageUrl) {
      const cover = document.createElement("img");
      cover.className = "cover";
      cover.src = book.coverImageUrl;
      cover.alt = "";
      cover.addEventListener("error", () => cover.remove());
      card.append(cover);
    }
    const title = document.createElement("h3");
    title.textContent = book.title || "Untitled book";
    const isbn = document.createElement("p");
    isbn.textContent = "ISBN: " + (book.isbn || "Not available");
    const year = document.createElement("p");
    year.textContent = "Publication year: " + (book.publicationYear || "Not specified");
    const tag = document.createElement("span");
    tag.className = "tag";
    tag.textContent = book.categoryName || "Library book";
    card.append(tag, title, isbn, year);
    if (Array.isArray(book.authors) && book.authors.length) {
      const authors = document.createElement("p");
      authors.textContent = "By " + book.authors.map(author => author.name).join(", ");
      card.append(authors);
    }
    if (window.currentMe && window.currentMe.memberId && !isStaff) {
      const reserve = document.createElement("button");
      reserve.type = "button";
      reserve.textContent = "Reserve";
      reserve.addEventListener("click", () => reserveBook(book.id, reserve));
      card.append(reserve);
    }
    if (isStaff) {
      const remove = document.createElement("button");
      remove.className = "delete-button";
      remove.type = "button";
      remove.textContent = "Delete";
      remove.addEventListener("click", () => deleteBook(book.id));
      card.append(remove);
    }
    list.append(card);
  });
}
async function api(path, options = {}) {
  const response = await fetch(API_BASE + path, {
    ...options,
    headers: { "Content-Type": "application/json", ...authHeader(), ...(options.headers || {}) }
  });
  if (!response.ok) {
    let detail = "HTTP " + response.status;
    try { const body = await response.json(); detail = body.detail || body.message || detail; } catch (_) {}
    throw new Error(detail);
  }
  if (response.status === 204) return null;
  return response.json();
}
async function loadBooks(search = "") {
  showMessage("Loading catalogue…");
  count.textContent = "…";
  try {
    const params = new URLSearchParams();
    if (search.trim()) params.set("search", search.trim());
    // Guests browse the public catalogue; signed-in users use the full one.
    const base = authToken() ? "/books" : "/public/books";
    const books = await api(base + (params.size ? "?" + params : ""));
    if (!Array.isArray(books)) throw new Error("Unexpected API response");
    renderBooks(books);
  } catch (error) {
    count.textContent = "Unavailable";
    showMessage("Could not load catalogue: " + error.message);
  }
}
async function loadOptions(path, selectName, emptyLabel) {
  const select = bookForm.elements[selectName];
  try {
    const rows = await api(path);
    select.replaceChildren(new Option(emptyLabel, ""));
    rows.forEach(row => select.add(new Option(row.name, row.id)));
  } catch (error) {
    select.replaceChildren(new Option("Could not load options", ""));
    formMessage.textContent = "Dropdown loading failed: " + error.message;
  }
}

/* ---- Authors picker -------------------------------------------------------
   Authors are a multi-select, so they do NOT use loadOptions(): a fake
   "No authors" <option> inside the list looks like a real author and can be
   "selected" by mistake. Instead: a searchable checkbox list, with the
   selection kept in a Set so searching/filtering never loses chosen authors.
   An empty selection is valid (BookRequest.authorIds is optional) and is
   reported by the status line under the list, not by a fake option. */
let allAuthors = [];
const selectedAuthorIds = new Set();

function updateAuthorStatus() {
  const n = selectedAuthorIds.size;
  authorStatus.textContent = n === 0 ? "No author selected"
    : n === 1 ? "1 author selected"
    : n + " authors selected";
}
function renderAuthorList() {
  const term = authorSearch.value.trim().toLowerCase();
  const visible = allAuthors.filter(author => author.name.toLowerCase().includes(term));
  authorList.replaceChildren();
  if (!allAuthors.length) {
    const note = document.createElement("p");
    note.className = "author-empty";
    note.textContent = "No authors yet. Add an author first, then it will appear here.";
    authorList.append(note);
    return;
  }
  if (!visible.length) {
    const note = document.createElement("p");
    note.className = "author-empty";
    note.textContent = "No authors match your search.";
    authorList.append(note);
    return;
  }
  visible.forEach(author => {
    const row = document.createElement("label");
    row.className = "author-option";
    const box = document.createElement("input");
    box.type = "checkbox";
    box.value = author.id;
    box.checked = selectedAuthorIds.has(author.id);
    box.addEventListener("change", () => {
      if (box.checked) selectedAuthorIds.add(author.id);
      else selectedAuthorIds.delete(author.id);
      updateAuthorStatus();
    });
    const name = document.createElement("span");
    name.textContent = author.name;
    row.append(box, name);
    authorList.append(row);
  });
}
async function loadAuthors() {
  try {
    const rows = await api("/authors");
    allAuthors = (Array.isArray(rows) ? rows : [])
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name));
    selectedAuthorIds.clear();
    authorSearch.value = "";
    renderAuthorList();
    updateAuthorStatus();
  } catch (error) {
    authorList.replaceChildren();
    const note = document.createElement("p");
    note.className = "author-empty";
    note.textContent = "Could not load authors.";
    authorList.append(note);
    formMessage.textContent = "Author loading failed: " + error.message;
  }
}
authorSearch.addEventListener("input", renderAuthorList);
/* ---- end authors picker -------------------------------------------------- */

async function reserveBook(bookId, button) {
  button.disabled = true;
  try {
    await api("/reservations", { method: "POST", body: JSON.stringify({ bookId }) });
    button.textContent = "Reserved ✓";
    if (window.loadMemberPanels) await window.loadMemberPanels();
  } catch (error) {
    button.disabled = false;
    showMessage("Could not reserve: " + error.message);
  }
}
async function deleteBook(id) {
  if (!window.confirm("Delete this book? Books with copies or borrowing history cannot be deleted.")) return;
  try { await api("/books/" + encodeURIComponent(id), { method: "DELETE" }); await loadBooks(input.value); }
  catch (error) { showMessage("Delete failed: " + error.message); }
}
const STAT_LABELS = [
  ["totalBooks", "Books"],
  ["totalCopies", "Copies"],
  ["availableCopies", "Available copies"],
  ["borrowedCopies", "Borrowed copies"],
  ["totalMembers", "Members"],
  ["activeMembers", "Active members"],
  ["activeBorrowings", "Active loans"],
  ["overdueBorrowings", "Overdue loans"],
  ["pendingReservations", "Pending reservations"],
  ["totalFineCollected", "Fines collected"],
  ["totalFineWaived", "Fines waived"],
  ["totalFineOutstanding", "Fines outstanding"]
];
async function loadDashboard() {
  if (!authToken() || !isStaff) { dashboard.hidden = true; return; }
  try {
    const stats = await api("/dashboard/stats");
    statGrid.replaceChildren();
    STAT_LABELS.forEach(([key, label]) => {
      const card = document.createElement("div");
      card.className = "stat";
      const value = document.createElement("strong");
      value.textContent = stats[key] != null ? stats[key] : "–";
      const caption = document.createElement("span");
      caption.textContent = label;
      card.append(value, caption);
      statGrid.append(card);
    });
    dashboard.hidden = false;
  } catch (error) {
    statGrid.replaceChildren();
    const note = document.createElement("p");
    note.className = "message";
    note.textContent = "Could not load dashboard: " + error.message;
    statGrid.append(note);
    dashboard.hidden = false;
  }
}
function showLoggedIn(me) {
  window.currentMe = me;
  isStaff = ["ADMIN", "LIBRARIAN"].includes(String(me.role || "").toUpperCase());
  adminPanel.hidden = !isStaff;
  loginBox.hidden = true;
  userBox.hidden = false;
  currentUser.textContent = me.fullName + " (" + me.email + ")";
  currentRole.textContent = me.role;
  authMessage.textContent = "";
}
function showLoggedOut() {
  window.currentMe = null;
  isStaff = false;
  adminPanel.hidden = true;
  loginBox.hidden = false;
  userBox.hidden = true;
  dashboard.hidden = true;
  showRolePicker();
}

/* ---- Role panels -----------------------------------------------------------
   The start screen offers three panels (Student / Teacher / Administrator).
   Picking one reveals the sign-in form for that panel; after the credentials
   authenticate, /auth/me reports the account's real role and the login only
   completes when it belongs to the chosen panel - otherwise the user is told
   which panel to use instead. Roles come from the backend (MemberService
   assigns STUDENT / TEACHER from the member type; ADMIN and LIBRARIAN are
   staff), so this is a guide for the user, never a second password check. */
const PANELS = {
  student: { label: "Student", roles: ["STUDENT", "GENERAL", "MEMBER"] },
  teacher: { label: "Teacher", roles: ["TEACHER"] },
  admin: { label: "Administrator", roles: ["ADMIN", "LIBRARIAN"] }
};
let selectedPanel = null;
function panelForRole(role) {
  const name = String(role || "").toUpperCase();
  return Object.keys(PANELS).find(key => PANELS[key].roles.includes(name)) || null;
}
function showRolePicker() {
  selectedPanel = null;
  rolePicker.hidden = false;
  loginForm.hidden = true;
}
function selectPanel(key) {
  selectedPanel = key;
  rolePicker.hidden = true;
  loginForm.hidden = false;
  loginPanelTitle.textContent = PANELS[key].label + " sign in";
  authMessage.textContent = "Sign in with your " + PANELS[key].label.toLowerCase() + " account.";
  const email = loginForm.elements.email;
  if (email) email.focus();
}
roleCards.forEach(card => card.addEventListener("click", () => selectPanel(card.dataset.panel)));
changePanelButton.addEventListener("click", () => {
  loginForm.reset();
  authMessage.textContent = "Choose a panel above, then sign in with the account for that panel.";
  showRolePicker();
});
async function refreshAll() {
  const jobs = [loadBooks(input.value), loadDashboard(),
    window.loadPatronSection ? window.loadPatronSection() : Promise.resolve(),
    window.loadMemberPanels ? window.loadMemberPanels() : Promise.resolve(),
    window.loadStaffPanels ? window.loadStaffPanels() : Promise.resolve()];
  if (isStaff) {
    jobs.push(loadOptions("/categories", "categoryId", "Choose category"),
      loadOptions("/publishers", "publisherId", "No publisher"), loadAuthors());
  }
  await Promise.allSettled(jobs);
}
loginForm.addEventListener("submit", async event => {
  event.preventDefault();
  const data = new FormData(loginForm);
  const email = data.get("email").trim();
  const token = btoa(email + ":" + data.get("password"));
  authMessage.textContent = "Signing in…";
  try {
    const response = await fetch(API_BASE + "/auth/me", {
      headers: { "Authorization": "Basic " + token }
    });
    if (!response.ok) throw new Error("Invalid email or password");
    const me = await response.json();
    const actualPanel = panelForRole(me.role);
    if (selectedPanel && actualPanel !== selectedPanel) {
      throw new Error(actualPanel
        ? "This account belongs to the " + PANELS[actualPanel].label
          + " panel, not " + PANELS[selectedPanel].label
          + ". Go back and choose the " + PANELS[actualPanel].label + " panel."
        : "This account's role (" + me.role + ") has no sign-in panel.");
    }
    sessionStorage.setItem("limsAuth", token);
    loginForm.reset();
    showLoggedIn(me);
    await refreshAll();
  } catch (error) {
    sessionStorage.removeItem("limsAuth");
    authMessage.textContent = "Login failed: " + error.message;
  }
});
logoutButton.addEventListener("click", async () => {
  sessionStorage.removeItem("limsAuth");
  showLoggedOut();
  await refreshAll();
});
form.addEventListener("submit", event => {
  event.preventDefault();
  loadBooks(input.value);
});
bookForm.addEventListener("submit", async event => {
  event.preventDefault();
  formMessage.textContent = "Saving book…";
  const data = new FormData(bookForm);
  const payload = {
    isbn: data.get("isbn").trim(),
    title: data.get("title").trim(),
    edition: data.get("edition").trim() || null,
    publicationYear: data.get("publicationYear") ? Number(data.get("publicationYear")) : null,
    categoryId: Number(data.get("categoryId")),
    publisherId: data.get("publisherId") ? Number(data.get("publisherId")) : null,
    authorIds: Array.from(selectedAuthorIds),
    coverImageUrl: data.get("coverImageUrl").trim() || null
  };
  try {
    await api("/books", { method: "POST", body: JSON.stringify(payload) });
    bookForm.reset();
    selectedAuthorIds.clear();
    authorSearch.value = "";
    renderAuthorList();
    updateAuthorStatus();
    formMessage.textContent = "Book added successfully.";
    await loadBooks(input.value);
  } catch (error) { formMessage.textContent = "Could not save book: " + error.message; }
});
/* ---- Email-code registration and password reset (Phase 2 endpoints) ------
   Both flows are two steps in one form: request a code, then submit it.
   The request endpoints answer generically, so the step-2 fields are shown
   whenever the request did not fail outright - the code itself is the
   proof, checked by the verify/reset call. */
const registerForm = document.getElementById("register-form");
const forgotForm = document.getElementById("forgot-form");
function showAuthForm(which) {
  loginForm.hidden = which !== "login";
  registerForm.hidden = which !== "register";
  forgotForm.hidden = which !== "forgot";
  rolePicker.hidden = true;
  if (which === "login") showRolePicker();
}
document.getElementById("show-register").addEventListener("click", () => { showAuthForm("register"); authMessage.textContent = ""; });
document.getElementById("show-forgot").addEventListener("click", () => { showAuthForm("forgot"); authMessage.textContent = ""; });
document.getElementById("register-back").addEventListener("click", () => showAuthForm("login"));
document.getElementById("forgot-back").addEventListener("click", () => showAuthForm("login"));
async function requestCode(form, path, stepId) {
  const email = new FormData(form).get("email").trim();
  authMessage.textContent = "Sending code…";
  try {
    await api(path, { method: "POST", body: JSON.stringify({ email }) });
    document.getElementById(stepId).hidden = false;
    authMessage.textContent = "If the address can use this, a 6-digit code is on its way. In local development without mail settings, the code is printed in the backend console.";
  } catch (error) {
    authMessage.textContent = "Could not send a code: " + error.message;
  }
}
document.getElementById("register-send-code").addEventListener("click", () => requestCode(registerForm, "/auth/register/request-code", "register-step2"));
document.getElementById("forgot-send-code").addEventListener("click", () => requestCode(forgotForm, "/auth/forgot-password/request-code", "forgot-step2"));
registerForm.addEventListener("submit", async event => {
  event.preventDefault();
  const data = new FormData(registerForm);
  authMessage.textContent = "Creating account…";
  try {
    await api("/auth/register/verify", { method: "POST", body: JSON.stringify({
      email: data.get("email").trim(), code: data.get("code").trim(),
      fullName: data.get("fullName").trim(), phone: data.get("phone").trim() || null,
      password: data.get("password")
    }) });
    registerForm.reset();
    document.getElementById("register-step2").hidden = true;
    showAuthForm("login");
    authMessage.textContent = "Account created. Choose your panel and sign in.";
  } catch (error) {
    authMessage.textContent = "Registration failed: " + error.message;
  }
});
forgotForm.addEventListener("submit", async event => {
  event.preventDefault();
  const data = new FormData(forgotForm);
  authMessage.textContent = "Resetting password…";
  try {
    await api("/auth/forgot-password/reset", { method: "POST", body: JSON.stringify({
      email: data.get("email").trim(), code: data.get("code").trim(),
      newPassword: data.get("newPassword")
    }) });
    forgotForm.reset();
    document.getElementById("forgot-step2").hidden = true;
    showAuthForm("login");
    authMessage.textContent = "Password reset. Sign in with the new password.";
  } catch (error) {
    authMessage.textContent = "Reset failed: " + error.message;
  }
});

(async function init() {
  if (authToken()) {
    try {
      const me = await api("/auth/me");
      showLoggedIn(me);
    } catch (error) {
      sessionStorage.removeItem("limsAuth");
      showLoggedOut();
    }
  }
  await refreshAll();
})();
