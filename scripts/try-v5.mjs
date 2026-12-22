/**
 * try-v5.mjs
 *
 * Creates a fresh application on the v5 preview from this checkout, before
 * anything is on npm:
 *
 *   pnpm try-v5 ../my-v5-app
 *   pnpm try-v5 ../my-v5-app --pm pnpm     # npm (default) | pnpm | yarn | bun
 *
 * It installs and builds the monorepo, scaffolds with the local CLI exactly
 * as `expressots new <name> --preview` does (but from `templates/`, not
 * GitHub), then hands over to `pack-local.mjs --link`, which points the
 * application at tarballs of this build and installs it.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PACKAGE_MANAGERS = ["npm", "pnpm", "yarn", "bun"];
const USAGE = "pnpm try-v5 ../my-v5-app [--pm npm|pnpm|yarn|bun]";

function fail(message) {
  console.error(`\n  try-v5: ${message}\n`);
  process.exit(1);
}

/** Run an argv array; stop with the step's name when it fails. */
function step(title, file, args, { quiet = false, cwd = ROOT, env } = {}) {
  console.log(`\n> ${title}`);
  const result = spawnSync(file, args, {
    cwd,
    env: { ...process.env, ...env },
    encoding: "utf8",
    stdio: quiet
      ? ["ignore", "pipe", "pipe"]
      : ["ignore", "inherit", "inherit"],
    // Windows package-manager shims are .cmd files, which need the shell.
    shell: process.platform === "win32" && file !== process.execPath,
  });
  if (result.status !== 0) {
    if (quiet) console.error(`${result.stdout ?? ""}${result.stderr ?? ""}`);
    fail(
      `"${title}" failed${result.error ? `: ${result.error.message}` : ""}.`,
    );
  }
}

let parsed;
try {
  parsed = parseArgs({
    allowPositionals: true,
    options: { pm: { type: "string", default: "npm" } },
  });
} catch (error) {
  fail(`${error.message}\n  Usage: ${USAGE}`);
}
const [target, ...extra] = parsed.positionals;
const { pm } = parsed.values;

if (!target || extra.length > 0) fail(`usage: ${USAGE}`);
if (!PACKAGE_MANAGERS.includes(pm))
  fail(`--pm must be one of: ${PACKAGE_MANAGERS.join(", ")}`);

// INIT_CWD is where the user typed `pnpm try-v5`.
const app = path.resolve(process.env.INIT_CWD ?? process.cwd(), target);
const name = path.basename(app);
const fromRoot = path.relative(ROOT, app);

if (!/^[a-z0-9][a-z0-9._-]*$/.test(name))
  fail(
    `"${name}" is not a valid package name. Use lower-case letters, digits and dashes.`,
  );
if (
  fromRoot === "" ||
  (fromRoot.split(path.sep)[0] !== ".." && !path.isAbsolute(fromRoot))
)
  fail(
    `${app} is inside the monorepo, whose workspace would capture it. Use a folder outside, such as ../${name}.`,
  );
if (fs.existsSync(app))
  fail(
    `${app} already exists. Pick another name, or update that application to this build:\n  pnpm pack:local --link ${app}`,
  );

step("Install the monorepo", "pnpm", ["install", "--frozen-lockfile"]);
step("Build the packages", "pnpm", ["build", "--output-logs=errors-only"]);
fs.mkdirSync(path.dirname(app), { recursive: true });
step(
  `Scaffold ${app} (expressots new ${name} --preview)`,
  process.execPath,
  [
    path.join(ROOT, "packages/cli/bin/cli.js"),
    ...["new", name, "--preview", "-p", pm, "-d", path.dirname(app)],
  ],
  {
    // Its closing message says "run dev", which is too early here.
    quiet: true,
    // Outside the monorepo: corepack's yarn refuses to run under its
    // `packageManager: pnpm`.
    cwd: path.dirname(app),
    env: {
      EXPRESSOTS_DEV: "1",
      EXPRESSOTS_USE_LOCAL_TEMPLATES: "1",
      EXPRESSOTS_SKIP_INSTALL: "1",
    },
  },
);
step("Pack this build and install it in the application", process.execPath, [
  path.join(ROOT, "scripts/pack-local.mjs"),
  ...["--link", app, "--pm", pm],
]);

console.log(`
The v5 application is ready:

  cd ${app}
  ${pm} run dev
  curl http://localhost:3000/api/health

Its README.md has more requests to try. After a change in the monorepo:
  pnpm pack:local --link ${app}
To remove it, delete ${app}
`);
