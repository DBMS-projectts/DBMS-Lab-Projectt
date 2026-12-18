/* Book Requests: students/teachers request a new book and track it
   in My Book Requests; staff review everything in Book Request Management. Four
   distinct statuses, never combined: PENDING / APPROVED /
   REJECTED_BY_ADMIN / AUTO_REJECTED. Library problems and suggestions
   go to the single Problem Report flow; older ISSUE requests surface as historical Problem Reports, never here. */
import { api } from "./api.js?v=20261218-refreshswr";
import { state, isStaff } from "./state.js";
import { $, actionButton, confirmAction, el, setText, showAutoRejectPopup, showToast, withBusy } from "./ui.js";

export const REQUEST_STATUS_LABELS = {
  PENDING: "Waiting for admin review",
  APPROVED: "Approved",
  REJECTED_BY_ADMIN: "Rejected by Admin",
  AUTO_REJECTED: "Automatically Rejected — Community Guidelines"
};

const REJECT_PRESETS = [
  "Duplicate request", "Book already available",
  "Insufficient information", "Outside library scope",
  "Not feasible at this time", "Invalid request", "Other"
];

function formatWhen(value) {
  if (!value) return "–";
  const date = new Date(String(value).replace(" ", "T"));
  return Number.isNaN(date.getTime()) ? String(value)
    : date.toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric",
        hour: "2-digit", minute: "2-digit" });
}

function statusBadge(status) {
  const kind = {
    PENDING: "pending", APPROVED: "approved",
    REJECTED_BY_ADMIN: "rejected-admin", AUTO_REJECTED: "auto-rejected"
  }[status] || "pending";
  return el("span", "req-status req-status-" + kind,
    REQUEST_STATUS_LABELS[status] || status || "–");
}

function typeLabel() { return "New book request"; }

/* Detail + history timeline, shared by member and staff views. The API
   already strips internal notes / moderation metadata for members. */
async function renderDetail(container, request, staff) {
  container.replaceChildren();
  container.hidden = false;
  const head = el("div", "req-detail-head");
  head.append(el("h3", null, "#" + request.id + " · " + request.title),
    statusBadge(request.status));
  container.append(head);

  const facts = el("dl", "req-facts");
  const fact = (label, value) => {
    if (value == null || value === "") return;
    facts.append(el("dt", null, label), el("dd", null, String(value)));
  };
  fact("Type", typeLabel(request));
  if (staff) {
    fact("Requested by", (request.requesterName || "–")
      + " (" + (request.requesterEmail || "–") + " · "
      + (request.requesterRole || "–") + ")");
  }
  fact("Submitted", formatWhen(request.createdAt));
  if (request.type === "BOOK") {
    fact("Author", request.author);
    fact("ISBN", request.isbn);
    fact("Publisher", request.publisher);
    fact("Edition", request.edition);
    fact("Category", request.category);
    fact("Reason for the request", request.description);
    fact("Additional information", request.additionalInfo);
  } else {
    fact("Description", request.description);
  }
  if (request.decidedAt) fact("Decided", formatWhen(request.decidedAt));
  if (staff && request.decidedByName) fact("Decided by", request.decidedByName);
  if (staff && request.moderationCategory) {
    fact("Moderation category (staff only)", request.moderationCategory);
  }
  container.append(facts);

  if (request.rejectionReason || request.rejectionMessage) {
    const reason = el("p", "req-rejection-reason");
    reason.append(el("strong", null, "Rejection reason: "),
      document.createTextNode(request.rejectionReason || "Rejected"));
    container.append(reason);
    if (request.rejectionMessage
        && request.rejectionMessage !== request.rejectionReason) {
      const message = el("p", "req-rejection-message");
      message.append(el("strong", null, "Message: "),
        document.createTextNode(request.rejectionMessage));
      container.append(message);
    }
  }

  container.append(el("h4", null, "History"));
  const timeline = el("ol", "req-timeline");
  container.append(timeline);
  try {
    const events = await api("/requests/" + request.id + "/history");
    events.forEach(event => {
      const item = el("li", "req-timeline-item");
      const line = el("p", "req-timeline-line");
      line.append(statusBadge(event.newStatus),
        el("span", "req-timeline-when",
          " " + formatWhen(event.createdAt) + " · "
          + (staff && event.changedByName ? event.changedByName
            : event.actor || "Library team")));
      item.append(line);
      if (event.publicReason) {
        item.append(el("p", "req-timeline-reason", event.publicReason));
      }
      if (staff && event.internalNote) {
        item.append(el("p", "req-internal-note",
          "Internal note (staff only): " + event.internalNote));
      }
      timeline.append(item);
    });
    if (!events.length) timeline.append(el("li", null, "No history yet."));
  } catch (error) {
    timeline.append(el("li", null, "History could not be loaded: " + error.message));
  }
  container.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
}

