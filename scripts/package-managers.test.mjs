/**
 * node --test scripts/package-managers.test.mjs   (part of `pnpm test`)
 *
 * Reads manifests only. Express is a peer of @expressots/core. When the
 * application and @expressots/adapter-express resolve it to two versions,
 * Yarn 4 makes a copy of core for each, and TypeScript refuses the project.
 * package-managers.mjs installs projects for real: `pnpm test:package-managers`.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const manifest = (dir) =>
  JSON.parse(fs.readFileSync(path.join(ROOT, dir, "package.json"), "utf8"));

const adapter = manifest("packages/adapter-express");

test("the adapter has core as a dependency, not as a peer", () => {
  // An application on 4.x may list only the adapter, or an older core.
  assert.equal(adapter.dependencies["@expressots/core"], "workspace:*");
  assert.equal(adapter.peerDependencies["@expressots/core"], undefined);
});

test("a starter with the adapter has core, and the adapter's express", () => {
  // The same range, so that both get the same version of it.
  const starters = ["application", "application-with-events", "micro"];
  for (const name of starters) {
    const { dependencies } = manifest(`templates/${name}`);
    assert.ok(dependencies["@expressots/adapter-express"], name);
    assert.ok(dependencies["@expressots/core"], name);
    assert.equal(dependencies.express, adapter.dependencies.express, name);
  }
});

test("an example that names express has the adapter's range", () => {
  const examples = fs
    .readdirSync(path.join(ROOT, "examples"))
    .map((name) => `examples/${name}`)
    .filter((dir) => fs.existsSync(path.join(ROOT, dir, "package.json")))
    .filter((dir) => manifest(dir).dependencies?.express);
  assert.ok(examples.length > 0);
  for (const dir of examples) {
    const { dependencies } = manifest(dir);
    assert.equal(dependencies.express, adapter.dependencies.express, dir);
  }
  // The script that writes the package.json of a new example.
  const scaffold = fs.readFileSync(
    path.join(ROOT, "examples/scripts/scaffold-v4-example.sh"),
    "utf8",
  );
  const range = /"express": "([^"]+)"/.exec(scaffold)?.[1];
  assert.equal(range, adapter.dependencies.express, "scaffold-v4-example.sh");
});
