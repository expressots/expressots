/**
 * node --test scripts/package-managers.test.mjs   (part of `pnpm test`)
 *
 * Reads manifests only. Express is a peer of v4's core, @expressots/compat.
 * When the application and @expressots/adapter-express resolve it to two
 * versions, Yarn 4 makes a copy of it for each, and TypeScript refuses the
 * project.
 * package-managers.mjs installs projects for real: `pnpm test:package-managers`.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { copy } from "./one-line.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const manifest = (dir) =>
  JSON.parse(fs.readFileSync(path.join(ROOT, dir, "package.json"), "utf8"));

const adapter = manifest("packages/adapter-express");

test("the copied cache example can install its unpublished provider", (t) => {
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), "cache-example-"));
  t.after(() => fs.rmSync(dest, { recursive: true, force: true }));
  const dir = copy(
    "examples/10-redis-cache",
    "example",
    dest,
    "http://localhost/",
  );
  const { dependencies } = JSON.parse(
    fs.readFileSync(path.join(dir, "package.json"), "utf8"),
  );
  assert.equal(
    fileURLToPath(dependencies["@expressots/cache"]),
    path.join(ROOT, "packages/cache"),
  );
  assert.equal(
    dependencies["@expressots/core"],
    manifest("packages/core").version,
  );
});

test("the adapter has core as a peer, not as a dependency", () => {
  // The application says which package has core's name. As a dependency, a
  // v4 application would get v5's core below the adapter.
  assert.equal(adapter.peerDependencies["@expressots/core"], "workspace:^");
  assert.equal(adapter.dependencies["@expressots/core"], undefined);
});

test("every v4 template and example has v4's core under core's name", () => {
  // A v5 project has no adapter, and with micro() alone no core. The only v4
  // project without an adapter is a library.
  const isV4 = (dir, dependencies) =>
    dir === "templates/provider" ||
    dependencies["@expressots/adapter-express"] !== undefined;
  for (const top of ["templates", "examples"])
    for (const name of fs.readdirSync(path.join(ROOT, top))) {
      const dir = `${top}/${name}`;
      if (!fs.existsSync(path.join(ROOT, dir, "package.json"))) continue;
      const { dependencies } = manifest(dir);
      const line = !!dependencies["@expressots/core"]?.startsWith(
        "npm:@expressots/compat@",
      );
      assert.equal(line, isV4(dir, dependencies), dir);
    }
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
  for (const dir of examples) {
    const { dependencies } = manifest(dir);
    assert.equal(dependencies.express, adapter.dependencies.express, dir);
  }
});
