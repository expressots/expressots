/**
 * Bundle gate for @expressots/micro.
 *
 * Builds five Workers with `wrangler deploy --dry-run`, under a config with no
 * compatibility_flags:
 *   base      three routes on micro()
 *   bindings  the same, resolving all four binding kinds through
 *             @expressots/micro/cloudflare
 *   next      the same three routes on the v5 API, @expressots/core/next
 *   cors, secureHeaders   the base with that one middleware of
 *             @expressots/micro/middleware, which the other three do not import
 *
 * Fails when either bundle imports a Node module (the package must run on
 * workerd without nodejs_compat), when the base passes BASE_LIMIT gzip bytes,
 * when the bindings add more than ADDED_LIMIT, when a
 * middleware adds more than MIDDLEWARE_LIMIT, or when the v5 Worker passes
 * NEXT_LIMIT as wrangler builds it by default or NEXT_MINIFIED_LIMIT minified.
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
// What cors() or secureHeaders() adds, not minified, to a Worker that uses it.
// Most of it checks the options at start and says how to fix them.
const MIDDLEWARE_LIMIT = 2 * 1024;

// The same three routes on the v5 API in @expressots/core/next: micro plus
// the data core, the container and the decorator layer. Measured at 12.94
// KiB gzip on 2026-12-14 after step 1, and 15.52 KiB after step 2 (guards,
// interceptors, events). Raised from 16 to 17 KiB on 2026-12-14, by the
// maintainer's decision, when v4's names (#1059) measured 16.61 KiB: the
// handler's headers and cookies, v4's auto-binding and module names, and
// controller scope inference. That cost no request time and well under a
// millisecond of parsing at start. The ceiling still fails on a dependency of
// any size, and the next feature that adds weight meets it again.
const NEXT_LIMIT = 17 * 1024;
// The same Worker minified, as production usually ships it: 12.07 KiB on
// 2026-12-14, against 9.00 KiB for Hono 4.13 with the same three routes
// (`new Hono()`, the same wrangler build), which has no container, schema
// checks, guards, events or describe().
const NEXT_MINIFIED_LIMIT = 13 * 1024;

const scenarios = {
  base: "bundle/base.ts",
  bindings: "bundle/bindings.ts",
  next: "bundle/next.ts",
  cors: "bundle/cors.ts",
  secureHeaders: "bundle/secure-headers.ts",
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

function build(name, entry, minify = false) {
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
      ...(minify ? ["--minify"] : []),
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
measured["next-minified"] = build("next-minified", scenarios.next, true);
const added = measured.bindings.gzipBytes - measured.base.gzipBytes;

const middleware = Object.fromEntries(
  ["cors", "secureHeaders"].map((name) => [
    name,
    measured[name].gzipBytes - measured.base.gzipBytes,
  ]),
);

const kib = (bytes) => `${(bytes / 1024).toFixed(2)} KiB`;
console.log(
  JSON.stringify(
    {
      base: { raw: kib(measured.base.rawBytes), gzip: kib(measured.base.gzipBytes) },
      bindings: { raw: kib(measured.bindings.rawBytes), gzip: kib(measured.bindings.gzipBytes) },
      next: { raw: kib(measured.next.rawBytes), gzip: kib(measured.next.gzipBytes) },
      nextMinified: {
        raw: kib(measured["next-minified"].rawBytes),
        gzip: kib(measured["next-minified"].gzipBytes),
      },
      added: `${added} B gzip`,
      middleware: Object.fromEntries(
        Object.entries(middleware).map(([name, bytes]) => [name, `${bytes} B gzip`]),
      ),
      limits: {
        base: kib(BASE_LIMIT),
        added: `${ADDED_LIMIT} B`,
        middleware: `${MIDDLEWARE_LIMIT} B`,
        next: kib(NEXT_LIMIT),
        nextMinified: kib(NEXT_MINIFIED_LIMIT),
      },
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
if (measured["next-minified"].gzipBytes > NEXT_MINIFIED_LIMIT) {
  failures.push(
    `the minified v5 bundle is ${kib(measured["next-minified"].gzipBytes)} gzip, over ${kib(NEXT_MINIFIED_LIMIT)}`,
  );
}
if (added > ADDED_LIMIT) {
  failures.push(`the bindings add ${added} B gzip, over ${ADDED_LIMIT} B`);
}
for (const [name, bytes] of Object.entries(middleware)) {
  if (bytes > MIDDLEWARE_LIMIT) {
    failures.push(`${name}() adds ${bytes} B gzip, over ${MIDDLEWARE_LIMIT} B`);
  }
}
if (failures.length > 0) {
  console.error(`Bundle gate failed:\n - ${failures.join("\n - ")}`);
  process.exit(1);
}
console.log("Bundle gate passed.");
