/* Test harness: loads index.html into jsdom, installs browser globals and a mock
   fetch, then imports the real ES modules. Each *.test.mjs file runs in its own
   Node process (node --test), so module state never leaks between scenarios. */
import { JSDOM } from "jsdom";
import { readFileSync } from "node:fs";

export function setupDom({ handler, token = null }) {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const dom = new JSDOM(html, { url: "http://127.0.0.1:5500/", pretendToBeVisual: true });
  const w = dom.window;
  Object.assign(globalThis, {
    window: w, document: w.document, sessionStorage: w.sessionStorage,
    localStorage: w.localStorage, location: w.location,
    Option: w.Option, FormData: w.FormData, HTMLElement: w.HTMLElement
  });
  w.confirm = () => true;
  if (token) w.sessionStorage.setItem("limsAuth", token);

  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const path = String(url).replace("http://localhost:8080/api", "");
    const headers = init.headers || {};
    calls.push({ path, method: init.method || "GET", authorization: headers.Authorization || null });
    const result = await handler(path, { method: init.method || "GET", headers, body: init.body });
    return new Response(result.body === undefined ? null : JSON.stringify(result.body), {
      status: result.status ?? 200, headers: { "Content-Type": "application/json" }
    });
  };
  return { dom, document: w.document, window: w, calls };
}

export async function waitFor(check, label = "condition", timeoutMs = 3000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try { if (check()) return; } catch (_) { /* not ready yet */ }
    await new Promise(resolve => setTimeout(resolve, 15));
  }
  throw new Error("Timed out waiting for " + label);
}

export const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
export const basic = (email, password) => "Basic " + Buffer.from(email + ":" + password, "utf8").toString("base64");

export function fillAndSubmitLogin(document, email, password) {
  const form = document.getElementById("login-form");
  form.elements.email.readOnly = false;
  form.elements.password.readOnly = false;
  form.elements.email.value = email;
  form.elements.password.value = password;
  form.requestSubmit();
}

/* Phase 4b sign-in lives in a <dialog>: open it and pick a panel tab. */
export function openSignIn(document, panel = "student") {
  document.getElementById("sign-in-button").click();
  document.querySelector('.auth-tab[data-panel="' + panel + '"]').click();
}

export const dialogOpen = document => document.getElementById("auth-dialog").hasAttribute("open");
export const viewShown = (document, id) => {
  const node = document.getElementById(id);
  return node && !node.hidden && !node.classList.contains("view-off");
};

export const STAFF_ME = { fullName: "Lina Librarian", email: "librarian@iiuc.test", role: "LIBRARIAN" };
export const STUDENT_ME = { fullName: "Sam Student", email: "sam@iiuc.test", role: "STUDENT" };

export function makeBooks(n, extra = []) {
  const books = Array.from({ length: n }, (_, i) => ({
    id: i + 1, title: "Book " + (i + 1), isbn: "ISBN-" + (i + 1), publicationYear: 2000 + (i % 20),
    categoryName: "Science", authors: [{ id: 1, name: "A. Author" }]
  }));
  return [...extra, ...books];
}

/* Routes every endpoint a staff session touches. `overrides` can replace any path. */
export function staffRoutes(overrides = {}) {
  const students = {
    number: 0, totalPages: 1, totalElements: 2, first: true, last: true,
    content: [
      { id: 1, studentId: "DEMO-C233001", fullName: "Ariful Islam", departmentId: 1, departmentCode: "CSE", enrollmentStatus: "ENROLLED", memberId: null },
      { id: 2, studentId: "DEMO-C233002", fullName: "Tanvir Ahmed", departmentId: 1, departmentCode: "CSE", enrollmentStatus: "ENROLLED", memberId: 7 }
    ]
  };
  const routes = {
    "/auth/me": () => ({ body: STAFF_ME }),
    "/books": () => ({ body: makeBooks(30, [{ id: 99, title: "<img src=x onerror=alert(1)>", isbn: "X", categoryName: "<b>bold</b>", authors: [] }]) }),
    "/dashboard/stats": () => ({ body: { totalBooks: 31, totalCopies: 50, availableCopies: 40 } }),
    "/categories": () => ({ body: [{ id: 1, name: "Science" }] }),
    "/public/books": () => ({ body: makeBooks(30) }),
    "/public/categories": () => ({ body: [{ category_id: 1, category_name: "Science" }] }),
    "/public/publishers": () => ({ body: [{ publisher_id: 1, publisher_name: "IIUC Press" }] }),
    "/publishers": () => ({ body: [{ id: 1, name: "IIUC Press" }] }),
    "/authors": () => ({ body: [{ id: 1, name: "A. Author" }, { id: 2, name: "B. Writer" }] }),
    "/dashboard/departments": () => ({ body: { totalStudents: 2, linkedStudents: 1, unlinkedStudents: 1, activeDepartments: 1, totalDepartments: 1,
      departments: [{ code: "CSE", name: "Computer Science", totalStudents: 2, linkedStudents: 1, unlinkedStudents: 1, byEnrollmentStatus: { ENROLLED: 2 } }] } }),
    "/departments": () => ({ body: [{ id: 1, code: "CSE", name: "Computer Science", description: null, studentCount: 2, status: "ACTIVE" }] }),
    "/students": () => ({ body: students }),
    "/imports/students/batches": () => ({ body: [] }),
    "/member-types": () => ({ status: 404, body: { detail: "Not found" } }),
    "/borrowings": () => ({ body: [] }),
    "/borrowings/returned": () => ({ body: [] }),
    "/fines": () => ({ body: [] }),
    "/reports/student": () => ({ body: [] }),
    "/reports/student/my": () => ({ body: [] }),
    "/reports/types": () => ({ body: { types: ["inventory", "borrowing-history", "overdue", "member-activity", "fine-collection", "most-borrowed", "reservations"] } }),
    ...overrides
  };
  return (path, init) => {
    const pathOnly = path.split("?")[0];
    const route = routes[pathOnly];
    if (!route) return { status: 404, body: { detail: "No route " + path } };
    return route(path, init);
  };
}
