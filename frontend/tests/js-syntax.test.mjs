import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const jsDir = fileURLToPath(new URL("../js/", import.meta.url));
function jsFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? jsFiles(join(dir, e.name)) : e.name.endsWith(".js") ? [join(dir, e.name)] : []);
}
test("every frontend JS module parses (a syntax error kills Sign in binding)", () => {
  for (const file of jsFiles(jsDir)) {
    assert.doesNotThrow(() => execFileSync(process.execPath, ["--check", file]), file);
  }
});