/* ------------------------------------------------------------------ */
/* Student / teacher: submit + My Book Requests                             */
/* ------------------------------------------------------------------ */

let myRequestsSeq = 0;
let mySelectedId = null;

export async function refreshMyRequests() {
  if (!state.me || isStaff()) return;
  const seq = ++myRequestsSeq;
  const filter = $("my-requests-filter")?.value || "";
  setText($("my-requests-message"), "Loading requests…");
  $("my-library-requests-body")?.closest(".table-scroll")
    ?.setAttribute("aria-busy", "true");
  try {
    const requests = await api("/requests/my"
      + (filter ? "?status=" + encodeURIComponent(filter) : ""));
    if (seq !== myRequestsSeq) return; // a newer refresh superseded this one
    // NOTE: id is my-library-requests-body, NOT my-requests-body — that id
    // already belongs to the borrow-requests table in Reservations, and a
    // duplicate id made rows render into the hidden table (headers only).
    const body = $("my-library-requests-body");
    body.replaceChildren();
    $("my-requests-empty").hidden = requests.length > 0;
    body.closest(".table-scroll").hidden = requests.length === 0;
    requests.forEach((request, index) => {
      const row = el("tr");
      row.style.setProperty("--row-delay", Math.min(index, 12) * 35 + "ms");
      row.append(el("td", null, "#" + request.id),
        el("td", "req-title", request.title),
        el("td", null, typeLabel(request)),
        el("td", null, formatWhen(request.createdAt)));
      const status = el("td");
      status.append(statusBadge(request.status));
      if (request.rejectionReason) {
        status.append(el("span", "req-reason-inline", request.rejectionReason));
      }
      if (request.rejectionMessage
          && request.rejectionMessage !== request.rejectionReason) {
        const details = el("details", "rejection-details");
        details.append(el("summary", null, "Rejection message"),
          el("p", null, request.rejectionMessage));
        status.append(details);
      }
      const actions = el("td", "req-actions");
      actions.append(actionButton("View", () => {
        mySelectedId = request.id;
        renderDetail($("my-request-detail"), request, false);
      }));
      row.append(status, actions);
      body.append(row);
    });
    setText($("my-requests-message"), "");
    body.closest(".table-scroll")?.removeAttribute("aria-busy");
    // Keep an open detail in sync with admin decisions on Refresh;
    // close it if the request no longer matches the list.
    if (mySelectedId != null) {
      const fresh = requests.find(r => r.id === mySelectedId);
      if (fresh) await renderDetail($("my-request-detail"), fresh, false);
      else { mySelectedId = null; $("my-request-detail").hidden = true; }
    }
  } catch (error) {
    if (seq !== myRequestsSeq) return;
    setText($("my-requests-message"),
      "Could not load your requests: " + error.message
      + " If this keeps happening, the library team may need to finish "
      + "setting up Book Requests on the server.");
  }
}

