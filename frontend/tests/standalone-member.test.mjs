import test from "node:test";
import assert from "node:assert/strict";
import { setupDom, waitFor, basic, staffRoutes } from "./harness.mjs";

test("standalone create member: TEACHER payload, no student link, list refresh, duplicate popup", async () => {
  const posts = [];
  let members = [
    { memberId: 4, fullName: "Ahammad Shan", email: "c251035@ugrad.iiuc.ac.bd",
      memberType: "STUDENT", status: "ACTIVE", activeBorrowings: 0 }
  ];
  const handler = staffRoutes({
    "/member-types": () => ({ body: [
      { name: "STUDENT" }, { name: "TEACHER" },
      { name: "GENERAL" }, { name: "ADMIN_STAFF" } ] }),
    "/members": (path, init) => {
      if (init.method === "POST") {
        const payload = JSON.parse(init.body);
        posts.push(payload);
        if (members.some(m => m.email === payload.email)) {
          return { status: 409, body: { code: "ACCOUNT_EXISTS",
            detail: "An account already exists for this email" } };
        }
        const created = { memberId: 99, fullName: payload.fullName,
          email: payload.email, memberType: payload.memberTypeName,
          status: "ACTIVE", activeBorrowings: 0 };
        members = [...members, created];
        return { status: 201, body: created };
      }
      return { body: members };
    }
  });
  const { document, window, calls } = setupDom({
    handler, token: basic("librarian@iiuc.test", "secret123") });
  await import("../js/main.js");
  await waitFor(() => document.getElementById("user-box").hidden === false,
    "staff session");

  // Members route: standalone form + accounts list, directory hidden
  window.location.hash = "#/members";
  await waitFor(() => document.getElementById("member-accounts").hidden === false,
    "member accounts section");
  assert.equal(document.getElementById("patron-directory").hidden, true);
  assert.equal(document.getElementById("patron-title").textContent, "Members");
  await waitFor(() => document.getElementById("member-accounts-body")
    .children.length === 1, "existing member row");

  const form = document.getElementById("standalone-member-form");
  const types = [...form.elements.memberTypeName.options].map(o => o.value);
  assert.deepEqual(types, ["TEACHER", "GENERAL", "STUDENT"]);
  assert.equal(form.elements.memberTypeName.value, "TEACHER");
  assert.equal(form.elements.password.minLength, 8);

  form.elements.fullName.value = "TEST Teacher";
  form.elements.email.value = "teacher.test@example.com";
  form.elements.phone.value = "";
  form.elements.password.value = "teachpass1";
  form.requestSubmit();
  await waitFor(() => posts.length === 1, "create member POST");
  assert.deepEqual(posts[0], {
    fullName: "TEST Teacher", email: "teacher.test@example.com",
    password: "teachpass1", phone: null, memberTypeName: "TEACHER" });
  assert.equal(calls.some(c => c.path.includes("link-member")), false,
    "standalone create must not link any student record");
  await waitFor(() => document.getElementById("member-accounts-body")
    .children.length === 2, "new member in list");
  assert.match(document.getElementById("standalone-member-message").textContent,
    /Member created: TEST Teacher \(TEACHER, Member #99\)/);
  assert.equal(form.elements.email.value, "", "form resets after create");

  // Duplicate email: existing-account popup, no link button offered
  form.elements.fullName.value = "TEST Teacher";
  form.elements.email.value = "teacher.test@example.com";
  form.elements.password.value = "teachpass1";
  form.requestSubmit();
  await waitFor(() => posts.length === 2, "duplicate POST");
  await waitFor(() => document.getElementById("member-exists-dialog")
    .hasAttribute("open"), "account exists popup");
  assert.match(document.getElementById("member-exists-message").textContent,
    /Account already exists for teacher\.test@example\.com/);
  assert.equal(document.getElementById("member-exists-link").hidden, true);
  document.getElementById("member-exists-close").click();

  // Students route: directory back, accounts hidden
  window.location.hash = "#/students";
  await waitFor(() => document.getElementById("patron-directory").hidden === false,
    "directory on students route");
  assert.equal(document.getElementById("member-accounts").hidden, true);
  assert.equal(document.getElementById("patron-title").textContent,
    "Student directory & departments");

  // Teacher sign-in tab placeholder
  document.querySelector('.auth-tab[data-panel="teacher"]').click();
  assert.equal(document.getElementById("login-form").elements.email.placeholder,
    "name@iiuc.ac.bd");
});
