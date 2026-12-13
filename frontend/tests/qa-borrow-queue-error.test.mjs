import test from "node:test";
import assert from "node:assert/strict";
import { setupDom, waitFor, basic, staffRoutes } from "./harness.mjs";

test("qa: admin borrow queue surfaces load errors instead of fake empty", async () => {
  const routes = staffRoutes({
    "/borrow-requests": () => ({ status: 500, body: { detail: "borrow_requests table missing" } }),
    "/borrowings": () => ({ body: [] }),
    "/borrowings/returned": () => ({ body: [] })
  });
  const { document } = setupDom({
    handler: routes,
    token: basic("librarian@iiuc.test", "secret")
  });
  await import("../js/main.js");
  await waitFor(() => /Could not load borrow requests/.test(
    document.getElementById("circulation-message").textContent), "queue error is shown");
});
