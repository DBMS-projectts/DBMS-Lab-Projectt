import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");

test("api paints cached lists instantly and revalidates in background", () => {
  const api = read("js/api.js");
  assert.match(api, /limsApiCache:v1:/);
  assert.match(api, /sessionStorage\.getItem\(swrKey\(path\)\)/);
  assert.match(api, /emit\("api:data-updated", \{ path \}\)/);
  assert.match(api, /SWR_FRESH_MS/);
  // Mutations and logout clear the cache: deletes are never hidden.
  assert.match(api, /if \(method !== "GET"\) clearApiCache\(\)/);
  assert.match(api, /export function clearToken\(\) \{[\s\S]*?clearApiCache\(\)/);
});

test("problem reports and book requests are never SWR-cached", () => {
  const api = read("js/api.js");
  const prefixes = api.match(/SWR_PREFIXES = \[([\s\S]*?)\]/)[1];
  assert.doesNotMatch(prefixes, /reports/);
  assert.doesNotMatch(prefixes, /"\/requests"/);
  assert.match(prefixes, /"\/borrowings"/);
  assert.match(prefixes, /"\/fines"/);
});

test("main re-renders once when revalidated data changes", () => {
  const main = read("js/main.js");
  assert.match(main, /on\("api:data-updated"/);
  assert.match(main, /dataUpdatedTimer/);
  assert.match(read("index.html"), /main\.js\?v=20261218-[a-z-]*refreshswr/);
});

test("every module imports the same api.js version (one cache instance)", () => {
  const files = ["ai-chat", "auth", "book-admin", "catalogue", "circulation",
    "dashboard", "library-requests", "my-library", "profile", "router",
    "student-reports"];
  for (const name of files) {
    assert.match(read("js/" + name + ".js"), /api\.js\?v=20261218-refreshswr/,
      name + " imports versioned api.js");
  }
});
