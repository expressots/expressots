/**
 * node --test scripts/package-managers.test.mjs   (part of `pnpm test`)
 *
 * Reads manifests only. Yarn 4 makes a second copy of @expressots/core when
 * the application and @expressots/adapter-express give it different peers, and
 * TypeScript then refuses the project. package-managers.mjs installs such
 * projects for real: `pnpm test:package-managers`.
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

test("the adapter has express, and passes on every other peer of core", () => {
  const { express, ...others } = manifest("packages/core").peerDependencies;
  assert.ok(express && adapter.dependencies.express);
  for (const name of Object.keys(others)) {
    // Any version: core has the range, and npm stops at a second one.
    assert.equal(adapter.peerDependencies[name], "*", name);
    assert.equal(adapter.peerDependenciesMeta[name]?.optional, true, name);
  }
});

test("a starter with the adapter has core, and the adapter's express", () => {
  const starters = ["application", "application-with-events", "micro"];
  for (const name of starters) {
    const { dependencies } = manifest(`templates/${name}`);
    assert.ok(dependencies["@expressots/adapter-express"], name);
    assert.ok(dependencies["@expressots/core"], name);
    assert.equal(dependencies.express, adapter.dependencies.express, name);
  }
});
