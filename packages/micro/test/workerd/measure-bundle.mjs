/**
 * Bundle gate for @expressots/micro.
 *
 * Builds three Workers with `wrangler deploy --dry-run`, under a config with no
 * compatibility_flags:
 *   base      three routes on micro()
 *   bindings  the same, resolving all four binding kinds through
 *             @expressots/micro/cloudflare
 *   next      the same three routes on the v5 API, @expressots/core/next
 *
 * Fails when either bundle imports a Node module (the package must run on
 * workerd without nodejs_compat), when the base passes BASE_LIMIT gzip bytes,
 * or when the bindings add more than ADDED_LIMIT.
 *
 * Run from this directory after `pnpm install` here; the package is linked
 * from the monorepo, so build it first.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { builtinModules } from "node:module";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const here = dirname(fileURLToPath(import.meta.url));
const outRoot = join(here, ".bundle-out");
const wranglerBin = join(here, "node_modules", "wrangler", "bin", "wrangler.js");

// Base measured at 6.08 KiB gzip and the bindings at 928 B more, on
// 2026-12-03 (Wrangler 4.120), against 202 KiB for micro() on Express with
// nodejs_compat. #947's acceptance
// criterion is 100 KB for the default scaffold, which will also carry the
// Express compatibility layer; this ceiling is for the router alone, and is
// low enough that pulling in a dependency of any size fails it.
const BASE_LIMIT = 12 * 1024;
// A token factory and a per-request resolver, as for the adapter's bindings.
const ADDED_LIMIT = 1024;

// The same three routes on the v5 API in @expressots/core/next: micro plus
// the data core, the container and the decorator layer. Measured at 12.94
// KiB gzip on 2026-12-14 (5.7 KiB over micro alone); the ceiling leaves room
// for 4.6.0's later items and fails on a dependency of any size.
const NEXT_LIMIT = 16 * 1024;

const scenarios = {
  base: "bundle/base.ts",
  bindings: "bundle/bindings.ts",
  next: "bundle/next.ts",
};

if (!existsSync(wranglerBin)) {
  throw new Error(
    `Wrangler is not installed in this fixture (${wranglerBin}); run pnpm install here first`,
  );
}

const names = [...builtinModules.filter((name) => !name.startsWith("_")), "node:[\\w/]+"].join("|");
const nodeImport = new RegExp(
  `(?:\\bfrom\\s*|\\bimport\\s*\\(\\s*|\\brequire\\s*\\(\\s*)["'](${names})["']`,
  "g",
);

function build(name, entry) {
  const outDir = join(outRoot, name);
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  const result = spawnSync(
    process.execPath,
    [
      wranglerBin,
      "deploy",
      entry,
      "--config",
      "wrangler.bundle.toml",
      "--dry-run",
      "--outdir",
      outDir,
    ],
    {
      cwd: here,
      encoding: "utf8",
      // A measurement must not phone home or prompt.
      env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "true", NO_COLOR: "1" },
    },
  );
  if (result.status !== 0 || result.error) {
    throw new Error(
      `wrangler dry-run failed for ${name}\n${result.stdout}\n${result.stderr}${result.error ? `\n${result.error.message}` : ""}`,
    );
  }
  const files = readdirSync(outDir)
    .filter((file) => [".js", ".mjs", ".cjs"].includes(extname(file)))
    .map((file) => readFileSync(join(outDir, file), "utf8"));
  if (files.length === 0) throw new Error(`wrangler dry-run for ${name} produced no JavaScript`);
  const code = files.join("\n");
  return {
    rawBytes: Buffer.byteLength(code),
    gzipBytes: files.reduce((total, file) => total + gzipSync(file).byteLength, 0),
    nodeImports: [...new Set([...code.matchAll(nodeImport)].map((match) => match[1]))],
    warning: /nodejs_compat/.test(result.stdout + result.stderr)
      ? (result.stdout + result.stderr).trim()
      : undefined,
  };
}

const measured = Object.fromEntries(
  Object.entries(scenarios).map(([name, entry]) => [name, build(name, entry)]),
);
const added = measured.bindings.gzipBytes - measured.base.gzipBytes;

const kib = (bytes) => `${(bytes / 1024).toFixed(2)} KiB`;
console.log(
  JSON.stringify(
    {
      base: { raw: kib(measured.base.rawBytes), gzip: kib(measured.base.gzipBytes) },
      bindings: { raw: kib(measured.bindings.rawBytes), gzip: kib(measured.bindings.gzipBytes) },
      next: { raw: kib(measured.next.rawBytes), gzip: kib(measured.next.gzipBytes) },
      added: `${added} B gzip`,
      limits: { base: kib(BASE_LIMIT), added: `${ADDED_LIMIT} B`, next: kib(NEXT_LIMIT) },
      nodeImports: Object.fromEntries(Object.entries(measured).map(([n, m]) => [n, m.nodeImports])),
    },
    null,
    2,
  ),
);

const failures = [];
for (const [name, measurement] of Object.entries(measured)) {
  if (measurement.nodeImports.length > 0) {
    failures.push(`the ${name} bundle imports Node modules: ${measurement.nodeImports.join(", ")}`);
  }
  if (measurement.warning) {
    failures.push(`wrangler asked for nodejs_compat for ${name}:\n${measurement.warning}`);
  }
}
if (measured.base.gzipBytes > BASE_LIMIT) {
  failures.push(`the base bundle is ${kib(measured.base.gzipBytes)} gzip, over ${kib(BASE_LIMIT)}`);
}
if (measured.next.gzipBytes > NEXT_LIMIT) {
  failures.push(`the v5 bundle is ${kib(measured.next.gzipBytes)} gzip, over ${kib(NEXT_LIMIT)}`);
}
if (added > ADDED_LIMIT) {
  failures.push(`the bindings add ${added} B gzip, over ${ADDED_LIMIT} B`);
}
if (failures.length > 0) {
  console.error(`Bundle gate failed:\n - ${failures.join("\n - ")}`);
  process.exit(1);
}
console.log("Bundle gate passed.");