function wireMemberForm(formId, buildPayload, successMessage) {
  const form = $(formId);
  if (!form) return;
  form.addEventListener("submit", event => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form).entries());
    withBusy(form, async () => {
      try {
        const created = await api("/requests", {
          method: "POST", body: JSON.stringify(buildPayload(data))
        });
        form.reset();
        const autoRejected = created.status === "AUTO_REJECTED";
        setText($("library-request-message"),
          autoRejected
            ? (created.rejectionMessage || created.rejectionReason)
            : successMessage);
        mySelectedId = created.id;
        if ($("my-requests-filter")) $("my-requests-filter").value = "";
        /* Not awaited: a slow list refresh inside withBusy left the
           submit button disabled forever (stuck). */
        refreshMyRequests().catch(() => {});
        if (autoRejected) {
          showAutoRejectPopup(
            created.rejectionMessage || created.rejectionReason,
            "Request #" + created.id + " was saved as Automatically Rejected. "
              + "You can see it in My Book Requests below.");
        }
      } catch (error) {
        setText($("library-request-message"),
          "Request could not be submitted: " + error.message);
      }
    });
  });
}

function initMemberRequests() {
  wireMemberForm("book-request-form", data => ({
    type: "BOOK", title: data.title, author: data.author,
    isbn: data.isbn, publisher: data.publisher, edition: data.edition,
    category: data.category, description: data.description,
    additionalInfo: data.additionalInfo
  }), "Book request submitted. You can track it in My Book Requests below.");

  $("my-requests-filter")?.addEventListener("change", refreshMyRequests);
  $("my-requests-refresh")?.addEventListener("click", refreshMyRequests);
}

/* ------------------------------------------------------------------ */
/* Staff: Book Request Management                                           */
/* ------------------------------------------------------------------ */

let adminSelected = null;
let adminListSeq = 0;
let adminLoadInFlight = false;
let adminLoadQueued = false;

export async function refreshRequestManagement() {
  if (!state.me || !isStaff()) return;
  /* One admin load at a time. Typing in search + Refresh used to fire
     parallel list+stats bursts; each request pays Basic-auth + a
     cross-region DB round trip on the free tier, so bursts queued on
     the connection pool until some failed with a generic database
     error 15-30s later and search appeared not to filter. Extra
     calls while loading just queue one rerun with the latest inputs. */
  if (adminLoadInFlight) { adminLoadQueued = true; return; }
  adminLoadInFlight = true;
  /* Filters used to leave stale rows on screen with no sign anything
     was loading, so a slow filter looked broken. Say so immediately. */
  setText($("req-admin-message"), "Loading requests…");
  $("req-admin-body")?.closest(".table-scroll")?.setAttribute("aria-busy", "true");
  const refreshButton = $("req-admin-refresh");
  if (refreshButton) refreshButton.disabled = true;
  try {
    await loadRequestManagement();
  } finally {
    adminLoadInFlight = false;
    if (refreshButton) refreshButton.disabled = false;
    if (adminLoadQueued) {
      adminLoadQueued = false;
      refreshRequestManagement();
    }
  }
}

