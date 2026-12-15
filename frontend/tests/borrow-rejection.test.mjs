import test from "node:test";
import assert from "node:assert/strict";
import { setupDom, waitFor, basic, staffRoutes } from "./harness.mjs";

/* Reject flow: predefined reason -> generated editable message ->
   Confirm Rejection posts reason + final message. Approve untouched. */
test("borrow rejection: reason generates message and confirm posts it", async () => {
  let rejectBody = null;
  let suggestionCalls = 0;
  let resolveFirstSuggestion;
  const firstSuggestion = new Promise(resolve => { resolveFirstSuggestion = resolve; });
  const requests = [{
    id: 5, memberId: 9, memberName: "Sam Student", studentId: "C251040",
    bookId: 3, bookTitle: "Algorithms", status: "PENDING",
    requestedAt: "2026-12-15 21:00:00"
  }];
  const routes = staffRoutes({
    "/borrow-requests": () => ({ body: requests }),
    "/borrow-requests/5/rejection-message-suggestion": async (path, init) => {
      suggestionCalls++;
      assert.equal(JSON.parse(init.body).reason, "OVERDUE_BOOK");
      if (suggestionCalls === 1) await firstSuggestion;
      return { body: { message: "Dear Sam Student, AI predicted message " + suggestionCalls +
          " about Algorithms.", source: "AI" } };
    },
    "/borrow-requests/5/reject": (path, init) => {
      rejectBody = JSON.parse(init.body);
      requests[0] = { ...requests[0], status: "REJECTED",
        rejectionReason: rejectBody.reason, rejectionMessage: rejectBody.message,
        rejectedAt: "2026-12-15 22:00:00", decidedAt: "2026-12-15 22:00:00" };
      return { body: { message: "Borrow request rejected", status: "REJECTED" } };
    }
  });
  const { document, window } = setupDom({
    handler: routes,
    token: basic("librarian@iiuc.test", "secret")
  });
  await import("../js/main.js");
  await waitFor(() => document.getElementById("user-box").hidden === false, "staff signed in");
  window.location.hash = "#/circulation";
  await waitFor(() => document.getElementById("desk-requests-body").children.length === 1,
    "request row");
  const row = document.getElementById("desk-requests-body").children[0];
  const reject = [...row.querySelectorAll("button")].find(b => b.textContent === "Reject");
  assert.ok(reject, "Reject button present");
  reject.click();
  const dialog = document.getElementById("reject-dialog");
  assert.equal(dialog.hasAttribute("open"), true, "dialog opens");
  const confirm = document.getElementById("reject-confirm");
  assert.equal(confirm.disabled, true, "confirm disabled before reason");

  const select = document.getElementById("reject-reason");
  select.value = "OVERDUE_BOOK";
  select.dispatchEvent(new window.Event("change", { bubbles: true }));
  const message = document.getElementById("reject-message");
  assert.match(message.value, /Sam Student/);
  assert.match(message.value, /Algorithms/);
  assert.match(message.value, /overdue book/);
  assert.equal(confirm.disabled, false, "confirm enabled with reason + message");
  assert.match(document.getElementById("reject-ai-status").textContent, /AI suggestion loading/);

  /* Admin edits before AI returns: edited text must be kept. */
  message.value = "Admin edited message.";
  message.dispatchEvent(new window.Event("input", { bubbles: true }));
  resolveFirstSuggestion();
  await waitFor(() =>
    document.getElementById("reject-ai-status").textContent.includes("kept"),
    "dirty message kept");
  assert.equal(message.value, "Admin edited message.");

  /* Explicit Regenerate replaces with a fresh AI suggestion. */
  const regenerate = document.getElementById("reject-ai-regenerate");
  assert.equal(regenerate.disabled, false, "regenerate enabled");
  regenerate.click();
  await waitFor(() => message.value.includes("AI predicted message 2"),
    "regenerated AI message");
  assert.match(document.getElementById("reject-ai-status").textContent, /AI suggestion/);

  message.value += " Please visit the desk tomorrow.";
  message.dispatchEvent(new window.Event("input", { bubbles: true }));
  confirm.click();
  await waitFor(() => rejectBody !== null, "reject posted");
  assert.equal(rejectBody.reason, "OVERDUE_BOOK");
  assert.match(rejectBody.message, /visit the desk tomorrow/);
  await waitFor(() => !dialog.hasAttribute("open"), "dialog closes");
  await waitFor(() =>
    document.getElementById("desk-requests-body").textContent.includes("Overdue book"),
    "admin history shows rejection reason");
});
