import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const profile = readFileSync(new URL("../js/profile.js", import.meta.url), "utf8");
const router = readFileSync(new URL("../js/router.js", import.meta.url), "utf8");
const index = readFileSync(new URL("../index.html", import.meta.url), "utf8");

test("profile hides member-type badge when it duplicates the role badge", () => {
  assert.match(profile, /memberType\.toUpperCase\(\) === role\.toUpperCase\(\)/);
  assert.match(profile, /typeBadge\.hidden = duplicateType/);
});

test("profile status badge shows real status, hidden when no member record", () => {
  // Members keep ACTIVE/SUSPENDED etc.
  assert.match(profile, /const membershipStatus = \(me\.membershipStatus \|\| ""\)\.trim\(\)/);
  assert.match(profile, /setText\(statusBadge, hasStatus \? membershipStatus : ""\)/);
  // Admin/no-member: badge hidden, never a dash.
  assert.match(profile, /statusBadge\.hidden = !hasStatus/);
  assert.doesNotMatch(profile, /me\.membershipStatus \|\| "—"/);
});

test("profile member ID line hidden when no member record", () => {
  assert.match(index, /id="profile-member-line"/);
  assert.match(router, /memberLine\.hidden = !hasMemberId/);
  assert.doesNotMatch(router, /orDash\(null\)/);
});