async function loadRequestManagement() {
  const seq = ++adminListSeq;
  const params = new URLSearchParams();
  const status = $("req-admin-status")?.value || "";
  const role = $("req-admin-role")?.value || "";
  const q = $("req-admin-search")?.value.trim() || "";
  const from = $("req-admin-from")?.value || "";
  const to = $("req-admin-to")?.value || "";
  if (status) params.set("status", status);
  if (role) params.set("role", role);
  if (q) params.set("q", q);
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  try {
    /* List + stats together: sequential waits made the stats line
       arrive a full round trip after the rows. */
    const [requests, stats] = await Promise.all([
      api("/requests" + (params.size ? "?" + params : "")),
      api("/requests/stats").catch(() => null)]);
    if (seq !== adminListSeq) return; // stale search/refresh response
    if (stats) {
      setText($("req-admin-stats"),
        (stats.PENDING || 0) + " waiting for review · "
        + (stats.APPROVED || 0) + " approved · "
        + (stats.REJECTED_BY_ADMIN || 0) + " rejected by admin · "
        + (stats.AUTO_REJECTED || 0) + " automatically rejected");
    }
    const body = $("req-admin-body");
    body.replaceChildren();
    $("req-admin-empty").hidden = requests.length > 0;
    body.closest(".table-scroll").hidden = requests.length === 0;
    requests.forEach((request, index) => {
      const row = el("tr");
      row.style.setProperty("--row-delay", Math.min(index, 12) * 35 + "ms");
      const fromCell = el("td", "report-from");
      fromCell.append(el("strong", null, request.requesterName || "–"),
        el("span", "report-from-email",
          (request.requesterEmail || "") + " · " + (request.requesterRole || "")));
      const statusCell = el("td");
      statusCell.append(statusBadge(request.status));
      const actions = el("td", "req-actions");
      actions.append(actionButton("View", () => selectAdminRequest(request)));
      if (request.status === "PENDING") {
        /* Waiting requests must be decidable from the list itself,
           not only from a decision panel below the fold. */
        const approve = actionButton("Approve", () => {
          selectAdminRequest(request);
          $("req-admin-decision")?.scrollIntoView?.({ behavior: "smooth", block: "center" });
          $("req-approve-button")?.focus();
        });
        const reject = actionButton("Reject", () => {
          selectAdminRequest(request);
          $("req-admin-decision")?.scrollIntoView?.({ behavior: "smooth", block: "center" });
          $("req-reject-preset")?.focus();
        });
        reject.classList.add("btn-danger");
        actions.append(approve, reject);
      }
      /* Staff Delete on every row (all statuses): permanently removes
         the book request from the database, like Problem Reports. */
      const deleteButton = actionButton("Delete",
        event => deleteBookRequest(request, event.currentTarget));
      deleteButton.classList.add("btn-danger");
      actions.append(deleteButton);
      row.append(el("td", null, "#" + request.id), fromCell,
        el("td", "req-title", request.title),
        el("td", null, typeLabel(request)),
        el("td", null, formatWhen(request.createdAt)),
        statusCell, actions);
      body.append(row);
    });
    setText($("req-admin-message"), "");
    body.closest(".table-scroll")?.removeAttribute("aria-busy");
  } catch (error) {
    if (seq !== adminListSeq) return;
    // No migration hint here: migration 022 is applied, and this
    // generic database error also fires for transient pool/timeout
    // failures, so blaming the migration misleads the admin.
    $("req-admin-body")?.closest(".table-scroll")?.removeAttribute("aria-busy");
    setText($("req-admin-message"),
      "Could not load requests: " + error.message
      + " Please wait a few seconds and press Refresh.");
  }
}

function rejectionTemplate(preset, request) {
  const name = request?.requesterName || "there";
  const title = request?.title || "your request";
  const opening = "Dear " + name + ", your request \"" + title
    + "\" could not be approved";
  const body = {
    "Duplicate request": " because a similar request is already being processed. Please wait for the earlier request to be decided.",
    "Book already available": " because this book is already available in the library catalogue. Please search the catalogue and borrow or reserve it.",
    "Insufficient information": " because some required information is incomplete. Please submit a new request with full details.",
    "Outside library scope": " because it is outside the scope of the library service. Please contact the library desk if you need guidance.",
    "Not feasible at this time": " because it is not feasible at this time. You may submit the request again later.",
    "Invalid request": " because the request is not valid for library action. Please check the details and submit a new request if needed.",
    "Other": ". Please contact the library desk for more information."
  }[preset] || ".";
  return opening + body + " Thank you for using the IIUC Library.";
}

let rejectDirty = false;
let rejectAiSeq = 0;

async function loadRejectAiSuggestion(force) {
  const preset = $("req-reject-preset")?.value;
  if (!preset || !adminSelected) return;
  const seq = ++rejectAiSeq;
  const target = adminSelected;
  const regenerate = $("req-reject-ai-regenerate");
  if (regenerate) regenerate.disabled = true;
  setText($("req-reject-ai-status"), "AI suggestion loading\u2026");
  try {
    const result = await api(
      "/requests/" + target.id + "/rejection-message-suggestion", {
        method: "POST", body: JSON.stringify({ preset }) });
    if (seq !== rejectAiSeq || adminSelected !== target) return;
    if (result?.message && (force || !rejectDirty)) {
      $("req-reject-explanation").value = result.message;
      rejectDirty = false;
      setText($("req-reject-ai-status"), result.source === "AI"
        ? "AI suggestion \u2014 you can edit it before rejecting."
        : "Template message \u2014 AI unavailable right now. You can edit it.");
    } else {
      setText($("req-reject-ai-status"),
        "AI suggestion ready \u2014 your edited message was kept.");
    }
  } catch (_) {
    if (seq !== rejectAiSeq || adminSelected !== target) return;
    setText($("req-reject-ai-status"),
      "AI unavailable \u2014 template message kept. You can edit it.");
  } finally {
    if (seq === rejectAiSeq && adminSelected === target && regenerate) {
      regenerate.disabled = !$("req-reject-preset")?.value;
    }
  }
}

