import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const profile = readFileSync(new URL("../js/profile.js", import.meta.url), "utf8");

test("profile hides member-type badge when it duplicates the role badge", () => {
  assert.match(profile, /memberType\.toUpperCase\(\) === role\.toUpperCase\(\)/);
  assert.match(profile, /typeBadge\.hidden = duplicateType/);
});

test("profile keeps the membership status badge", () => {
  assert.match(profile, /setText\(\$\("profile-status"\), me\.membershipStatus/);
});
