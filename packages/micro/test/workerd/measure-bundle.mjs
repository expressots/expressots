/**
 * Bundle gate for @expressots/micro.
 *
 * Builds bundle/base.ts with `wrangler deploy --dry-run`, under a config with
 * no compatibility_flags, and fails when:
 *   - the bundle imports any Node module: the package must run on workerd
 *     without nodejs_compat;
 *   - the bundle passes LIMIT gzip bytes.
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
const outDir = join(here, ".bundle-out");
const wranglerBin = join(here, "node_modules", "wrangler", "bin", "wrangler.js");

// Measured at 5.75 KiB gzip on 2026-12-03 (Wrangler 4.120), against 202 KiB
// for micro() on Express with nodejs_compat. #947's acceptance
// criterion is 100 KB for the default scaffold, which will also carry the
// Express compatibility layer; this ceiling is for the router alone, and is
// low enough that pulling in a dependency of any size fails it.
const LIMIT = 12 * 1024;

if (!existsSync(wranglerBin)) {
  throw new Error(
    `Wrangler is not installed in this fixture (${wranglerBin}); run pnpm install here first`,
  );
}

rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });
const result = spawnSync(
  process.execPath,
  [
    wranglerBin,
    "deploy",
    "bundle/base.ts",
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
    `wrangler dry-run failed\n${result.stdout}\n${result.stderr}${result.error ? `\n${result.error.message}` : ""}`,
  );
}

const files = readdirSync(outDir)
  .filter((file) => [".js", ".mjs", ".cjs"].includes(extname(file)))
  .map((file) => readFileSync(join(outDir, file), "utf8"));
if (files.length === 0) throw new Error(`wrangler dry-run produced no JavaScript in ${outDir}`);

const code = files.join("\n");
const rawBytes = Buffer.byteLength(code);
const gzipBytes = files.reduce((total, file) => total + gzipSync(file).byteLength, 0);

const names = [...builtinModules.filter((name) => !name.startsWith("_")), "node:[\\w/]+"].join("|");
const nodeImport = new RegExp(
  `(?:\\bfrom\\s*|\\bimport\\s*\\(\\s*|\\brequire\\s*\\(\\s*)["'](${names})["']`,
  "g",
);
const nodeImports = [...new Set([...code.matchAll(nodeImport)].map((match) => match[1]))];
const warnedNodeCompat = /nodejs_compat/.test(result.stdout + result.stderr);

const kib = (bytes) => `${(bytes / 1024).toFixed(2)} KiB`;
console.log(
  JSON.stringify(
    { raw: kib(rawBytes), gzip: kib(gzipBytes), limit: kib(LIMIT), nodeImports, warnedNodeCompat },
    null,
    2,
  ),
);

const failures = [];
if (nodeImports.length > 0)
  failures.push(`the bundle imports Node modules: ${nodeImports.join(", ")}`);
if (warnedNodeCompat)
  failures.push("wrangler asked for nodejs_compat:\n" + (result.stdout + result.stderr).trim());
if (gzipBytes > LIMIT)
  failures.push(`the bundle is ${kib(gzipBytes)} gzip, over the ${kib(LIMIT)} limit`);
if (failures.length > 0) {
  console.error(`Bundle gate failed:\n - ${failures.join("\n - ")}`);
  process.exit(1);
}
console.log("Bundle gate passed.");