async function selectAdminRequest(request) {
  adminSelected = request;
  const panel = $("req-admin-decision");
  panel.hidden = request.status !== "PENDING";
  if (request.status === "PENDING") {
    setText($("req-admin-decision-title"),
      "Decide request #" + request.id + " — " + request.title);
    if ($("req-reject-preset")) $("req-reject-preset").value = ""; // admin must actively choose
    if ($("req-reject-explanation")) $("req-reject-explanation").value = "";
    if ($("req-internal-note")) $("req-internal-note").value = "";
    rejectDirty = false;
    rejectAiSeq++;
    setText($("req-reject-ai-status"), "");
    if ($("req-reject-ai-regenerate")) {
      $("req-reject-ai-regenerate").disabled = true;
    }
    setText($("req-admin-decision-message"), "");
  }
  /* Detail/history loads after the decision controls are visible:
     a slow history request must never hide Approve/Reject. */
  await renderDetail($("req-admin-detail"), request, true);
}

async function decide(action) {
  if (!adminSelected) return;
  const id = adminSelected.id;
  const internalNote = $("req-internal-note").value.trim();
  let payload;
  if (action === "approve") {
    payload = { internalNote };
  } else {
    const preset = $("req-reject-preset").value;
    const message = $("req-reject-explanation").value.trim();
    if (!REJECT_PRESETS.includes(preset)) {
      setText($("req-admin-decision-message"),
        "Please select a rejection reason — the requester will see it.");
      $("req-reject-preset").focus();
      return;
    }
    if (!message) {
      setText($("req-admin-decision-message"),
        "Please write the rejection message — the requester will see it.");
      $("req-reject-explanation").focus();
      return;
    }
    payload = { preset, message, internalNote };
  }
  const confirmed = await confirmAction(action === "approve"
    ? "Approve request #" + id + "? The requester will see it as Approved."
    : "Reject request #" + id + "? The requester will see your rejection reason and message.",
    action === "approve" ? "primary" : "danger");
  if (!confirmed) return;
  try {
    const updated = await api("/requests/" + id + "/" + action, {
      method: "PATCH", body: JSON.stringify(payload)
    });
    setText($("req-admin-decision-message"), "");
    // Hide Decide immediately: the request is decided, its buttons must
    // not stay enabled while the list refreshes.
    $("req-admin-decision").hidden = true;
    /* Visible confirmation: a silent panel-hide was mistaken for a
       completed rejection (and a silent failure for success), so the
       same abusive request was found still Waiting later. */
    showToast(action === "approve"
      ? "Request #" + id + " approved."
      : "Request #" + id + " rejected.");
    await refreshRequestManagement();
    await selectAdminRequest(updated);
  } catch (error) {
    setText($("req-admin-decision-message"), error.message);
    showToast("Could not " + action + " request #" + id + ": "
      + error.message);
    if (error.status === 409) await refreshRequestManagement();
  }
}

/* Drop bell-cache entries for the deleted request so a stale
   notification cannot resurrect it on the next paint. */
function purgeDeletedBookRequest(id) {
  const email = state.me?.email;
  if (!email) return;
  try {
    const key = "limsNotifyCache:" + email;
    const items = JSON.parse(window.localStorage.getItem(key) || "null");
    if (Array.isArray(items)) {
      window.localStorage.setItem(key, JSON.stringify(items.filter(item =>
        item.id !== "libreq-" + id
        && !String(item.id).startsWith("mylibreq-" + id + "-"))));
    }
  } catch (_) { /* storage unavailable */ }
}

