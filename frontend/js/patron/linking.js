/* Link a directory record to an existing member, create a member and link it,
   or unlink. A directory record is not a login account: members are created via
   the member API (staff set the first password) and then linked. */
import { api } from "../api.js";
import { on } from "../events.js";
import { $, closeDialog, confirmAction, openDialog, scrollToNode, setText, showToast, withBusy } from "../ui.js";
import { patronChanged, showPatronMessage } from "./shared.js";

const FALLBACK_MEMBER_TYPES = ["STUDENT", "TEACHER", "GENERAL", "ADMIN_STAFF"];
let linking = null;
let creatingFor = null;

function openLinkPanel(student) {
  linking = student;
  setText($("link-text"), "Link " + student.fullName + " (" + student.studentId + ") to an existing member ID:");
  $("link-member-id").value = "";
  $("link-panel").hidden = false;
  $("member-panel").hidden = true;
  scrollToNode($("link-panel"));
  $("link-member-id").focus();
}

async function confirmLink() {
  if (!linking || !$("link-member-id").value) return;
  const memberId = Number($("link-member-id").value);
  try {
    await api("/students/" + linking.id + "/link-member", { method: "POST", body: JSON.stringify({ memberId }) });
    showPatronMessage("Linked " + linking.studentId + " to member " + memberId + ".");
    $("link-panel").hidden = true;
    linking = null;
    patronChanged({ students: "page", analytics: true });
  } catch (error) { showPatronMessage("Link failed: " + error.message); }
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
  const select = $("member-form").elements.memberTypeName;
  select.replaceChildren();
  try {
    const rows = await api("/member-types");
    rows.forEach(row => { const name = row.name || row.typeName; select.add(new Option(name, name)); });
  } catch (_) {
    FALLBACK_MEMBER_TYPES.forEach(name => select.add(new Option(name, name)));
  }
}

export function initLinking() {
  $("link-confirm").addEventListener("click", confirmLink);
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
