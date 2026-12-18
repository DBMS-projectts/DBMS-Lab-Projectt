/* Link a directory record to an existing member, create a member and link it,
   or unlink. A directory record is not a login account: members are created via
   the member API (staff set the first password) and then linked. */
import { api } from "../api.js?v=20261218-refreshswr";
import { on } from "../events.js";
import { $, closeDialog, confirmAction, el, openDialog, scrollToNode, setText, showToast, withBusy } from "../ui.js";
import { patronChanged, showPatronMessage } from "./shared.js";

const FALLBACK_MEMBER_TYPES = ["STUDENT", "TEACHER", "GENERAL", "ADMIN_STAFF"];
let linking = null;
let creatingFor = null;
let linkMembers = null; // cached GET /members list for the picker
let selectedMember = null;

function setLinkError(message) {
  const node = $("link-error");
  node.hidden = !message;
  setText(node, message || "");
}

function memberLabel(member) {
  return member.fullName + " — " + (member.email || "no email")
    + " · Member #" + member.memberId
    + " · " + (member.memberType || "") + " · " + (member.status || "");
}

function selectMember(member) {
  selectedMember = member;
  $("link-member-id").value = member ? member.memberId : "";
  setText($("link-member-selected"), member ? "Selected: " + memberLabel(member) : "");
  setLinkError("");
  renderLinkResults();
}

function renderLinkResults() {
  const box = $("link-member-results");
  box.replaceChildren();
  if (!linkMembers) { box.append(el("p", "empty-line", "Loading members…")); return; }
  const q = $("link-member-search").value.trim().toLowerCase().replace(/\s+/g, "");
  const matches = linkMembers.filter(member => !q
    || [member.fullName, member.email, member.studentId,
        "member #" + member.memberId, String(member.memberId)]
      .some(value => String(value || "").toLowerCase().replace(/\s+/g, "").includes(q)))
    .slice(0, 8);
  if (!matches.length) {
    /* A student record is not a member account. When nobody matches, the
       account simply does not exist yet - offer to create it (prefilled
       from the student record) and link it in one flow, instead of leaving
       staff to guess an internal Member # from the student ID. */
    box.append(el("p", "empty-line",
      "No member account matches yet - this student probably has no library"
      + " member account. Create one and link it:"));
    if (linking) {
      const create = el("button", "btn btn-sm link-create-member",
        "Create member & link for " + linking.fullName);
      create.type = "button";
      create.addEventListener("click", () => openMemberPanel(linking));
      box.append(create);
    }
    return;
  }
  matches.forEach(member => {
    const button = el("button", "btn btn-secondary btn-sm link-member-option", memberLabel(member));
    button.type = "button";
    button.setAttribute("role", "option");
    button.setAttribute("aria-selected", String(selectedMember?.memberId === member.memberId));
    button.addEventListener("click", () => selectMember(member));
    box.append(button);
  });
}

function exactMemberMatch() {
  if (!linking || !linkMembers) return null;
  const email = String(linking.email || "").trim().toLowerCase();
  const studentId = String(linking.studentId || "").trim().toLowerCase();
  const matches = linkMembers.filter(member =>
    (email && String(member.email || "").trim().toLowerCase() === email)
    || (studentId && String(member.studentId || "").trim().toLowerCase() === studentId));
  return matches.length === 1 ? matches[0] : null;
}

async function loadLinkMembers() {
  renderLinkResults();
  try {
    linkMembers = await api("/members");
    /* Relink case: after unlinking, the same member account still exists.
       The panel prefills the student email, so the account shows in search
       but was not selected - pressing Link then failed as if nothing was
       chosen. Auto-select the single exact email/student-ID match. */
    const exact = exactMemberMatch();
    if (exact && !selectedMember) selectMember(exact);
  } catch (error) {
    linkMembers = [];
    setLinkError("Could not load members: " + error.message
      + " You can still enter the Member # manually below.");
  }
  renderLinkResults();
}

function openLinkPanel(student) {
  linking = student;
  selectedMember = null;
  setText($("link-text"), "Link " + student.fullName + " (" + student.studentId
    + ") to an existing member — search and select:");
  $("link-member-id").value = "";
  /* Prefill with the student email/ID so the matching account is on top. */
  $("link-member-search").value = student.email || student.studentId || "";
  setText($("link-member-selected"), "");
  setLinkError("");
  $("link-panel").hidden = false;
  $("member-panel").hidden = true;
  scrollToNode($("link-panel"));
  $("link-member-search").focus();
  loadLinkMembers();
}

async function confirmLink() {
  if (!linking) return;
  let raw = $("link-member-id").value.trim();
  if (!raw) {
    const exact = exactMemberMatch();
    if (exact) { selectMember(exact); raw = String(exact.memberId); }
  }
  const memberId = Number(raw);
  if (!raw || !Number.isInteger(memberId) || memberId <= 0) {
    setLinkError("Select a member from the search results first"
      + " (Member # is the small internal number, not the student ID).");
    return;
  }
  /* Catch the common mix-up before calling the API: typing the numeric part
     of the student ID (e.g. 253925 from A253925) as the Member #. Member #
     values are the small internal numbers shown in the search results. */
  const studentDigits = String(linking.studentId || "").replace(/\D/g, "");
  if (linkMembers && linkMembers.length
      && !linkMembers.some(member => Number(member.memberId) === memberId)) {
    setLinkError("Member #" + memberId + " does not exist."
      + (raw === studentDigits
        ? " " + raw + " is part of the student ID " + linking.studentId
          + ", not a Member #."
        : "")
      + " Member # is the small internal number shown in the search results"
      + " (e.g. Member #12). If no account matches above, use"
      + " \u201cCreate member & link\u201d instead.");
    return;
  }
  setLinkError("");
  try {
    await api("/students/" + linking.id + "/link-member", { method: "POST", body: JSON.stringify({ memberId }) });
    showPatronMessage("Linked " + linking.studentId + " to member #" + memberId + ".");
    $("link-panel").hidden = true;
    linking = null;
    selectedMember = null;
    patronChanged({ students: "page", analytics: true });
  } catch (error) {
    setLinkError("Link failed: " + error.message);
    showPatronMessage("Link failed: " + error.message);
    if (error.code === "ALREADY_LINKED" || error.code === "MEMBER_ALREADY_LINKED") {
      showAlreadyLinkedPopup(error.message);
    }
  }
}

