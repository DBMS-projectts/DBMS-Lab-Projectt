import test from "node:test";
import assert from "node:assert/strict";
import { setupDom, waitFor, sleep, basic, fillAndSubmitLogin, openSignIn, dialogOpen, viewShown, staffRoutes } from "./harness.mjs";

const PASSWORD = "পাসওয়ার্ড১২৩";   // non-Latin-1: plain btoa() would throw

test("staff: dialog login, circulation landing, safe rendering, paging, sorting, debounce, logout", async () => {
  const { document, window, calls } = setupDom({ handler: staffRoutes() });
  await import("../js/main.js");
  await waitFor(() => document.getElementById("sign-in-button").hidden === false && calls.length > 0, "start screen");

  openSignIn(document, "admin");
  assert.equal(dialogOpen(document), true, "sign-in button opens the dialog");
  assert.equal(document.getElementById("login-form").hidden, false);
  fillAndSubmitLogin(document, "librarian@iiuc.test", PASSWORD);
  await waitFor(() => document.getElementById("user-box").hidden === false, "signed-in state");
  assert.equal(dialogOpen(document), false, "dialog closes after login");

  // credentials are sent as UTF-8 Basic auth
  const expected = basic("librarian@iiuc.test", PASSWORD);
  const loginProbe = calls.find(c => c.path === "/auth/me" && c.authorization === expected);
  assert.ok(loginProbe, "login must send UTF-8 encoded Basic credentials");
  assert.equal(document.getElementById("current-role").textContent, "LIBRARIAN");

  // staff land on the circulation route: desk + dashboard shown, patron not
  await waitFor(() => window.location.hash === "#/circulation", "circulation landing route");
  assert.equal(viewShown(document, "circulation"), true);
  assert.equal(viewShown(document, "view-desk"), true);
  assert.equal(viewShown(document, "dashboard"), true);
  assert.equal(document.getElementById("patron").classList.contains("view-off"), true, "only one view at a time");

  // staff areas load in the background regardless of the active route
  await waitFor(() => document.getElementById("stat-grid").children.length === 12, "dashboard stats");
  await waitFor(() => document.getElementById("student-table-body").children.length === 2, "student rows");
  assert.equal(document.getElementById("admin-panel").hidden, false);
  assert.equal(document.getElementById("patron").hidden, false);
  assert.ok(document.getElementById("member-form").elements.memberTypeName.options.length >= 4, "member-type fallback list");

  // router: the students route reveals the patron view only
  window.location.hash = "#/students";
  await waitFor(() => viewShown(document, "patron"), "patron view on students route");
  assert.equal(document.getElementById("circulation").classList.contains("view-off"), true);

  // catalogue: data is rendered as text, never as HTML
  window.location.hash = "#/catalogue";
  await waitFor(() => viewShown(document, "view-catalogue"), "catalogue view");
  await waitFor(() => document.querySelectorAll("#book-list .book").length === 24, "first 24 books");
  const firstTitle = document.querySelector("#book-list .book h3").textContent;
  assert.equal(firstTitle, "<img src=x onerror=alert(1)>");
  assert.equal(document.querySelectorAll("#book-list img").length, 0, "no element may be created from book data");
  assert.equal(document.querySelectorAll("#book-list .btn-danger").length, 24, "staff see delete buttons");

  // "Show more" reveals the remaining books
  const more = document.getElementById("catalogue-more");
  assert.equal(more.hidden, false);
  more.click();
  assert.equal(document.querySelectorAll("#book-list .book").length, 31);
  assert.equal(more.hidden, true);

  // sortable header: keyboard-reachable button, aria-sort follows state
  const nameSort = document.querySelector('[data-student-sort="fullName"]');
  assert.equal(nameSort.tagName, "BUTTON");
  nameSort.click();
  await waitFor(() => calls.some(c => c.path.includes("sort=fullName%2Casc")), "sort request");
  await waitFor(() => nameSort.closest("th").getAttribute("aria-sort") === "ascending", "aria-sort after reload");
  assert.equal(document.querySelector('[data-student-sort="studentId"]').closest("th").getAttribute("aria-sort"), "none");

  // department search is debounced: 3 quick keystrokes -> 1 request
  const before = calls.filter(c => c.path.startsWith("/departments?q=")).length;
  const search = document.getElementById("dept-search");
  for (const value of ["C", "CS", "CSE"]) {
    search.value = value;
    search.dispatchEvent(new window.Event("input", { bubbles: true }));
    await sleep(40);
  }
  await sleep(450);
  assert.equal(calls.filter(c => c.path.startsWith("/departments?q=")).length - before, 1, "one debounced request");

  // row actions: unlinked student gets Link/Create, linked student gets Unlink
  const rows = document.querySelectorAll("#student-table-body tr");
  const labels = row => [...row.querySelectorAll("button")].map(b => b.textContent);
  assert.deepEqual(labels(rows[0]), ["Edit", "Link member", "Create member"]);
  assert.deepEqual(labels(rows[1]), ["Edit", "Unlink"]);

  // logout clears the session, hides staff areas and restores the sign-in button
  document.getElementById("logout-button").click();
  await waitFor(() => document.getElementById("user-box").hidden === true, "signed-out state");
  assert.equal(window.sessionStorage.getItem("limsAuth"), null);
  assert.equal(document.getElementById("sign-in-button").hidden, false);
  for (const id of ["admin-panel", "patron", "dashboard"]) assert.equal(document.getElementById(id).hidden, true);
});
