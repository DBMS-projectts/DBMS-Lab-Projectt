/* Standalone member accounts (staff only): create a TEACHER / GENERAL /
   STUDENT login that is NOT linked to any student-directory record, and
   list/search the member accounts. Student records keep their own
   create-and-link flow in linking.js; this page never touches them. */
import { api } from "../api.js?v=20261218-refreshswr";
import { $, actionButton, confirmAction, el, openDialog, orDash, setText, showToast, withBusy } from "../ui.js";
import { patronChanged, showPatronMessage } from "./shared.js";

let memberAccounts = null; // cached GET /members list

/* #/members and #/students share the patron section: Members shows the
   member accounts, Students keeps the directory/departments. */
export function applyPatronRoute() {
  const membersRoute = window.location.hash.startsWith("#/members");
  const accounts = $("member-accounts");
  const directory = $("patron-directory");
  if (accounts) accounts.hidden = !membersRoute;
  if (directory) directory.hidden = membersRoute;
  setText($("patron-title"), membersRoute
    ? "Members" : "Student directory & departments");
  setText($("patron-subtitle"), membersRoute
    ? "Create teacher, general or student member accounts and search existing members."
    : "Manage departments, student records and member links.");
  return membersRoute;
}

function renderMembers() {
  const body = $("member-accounts-body");
  const wrap = $("member-accounts-table-wrap");
  const empty = $("member-accounts-empty");
  if (!body) return;
  body.replaceChildren();
  if (!memberAccounts) {
    if (wrap) wrap.hidden = true;
    if (empty) { empty.hidden = false; setText(empty, "Loading members…"); }
    return;
  }
  const q = ($("member-accounts-search")?.value || "").trim().toLowerCase();
  const rows = memberAccounts.filter(member => !q
    || [member.fullName, member.email, member.memberType, member.status,
        "member #" + member.memberId, String(member.memberId)]
      .some(value => String(value || "").toLowerCase().includes(q)));
  rows.forEach(member => {
    const tr = el("tr");
    ["#" + member.memberId, member.fullName, member.email, member.memberType,
     member.status, String(member.activeBorrowings ?? 0)]
      .forEach(value => tr.append(el("td", null, orDash(value))));
    const actions = el("td");
    const active = member.status === "ACTIVE";
    actions.append(actionButton(active ? "Deactivate" : "Reactivate",
      () => memberLifecycle(member, active ? "deactivate" : "reactivate")));
    const del = actionButton("Delete",
      () => memberLifecycle(member, "delete"));
    del.classList.add("btn-danger");
    actions.append(del);
    tr.append(actions);
    body.append(tr);
  });
  if (wrap) wrap.hidden = rows.length === 0;
  if (empty) {
    empty.hidden = rows.length !== 0;
    setText(empty, memberAccounts.length
      ? "No members match this search." : "No member accounts yet.");
  }
}

/* Deactivate (login blocked, history kept) / Reactivate / Delete
   (permanent, backend allows only with zero history records). */
async function memberLifecycle(member, action) {
  const who = member.fullName + " (" + member.email + ", "
    + member.memberType + ", Member #" + member.memberId + ")";
  const prompts = {
    deactivate: "Deactivate " + who + "? Their login will be blocked; "
      + "history is kept and you can reactivate later.",
    reactivate: "Reactivate " + who + "? Their login will work again.",
    delete: "Permanently delete " + who + "? This cannot be undone. "
      + "Members with any loan/request/report history cannot be deleted."
  };
  if (!await confirmAction(prompts[action],
      action === "reactivate" ? "primary" : "danger")) return;
  try {
    if (action === "deactivate") {
      await api("/members/" + member.memberId, { method: "DELETE" });
    } else if (action === "delete") {
      await api("/members/" + member.memberId + "/permanent",
        { method: "DELETE" });
    } else {
      await api("/members/" + member.memberId, {
        method: "PUT",
        body: JSON.stringify({ memberTypeName: member.memberType,
          expiryDate: member.expiryDate || null, status: "ACTIVE" })
      });
    }
    const done = { deactivate: "Member deactivated: ",
      reactivate: "Member reactivated: ",
      delete: "Member deleted: " }[action] + who + ".";
    setText($("standalone-member-message"), done);
    showToast(done);
    await loadMembers();
    patronChanged({ analytics: true });
  } catch (error) {
    const failed = "Could not " + action + " member: " + error.message;
    setText($("standalone-member-message"), failed);
    showPatronMessage(failed);
  }
}

export async function loadMembers() {
  renderMembers();
  try {
    memberAccounts = await api("/members");
  } catch (error) {
    memberAccounts = [];
    setText($("standalone-member-message"),
      "Could not load members: " + error.message);
  }
  renderMembers();
}

async function submitStandaloneMember(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const data = new FormData(form);
  const payload = {
    fullName: String(data.get("fullName")).trim(),
    email: String(data.get("email")).trim(),
    password: String(data.get("password")),
    phone: String(data.get("phone")).trim() || null,
    memberTypeName: data.get("memberTypeName")
  };
  if (payload.password.length < 8) {
    setText($("standalone-member-message"),
      "Password must be at least 8 characters.");
    return;
  }
  await withBusy(form, async () => {
    try {
      /* No student record is involved: POST /members alone creates the
         login + membership (TEACHER type gets the TEACHER role, so the
         Teacher sign-in tab works even for a non-IIUC email). */
      const member = await api("/members",
        { method: "POST", body: JSON.stringify(payload) });
      const done = "Member created: " + member.fullName + " ("
        + member.memberType + ", Member #" + member.memberId + ").";
      setText($("standalone-member-message"), done);
      showToast(done);
      form.reset();
      form.elements.memberTypeName.value = "TEACHER";
      await loadMembers();
      patronChanged({ analytics: true });
    } catch (error) {
      if (error.code === "ACCOUNT_EXISTS") {
        setText($("standalone-member-message"),
          "Create member failed: " + error.message);
        $("member-exists-link").hidden = true;
        setText($("member-exists-message"),
          "Account already exists for " + payload.email
          + ". Sign in with that account, or use a different email.");
        openDialog($("member-exists-dialog"));
      } else {
        setText($("standalone-member-message"),
          "Create member failed: " + error.message);
        showPatronMessage("Create member failed: " + error.message);
      }
    }
  });
}

export function initMembers() {
  $("standalone-member-form")
    ?.addEventListener("submit", submitStandaloneMember);
  $("member-accounts-search")?.addEventListener("input", renderMembers);
  window.addEventListener("hashchange", () => {
    if (applyPatronRoute()) loadMembers();
  });
  applyPatronRoute();
}
