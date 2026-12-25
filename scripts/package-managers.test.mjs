/**
 * node --test scripts/package-managers.test.mjs   (part of `pnpm test`)
 *
 * The first test reads manifests. The second one makes a project from the
 * starter and installs it with Yarn 4, the package manager that gave
 * @expressots/core a second copy. It needs the network and a built workspace,
 * so it runs in CI, and here with `CI=1`.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { packWorkspace, tryStarter } from "./package-managers.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const manifest = (dir) =>
  JSON.parse(fs.readFileSync(path.join(ROOT, dir, "package.json"), "utf8"));

test("one copy of core: the adapter takes it from the application", () => {
  const adapter = manifest("packages/adapter-express");
  assert.equal(adapter.dependencies["@expressots/core"], undefined);
  assert.equal(adapter.peerDependencies["@expressots/core"], "workspace:^");
  assert.equal(adapter.peerDependenciesMeta["@expressots/core"], undefined);

  // Core has micro as a dependency. A peer of micro that core does not pass on
  // gives Yarn's Plug'n'Play a second micro.
  const core = manifest("packages/core");
  for (const [name, range] of Object.entries(
    manifest("packages/micro").peerDependencies,
  ))
    assert.equal(core.peerDependencies[name], range, name);
});

test("the starters list core, and the jest-util that ts-jest asks for", () => {
  const starters = [
    "application",
    "application-with-events",
    "micro",
    "v5-preview",
  ];
  for (const name of starters) {
    const { dependencies, devDependencies } = manifest(`templates/${name}`);
    assert.ok(dependencies["@expressots/core"], name);
    assert.equal(devDependencies["jest-util"], devDependencies.jest, name);
  }
});

const skip =
  process.platform === "win32"
    ? "not on Windows"
    : !process.env.CI && "needs the network and a build: CI=1 runs it";

test("Yarn 4 installs, builds and tests a new project", { skip }, async (t) => {
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-pm-"));
  t.after(() => fs.rmSync(dest, { recursive: true, force: true }));
  const packed = await packWorkspace(dest);
  const { core, micro } = await tryStarter(
    "application",
    "yarn@4.19.0",
    packed,
    dest,
  );
  assert.equal(core.length, 1, core.join("\n"));
  assert.equal(micro.length, 1, micro.join("\n"));
});
