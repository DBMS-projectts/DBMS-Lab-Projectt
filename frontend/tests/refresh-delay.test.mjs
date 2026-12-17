import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");

test("auth restores before paint: no guest Sign in flash, bell from cache", () => {
  const index = read("index.html");
  assert.match(index, /auth-restore\.js/);
  assert.ok(index.indexOf("auth-restore.js") < index.indexOf("<body>"),
    "restore marker must run in head, before body paint");
  assert.match(read("css/refresh.css"), /data-auth="restoring"\] #sign-in-button/);
  const auth = read("js/auth.js");
  assert.match(auth, /cachedMe\(\)/);
  assert.match(auth, /showLoggedIn\(cached\)/);
  assert.match(auth, /NOTIFY_CACHE_KEY/);
});

test("problem reports paint instantly: cache first, skeleton fallback", () => {
  const reports = read("js/student-reports.js");
  assert.match(reports, /cachedReports\("my"\)/);
  assert.match(reports, /cachedReports\("admin"\)/);
  assert.match(reports, /skeletonRows\("my-reports-body", 5\)/);
  assert.match(reports, /skeletonRows\("student-reports-body", 8\)/);
  assert.match(read("css/refresh.css"), /\.skeleton-bar/);
});
