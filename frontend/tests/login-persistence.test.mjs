/* Persistent login (Rakib 2026-12-18): leaving the website and coming
   back must not require signing in again. The token + cached user live
   in localStorage; legacy sessionStorage sessions migrate; Logout and
   401 clear everything account-tied. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

function storage() {
  const map = new Map();
  return {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: k => map.delete(k),
    key: i => [...map.keys()][i] ?? null,
    get length() { return map.size; },
    clear: () => map.clear()
  };
}

globalThis.window = {};
globalThis.localStorage = storage();
globalThis.sessionStorage = storage();
const api = await import("../js/api.js");
const events = await import("../js/events.js");

const authJs = readFileSync(new URL("../js/auth.js", import.meta.url), "utf8");
const restoreJs = readFileSync(new URL("../js/auth-restore.js", import.meta.url), "utf8");
const index = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const mainJs = readFileSync(new URL("../js/main.js", import.meta.url), "utf8");

test("login persists across a browser restart (sessionStorage wiped)", () => {
  localStorage.clear(); sessionStorage.clear();
  api.setToken("tok123");
  assert.equal(localStorage.getItem("limsAuth"), "tok123");
  assert.equal(sessionStorage.getItem("limsAuth"), null);
  sessionStorage.clear(); // tab/browser closed and reopened
  assert.equal(api.getToken(), "tok123");
  assert.equal(api.hasToken(), true);
});

test("legacy sessionStorage session migrates to localStorage", () => {
  localStorage.clear(); sessionStorage.clear();
  sessionStorage.setItem("limsAuth", "legacy-tok");
  assert.equal(api.getToken(), "legacy-tok");
  assert.equal(localStorage.getItem("limsAuth"), "legacy-tok");
  assert.equal(sessionStorage.getItem("limsAuth"), null);
  sessionStorage.clear();
  assert.equal(api.getToken(), "legacy-tok", "still signed in after restart");
});

test("logout clearing removes the token from both storages", () => {
  localStorage.setItem("limsAuth", "tok123");
  sessionStorage.setItem("limsAuth", "tok123");
  api.clearToken();
  assert.equal(localStorage.getItem("limsAuth"), null);
  assert.equal(sessionStorage.getItem("limsAuth"), null);
  assert.equal(api.hasToken(), false);
});

test("401 with a token emits auth:expired; auth.js clears + signs out", async () => {
  localStorage.clear(); sessionStorage.clear();
  api.setToken("stale-tok");
  let expired = 0;
  events.on("auth:expired", () => expired++);
  globalThis.fetch = async () => new Response(
    JSON.stringify({ detail: "Unauthorized" }),
    { status: 401, headers: { "Content-Type": "application/json" } });
  await assert.rejects(() => api.api("/auth/me"), /Unauthorized/);
  assert.equal(expired, 1);
  // The handler that receives it must clear the persistent token and
  // show the signed-out state; only 401 ends the session (timeout /
  // network keeps it, per the restore path).
  assert.match(authJs, /on\("auth:expired"[\s\S]*?clearToken\(\);\s*showLoggedOut/);
  assert.match(authJs, /if \(error\?\.status === 401\) \{ clearToken\(\); \}/);
});

test("cached user persists; logout clears user/bell/reports caches", () => {
  assert.match(authJs, /window\.localStorage\.setItem\(ME_CACHE_KEY/);
  assert.match(authJs, /window\.localStorage\.getItem\(ME_CACHE_KEY\)/);
  assert.match(authJs, /for \(const store of \[window\.localStorage, window\.sessionStorage\]\)/);
  assert.match(authJs, /key\.startsWith\(NOTIFY_CACHE_KEY \+ ":"\)/);
  assert.match(authJs, /key\.startsWith\("limsReportsCache:"\)/);
});

test("auth-restore reads localStorage first, migrates legacy, no guest flash", () => {
  assert.match(restoreJs, /window\.localStorage\.getItem\("limsAuth"\)/);
  assert.match(restoreJs, /window\.sessionStorage\.getItem\(key\)/);
  assert.match(restoreJs, /dataset\.auth = "restoring"/);
});

test("cache-bust so returning browsers get the fix", () => {
  assert.match(index, /auth-restore\.js\?v=20261218-loginpersist/);
  assert.match(index, /main\.js\?v=20261218-deptsession-loginpersist-stalecache-advancedsearch/);
  assert.match(mainJs, /auth\.js\?v=20261218-loginpersist/);
  assert.match(authJs, /api\.js\?v=20261218-loginpersist/);
});
