import { existsSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "../../../../scripts/test-support/child-process";

// The data style runs under Node's own type stripping (on by default from
// Node 23.6), with no compiler, against the built package.
const [major, minor] = process.versions.node.split(".").map(Number);
const strips = major > 23 || (major === 23 && minor >= 6);
const built = existsSync(
  join(__dirname, "..", "..", "lib", "cjs", "next", "index.js"),
);

(strips && built ? it : it.skip)(
  "runs a data-style application with no compiler",
  () => {
    const script = join(__dirname, "..", "..", "test", "next", "data-app.ts");
    const out = execFileSync(process.execPath, [script], { encoding: "utf8" });
    expect(JSON.parse(out)).toEqual({
      status: 200,
      body: { text: "Hello, Ada" },
      routes: [{ method: "GET", path: "/hello/:name" }],
    });
  },
  130_000,
);
