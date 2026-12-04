/* Member self-service: my loans, my fines, my reservations. The backend
   resolves the member from the login, so this page never sends a member id.
   Visible only when the signed-in account is linked to a member record. */
import { api } from "./api.js";
import { on } from "./events.js";
import { state } from "./state.js";
import { $, actionButton, el, orDash, setText, showToast, textRow } from "./ui.js";

/* One empty state per view: with no rows the table hides and only the
   view's empty-state card shows; with rows the card hides and the table
   shows. (Previously an empty table row rendered under the card as well.) */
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
  /* #my-library is the router wrapper for the member views; the router picks
     which child view (loans / reservations / fines) is on screen. */
  const section = $("my-library");
  if (!state.me?.memberId) { section.hidden = true; return; }
  section.hidden = false;
  try {
    const [loans, fines, reservations] = await Promise.all([
      api("/borrowings/my"), api("/fines/my"), api("/reservations/my")
    ]);
    setText($("my-fine-total"), "Unpaid fines: " + fines.unpaidTotal + " BDT");
    fillMemberTable("my-loans-body", "loans-empty", loans, loan => textRow([
      loan.bookTitle || ("Book #" + loan.bookId), orDash(loan.accessionNumber),
      orDash(loan.issueDate), orDash(loan.dueDate), loan.status,
      loan.renewalCount ?? 0
    ]));
    fillMemberTable("my-fines-body", "fines-empty", fines.fines || [], fine => textRow([
      fine.borrowingId, fine.amount, orDash(fine.paidAmount), fine.status, orDash(fine.createdAt)
    ]));
    fillMemberTable("my-reservations-body", "reservations-empty", reservations, reservation => {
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
    });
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
