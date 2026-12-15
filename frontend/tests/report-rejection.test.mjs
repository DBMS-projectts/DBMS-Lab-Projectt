import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setupDom, waitFor, basic, staffRoutes } from "./harness.mjs";

const read = p => readFileSync(new URL(p, import.meta.url), "utf8");

test("violence auto-reject shows a prominent popup, not only a banner", () => {
  const html = read("../index.html");
  assert.ok(html.includes('id="auto-reject-dialog"'));
  assert.ok(html.includes("Automatically Rejected — Community Guidelines"));
  assert.ok(html.includes('id="auto-reject-ok"'));
  assert.match(read("../js/ui.js"), /showAutoRejectPopup/);
  assert.match(read("../js/library-requests.js"), /showAutoRejectPopup\(/);
  assert.match(read("../js/student-reports.js"), /showAutoRejectPopup\(/);
  assert.doesNotMatch(html + read("../js/student-reports.js"),
    /sparkle|twinkle|btn-stars/i);
});

test("admin report + request rejection: AI message editable and saved", async () => {
  let reportRejectBody = null;
  let requestRejectBody = null;
  const reports = [{
    id: 9, reporterName: "Sam Student", reporterEmail: "sam@iiuc.test",
    subject: "Broken shelf", body: "Shelf 3 is damaged", status: "NEW",
    createdAt: "2026-12-16 00:00:00", hasAttachment: false
  }];
  const requests = [{
    id: 11, requesterName: "Sam Student", requesterEmail: "sam@iiuc.test",
    requesterRole: "STUDENT", type: "ISSUE", issueCategory: "FACILITIES_SERVICE",
    title: "Broken shelf", description: "Shelf 3 is damaged",
    status: "PENDING", createdAt: "2026-12-16 00:00:00"
  }];
  const routes = staffRoutes({
    "/reports/student": () => ({ body: reports }),
    "/reports/student/9/rejection-message-suggestion": (path, init) => {
      assert.equal(JSON.parse(init.body).reason, "Duplicate report");
      return { body: { message: "Dear Sam Student, AI report message.",
        source: "AI" } };
    },
    "/reports/student/9/reject": (path, init) => {
      reportRejectBody = JSON.parse(init.body);
      reports[0] = { ...reports[0], status: "REJECTED",
        rejectionReason: reportRejectBody.reason,
        rejectionMessage: reportRejectBody.message,
        rejectedAt: "2026-12-16 00:10:00" };
      return { body: reports[0] };
    },
    "/requests": () => ({ body: requests }),
    "/requests/stats": () => ({ body: { PENDING: 1, APPROVED: 0,
      REJECTED_BY_ADMIN: 0, AUTO_REJECTED: 0 } }),
    "/requests/11/history": () => ({ body: [] }),
    "/requests/11/rejection-message-suggestion": (path, init) => {
      assert.equal(JSON.parse(init.body).preset, "Invalid request");
      return { body: { message: "Dear Sam Student, AI request message.",
        source: "AI" } };
    },
    "/requests/11/reject": (path, init) => {
      requestRejectBody = JSON.parse(init.body);
      requests[0] = { ...requests[0], status: "REJECTED_BY_ADMIN",
        rejectionReason: requestRejectBody.preset,
        rejectionMessage: requestRejectBody.message,
        decidedAt: "2026-12-16 00:10:00" };
      return { body: requests[0] };
    }
  });
  const { document, window } = setupDom({
    handler: routes,
    token: basic("librarian@iiuc.test", "secret")
  });
  await import("../js/main.js");
  await waitFor(() => document.getElementById("user-box").hidden === false,
    "staff signed in");

  window.location.hash = "#/reports";
  await waitFor(() => document.getElementById("student-reports-body")
    .textContent.includes("Broken shelf"), "report row");
  const reportRow = document.getElementById("student-reports-body").children[0];
  [...reportRow.querySelectorAll("button")]
    .find(b => b.textContent === "Reject").click();
  assert.equal(document.getElementById("report-reject-dialog")
    .hasAttribute("open"), true);
  const reportReason = document.getElementById("report-reject-reason");
  reportReason.value = "Duplicate report";
  reportReason.dispatchEvent(new window.Event("change", { bubbles: true }));
  await waitFor(() => document.getElementById("report-reject-message")
    .value.includes("AI report message"), "AI report suggestion");
  const reportMessage = document.getElementById("report-reject-message");
  reportMessage.value += " Edited by admin.";
  reportMessage.dispatchEvent(new window.Event("input", { bubbles: true }));
  document.getElementById("report-reject-confirm").click();
  await waitFor(() => reportRejectBody !== null, "report reject posted");
  assert.equal(reportRejectBody.reason, "Duplicate report");
  assert.match(reportRejectBody.message, /Edited by admin/);
  await waitFor(() => document.getElementById("student-reports-body")
    .textContent.includes("Rejected"), "rejected report badge");

  window.location.hash = "#/requests";
  await waitFor(() => document.getElementById("req-admin-body")
    .textContent.includes("Broken shelf"), "request row");
  const requestRow = document.getElementById("req-admin-body").children[0];
  [...requestRow.querySelectorAll("button")]
    .find(b => b.textContent === "View").click();
  await waitFor(() => !document.getElementById("req-admin-decision").hidden,
    "decision panel");
  const preset = document.getElementById("req-reject-preset");
  preset.value = "Invalid request";
  preset.dispatchEvent(new window.Event("change", { bubbles: true }));
  await waitFor(() => document.getElementById("req-reject-explanation")
    .value.includes("AI request message"), "AI request suggestion");
  const message = document.getElementById("req-reject-explanation");
  message.value += " Edited by admin.";
  message.dispatchEvent(new window.Event("input", { bubbles: true }));
  document.getElementById("req-reject-button").click();
  await waitFor(() => document.getElementById("confirm-dialog")
    .hasAttribute("open"), "confirm dialog");
  document.getElementById("confirm-yes").click();
  await waitFor(() => requestRejectBody !== null, "request reject posted");
  assert.equal(requestRejectBody.preset, "Invalid request");
  assert.match(requestRejectBody.message, /Edited by admin/);
});
