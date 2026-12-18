import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");

test("visible admin routes refresh first, not after idle callback", () => {
  const main = read("js/main.js");
  assert.match(main, /#\/circulation[\s\S]*?refreshDashboard\(\), refreshCirculation\(\)/);
  assert.match(main, /#\/members[\s\S]*?refreshPatron\(\)/);
  assert.match(main, /#\/fines[\s\S]*?refreshCirculation\(\), refreshMyLibrary\(\)/);
  assert.match(main, /main\.js|refreshparallel/);
  assert.match(read("index.html"), /main\.js\?v=20261218-[a-z-]*refreshswr/);
});

test("circulation desk fetches start together, tracking reuses rows", () => {
  const circ = read("js/circulation.js");
  const start = circ.indexOf("const requestsP");
  const firstAwait = circ.indexOf("await requestsP");
  for (const p of ["loansP", "returnedP", "finesP", "reportTypesP"]) {
    assert.ok(circ.indexOf("const " + p) > start
      && circ.indexOf("const " + p) < firstAwait, p + " starts before first await");
  }
  assert.doesNotMatch(circ, /Promise\.all\(\[api\("\/borrowings"\), api\("\/borrowings\/returned"\)\]\)/,
    "tracking must not refetch borrowings/returned");
  assert.match(circ, /Promise\.allSettled\(\[loadFines\(\), loadReportTypes\(\)\]\)/);
});

test("book request list+stats and my-library history fetch in parallel", () => {
  assert.match(read("js/library-requests.js"),
    /Promise\.all\(\[\s+api\("\/requests"[\s\S]*?api\("\/requests\/stats"\)/);
  const my = read("js/my-library.js");
  assert.match(my, /historyP = api\("\/members\/my-history"\)/);
  assert.match(my, /historyP\s+\]\);/);
});

test("api dedupes identical in-flight GETs only", () => {
  const api = read("js/api.js");
  assert.match(api, /inFlightGets/);
  assert.match(api, /method === "GET" && options\.body === undefined/);
  assert.match(api, /!options\.timeoutMs && !options\.signal/);
});