async function deleteBookRequest(request, button) {
  const confirmed = await confirmAction(
    "Permanently delete the book request \"" + (request.title || "Book request")
    + "\" from " + (request.requesterName || "this member")
    + "? This cannot be undone.");
  if (!confirmed) return;
  const label = button?.textContent;
  if (button) { button.disabled = true; button.textContent = "Deleting\u2026"; }
  try {
    await api("/requests/" + request.id, { method: "DELETE" });
    purgeDeletedBookRequest(request.id);
    if (adminSelected?.id === request.id) {
      adminSelected = null;
      const detail = $("req-admin-detail");
      if (detail) { detail.hidden = true; detail.replaceChildren(); }
      const decision = $("req-admin-decision");
      if (decision) decision.hidden = true;
    }
    showToast("Book request deleted.");
    await refreshRequestManagement();
  } catch (error) {
    if (button) { button.disabled = false; button.textContent = label; }
    setText($("req-admin-message"),
      "Could not delete book request: " + error.message);
    showToast("Could not delete book request: " + error.message);
  }
}

function initAdminRequests() {
  if (!$("req-admin-status")) return;
  ["req-admin-status", "req-admin-role",
   "req-admin-from", "req-admin-to"].forEach(id =>
    $(id)?.addEventListener("change", refreshRequestManagement));
  $("req-admin-search")?.addEventListener("input", () => {
    clearTimeout(initAdminRequests._timer);
    initAdminRequests._timer = setTimeout(refreshRequestManagement, 600);
  });
  $("req-admin-refresh")?.addEventListener("click", refreshRequestManagement);
  $("req-approve-button")?.addEventListener("click", () => decide("approve"));
  $("req-reject-button")?.addEventListener("click", () => decide("reject"));
  $("req-reject-preset")?.addEventListener("change", () => {
    const preset = $("req-reject-preset").value;
    if (preset && adminSelected) {
      $("req-reject-explanation").value =
        rejectionTemplate(preset, adminSelected);
      rejectDirty = false;
      loadRejectAiSuggestion(false);
    }
  });
  $("req-reject-explanation")?.addEventListener("input", () => {
    rejectDirty = true;
  });
  $("req-reject-ai-regenerate")?.addEventListener("click",
    () => loadRejectAiSuggestion(true));
}

export function initLibraryRequests() {
  initMemberRequests();
  initAdminRequests();
}

export async function refreshLibraryRequestViews() {
  await Promise.allSettled([refreshMyRequests(), refreshRequestManagement()]);
}

/* Logout / account switch: no form text, banner, detail or selection from
   the previous session may leak into the next one. */
export function resetLibraryRequestViews() {
  mySelectedId = null;
  adminSelected = null;
  myRequestsSeq++;
  adminListSeq++;
  rejectAiSeq++;
  rejectDirty = false;
  adminLoadQueued = false;
  $("book-request-form")?.reset();
  ["library-request-message", "my-requests-message", "req-admin-message",
   "req-admin-decision-message", "req-admin-stats"].forEach(id => {
    /* The decision message node is rebuilt by the admin detail render
       and may not exist at logout time; never throw during sign-out. */
    const node = $(id);
    if (node) setText(node, "");
  });
  ["my-request-detail", "req-admin-detail"].forEach(id => {
    const node = $(id);
    if (node) { node.hidden = true; node.replaceChildren(); }
  });
  /* The decision panel is static form markup (preset/message/buttons),
     not rendered content: wiping its children on sign-out destroyed
     the Reject controls for the rest of the page session, so the
     list Reject button threw on the missing preset and did nothing.
     Hide it and clear its fields instead. */
  const decision = $("req-admin-decision");
  if (decision) {
    decision.hidden = true;
    ["req-reject-preset", "req-reject-explanation", "req-internal-note"]
      .forEach(id => { const node = $(id); if (node) node.value = ""; });
  }
  const myBody = $("my-library-requests-body");
  if (myBody) myBody.replaceChildren();
  const adminBody = $("req-admin-body");
  if (adminBody) adminBody.replaceChildren();
  if ($("my-requests-filter")) $("my-requests-filter").value = "";
  ["req-admin-status", "req-admin-role",
   "req-admin-search", "req-admin-from", "req-admin-to"].forEach(id => {
    if ($(id)) $(id).value = "";
  });
}