async function unlink(student) {
  if (!await confirmAction("Unlink " + student.studentId + " from member " + student.memberId + "?")) return;
  try {
    await api("/students/" + student.id + "/link-member", { method: "DELETE" });
    showToast("Unlinked " + student.studentId + ".");
    showPatronMessage("Unlinked " + student.studentId + ".");
    patronChanged({ students: "page", analytics: true });
  } catch (error) { showPatronMessage("Unlink failed: " + error.message); }
}

function openMemberPanel(student) {
  creatingFor = student;
  const f = $("member-form").elements;
  f.fullName.value = student.fullName;
  f.email.value = student.email || "";
  f.phone.value = student.phone || "";
  f.password.value = "";
  if (f.memberTypeName) f.memberTypeName.value = "STUDENT";
  setText($("member-panel-title"), "Create member for " + student.fullName + " (" + student.studentId + ")");
  $("member-panel").hidden = false;
  $("link-panel").hidden = true;
  scrollToNode($("member-panel"));
}

/* Popup (not just an inline line) when the email already has an account:
   creating again can never work, linking the existing account can. */
function showAccountExistsPopup(student, email) {
  $("member-exists-link").hidden = false;
  setText($("member-exists-message"),
    "Account already exists for " + email + ". Use Link member to connect "
    + "the existing account to " + student.fullName + " (" + student.studentId + ") instead.");
  openDialog($("member-exists-dialog"));
}

function showAlreadyLinkedPopup(message) {
  setText($("member-exists-message"), message);
  $("member-exists-link").hidden = true;
  openDialog($("member-exists-dialog"));
}

async function submitMember(event) {
  event.preventDefault();
  if (!creatingFor) return;
  const form = event.currentTarget;
  const data = new FormData(form);
  const payload = {
    fullName: String(data.get("fullName")).trim(),
    email: String(data.get("email")).trim(),
    password: String(data.get("password")),
    phone: String(data.get("phone")).trim() || null,
    memberTypeName: data.get("memberTypeName")
  };
  await withBusy(form, async () => {
    try {
      const member = await api("/members", { method: "POST", body: JSON.stringify(payload) });
      await api("/students/" + creatingFor.id + "/link-member", { method: "POST", body: JSON.stringify({ memberId: member.memberId ?? member.id }) });
      showPatronMessage("Member created and linked for " + creatingFor.studentId + ".");
      form.reset();
      $("member-panel").hidden = true;
      creatingFor = null;
      patronChanged({ students: "page", analytics: true });
    } catch (error) {
      if (error.code === "ACCOUNT_EXISTS") {
        showPatronMessage("Create member failed: " + error.message);
        showAccountExistsPopup(creatingFor, payload.email);
      } else if (error.code === "ALREADY_LINKED" || error.code === "MEMBER_ALREADY_LINKED") {
        showPatronMessage("Create member failed: " + error.message);
        showAlreadyLinkedPopup(error.message);
      } else {
        showPatronMessage("Create member failed: " + error.message);
      }
    }
  });
}

export async function loadMemberTypes() {
  let names = FALLBACK_MEMBER_TYPES;
  try {
    const rows = await api("/member-types");
    const fetched = rows.map(row => row.name || row.typeName).filter(Boolean);
    if (fetched.length) names = fetched;
  } catch (_) { /* fallback list above */ }
  const select = $("member-form").elements.memberTypeName;
  select.replaceChildren();
  names.forEach(name => select.add(new Option(name, name)));
  /* Standalone create (Members page): login member types only, TEACHER
     preselected - staff accounts are not created from this form. */
  const standalone = $("standalone-member-form")?.elements.memberTypeName;
  if (standalone) {
    standalone.replaceChildren();
    ["TEACHER", "GENERAL", "STUDENT"]
      .filter(name => names.includes(name))
      .forEach(name => standalone.add(new Option(name, name)));
    standalone.value = "TEACHER";
  }
}

export function initLinking() {
  $("link-confirm").addEventListener("click", confirmLink);
  $("link-member-search").addEventListener("input", renderLinkResults);
  $("link-member-id").addEventListener("input", () => {
    selectedMember = null;
    setText($("link-member-selected"), "");
  });
  $("link-cancel").addEventListener("click", () => { $("link-panel").hidden = true; linking = null; });
  $("member-cancel").addEventListener("click", () => { $("member-panel").hidden = true; creatingFor = null; });
  $("member-form").addEventListener("submit", submitMember);
  $("member-exists-close").addEventListener("click", () => closeDialog($("member-exists-dialog")));
  $("member-exists-link").addEventListener("click", () => {
    closeDialog($("member-exists-dialog"));
    if (creatingFor) openLinkPanel(creatingFor);
  });
  on("patron:link-request", openLinkPanel);
  on("patron:unlink-request", unlink);
  on("patron:create-member-request", openMemberPanel);
}
