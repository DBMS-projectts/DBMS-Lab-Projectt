/* Member self-service: loans, fines and reservations.
   The API resolves the member from the authenticated session; no member ID is
   sent by this module. Every refresh is scoped to the current account so a
   late response from a previous session can never repaint the current view. */
import { api } from "./api.js";
import { on } from "./events.js";
import { state, isStaff } from "./state.js";
import { $, actionButton, el, orDash, setText, showToast, textRow } from "./ui.js";

let refreshVersion = 0;
let currentMemberId = null;

function clearMemberData() {
  for (const [bodyId, emptyId] of [
    ["my-loans-body", "loans-empty"],
    ["my-fines-body", "fines-empty"],
    ["my-reservations-body", "reservations-empty"]
  ]) {
    const body = $(bodyId);
    body.replaceChildren();
    body.closest(".table-scroll").hidden = true;
    $(emptyId).hidden = true;
  }
  setText($("my-fine-total"), "");
}

function showMemberViews(visible) {
  ["view-loans", "view-reservations", "view-fines-member"].forEach(id => {
    $(id).hidden = !visible;
  });
  $("member-link-required").hidden = visible;
}

function fillMemberTable(bodyId, emptyId, rows, renderRow) {
  const body = $(bodyId);
  body.replaceChildren();
  const empty = rows.length === 0;
  body.closest(".table-scroll").hidden = empty;
  $(emptyId).hidden = !empty;
  if (empty) return;
  rows.forEach(item => body.append(renderRow(item)));
}

async function refreshMyLibrary() {
  const section = $("my-library");
  const me = state.me;
  const memberId = me && !isStaff() ? me.memberId : null;
  const version = ++refreshVersion;

  /* Clear synchronously on every account transition, including logout and
     switching between two members. Never leave another account's rows in DOM. */
  clearMemberData();
  setText($("my-library-message"), "");
  currentMemberId = memberId ?? null;

  if (!me || isStaff()) {
    section.hidden = true;
    showMemberViews(false);
    return;
  }

  section.hidden = false;
  if (memberId == null) {
    showMemberViews(false);
    setText($("my-library-message"), "");
    return;
  }

  showMemberViews(true);
  setText($("my-library-message"), "Loading your library data…");

  try {
    const [loans, fines, reservations] = await Promise.all([
      api("/borrowings/my"), api("/fines/my"), api("/reservations/my")
    ]);

    /* The session may have changed while the three requests were in flight. */
    if (version !== refreshVersion || state.me?.memberId !== memberId || isStaff()) return;
    if (!Array.isArray(loans) || !Array.isArray(reservations) || !Array.isArray(fines?.fines)) {
      throw new Error("Unexpected library response format");
    }

    setText($("my-fine-total"), "Unpaid fines: " + (fines.unpaidTotal ?? 0) + " BDT");
    fillMemberTable("my-loans-body", "loans-empty", loans, loan => textRow([
      loan.bookTitle || ("Book #" + loan.bookId), orDash(loan.accessionNumber),
      orDash(loan.issueDate), orDash(loan.dueDate), loan.status,
      loan.renewalCount ?? 0
    ]));
    fillMemberTable("my-fines-body", "fines-empty", fines.fines, fine => textRow([
      fine.borrowingId, fine.amount, orDash(fine.paidAmount), fine.status, orDash(fine.createdAt)
    ]));
    fillMemberTable("my-reservations-body", "reservations-empty", reservations, reservation => {
      const row = textRow([
        reservation.bookTitle || ("Book #" + reservation.bookId),
        orDash(reservation.reservationDate), reservation.status
      ]);
      const cell = el("td");
      if (reservation.status === "PENDING") {
        cell.append(actionButton("Cancel", () => cancelReservation(reservation.id)));
      }
      row.append(cell);
      return row;
    });
    setText($("my-library-message"), "");
  } catch (error) {
    if (version !== refreshVersion || state.me?.memberId !== memberId) return;
    clearMemberData();
    setText($("my-library-message"), "Could not load your library data. Please refresh or sign in again. (" + error.message + ")");
  }
}

async function cancelReservation(id) {
  try {
    await api("/reservations/" + encodeURIComponent(id) + "/cancel", { method: "POST" });
    showToast("Reservation cancelled.");
    await refreshMyLibrary();
  } catch (error) {
    setText($("my-library-message"), "Cancel failed: " + error.message);
  }
}

export function initMyLibrary() {
  on("auth:changed", refreshMyLibrary);
  on("my-library:reload", refreshMyLibrary);
}

export { refreshMyLibrary };
