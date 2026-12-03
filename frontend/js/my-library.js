/* Member self-service: my loans, my fines, my reservations. The backend
   resolves the member from the login, so this page never sends a member id.
   Visible only when the signed-in account is linked to a member record. */
import { api } from "./api.js";
import { on } from "./events.js";
import { state } from "./state.js";
import { $, actionButton, el, orDash, setText, showToast, textRow } from "./ui.js";

function fillTable(bodyId, rows, renderRow, emptyText) {
  const body = $(bodyId);
  body.replaceChildren();
  if (!rows.length) {
    const row = el("tr");
    const cell = el("td", null, emptyText);
    cell.colSpan = 6;
    row.append(cell);
    body.append(row);
    return;
  }
  rows.forEach(item => body.append(renderRow(item)));
}

async function refreshMyLibrary() {
  /* #my-library is the router wrapper for the member views; the router picks
     which child view (loans / reservations / fines) is on screen. */
  const section = $("my-library");
  if (!state.me?.memberId) { section.hidden = true; return; }
  section.hidden = false;
  try {
    const [loans, fines, reservations] = await Promise.all([
      api("/borrowings/my"), api("/fines/my"), api("/reservations/my")
    ]);
    $("loans-empty").hidden = loans.length !== 0;
    setText($("my-fine-total"), "Unpaid fines: " + fines.unpaidTotal + " BDT");
    fillTable("my-loans-body", loans, loan => textRow([
      loan.bookTitle || ("Book #" + loan.bookId), orDash(loan.accessionNumber),
      orDash(loan.issueDate), orDash(loan.dueDate), loan.status,
      loan.renewalCount ?? 0
    ]), "No active loans.");
    fillTable("my-fines-body", fines.fines || [], fine => textRow([
      fine.borrowingId, fine.amount, orDash(fine.paidAmount), fine.status, orDash(fine.createdAt)
    ]), "No fines.");
    fillTable("my-reservations-body", reservations, reservation => {
      const row = textRow([
        reservation.bookTitle || ("Book #" + reservation.bookId),
        orDash(reservation.reservationDate), reservation.status
      ]);
      const cell = document.createElement("td");
      if (reservation.status === "PENDING") {
        cell.append(actionButton("Cancel", () => cancelReservation(reservation.id)));
      }
      row.append(cell);
      return row;
    }, "No reservations.");
  } catch (error) {
    setText($("my-library-message"), "Could not load your library data: " + error.message);
  }
}

async function cancelReservation(id) {
  try {
    await api("/reservations/" + id + "/cancel", { method: "POST" });
    showToast("Reservation cancelled.");
    await refreshMyLibrary();
  } catch (error) {
    setText($("my-library-message"), "Cancel failed: " + error.message);
  }
}

export function initMyLibrary() {
  on("my-library:reload", refreshMyLibrary);
}

export { refreshMyLibrary };
