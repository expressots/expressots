#!/usr/bin/env node
/**
 * ExpressoTS release pipeline.
 *
 *   pnpm release                 full flow: report -> version -> publish
 *   pnpm release:report          production-readiness report only
 *   pnpm release --candidate     the same for a release candidate, X.Y.Z-rc.N
 *   pnpm release --publish-only  finish a release that stopped half way
 *   flags: --report-only --skip-smoke --skip-templates --yes
 *
 * The version and npm's `latest` decide where a release goes; the first lines
 * of the output say it (releaseLine() in steps.mjs):
 *
 *   version            npm dist-tag  expressots/templates   GitHub release
 *   newest             latest        main + tag vX.Y.Z      latest
 *   older than latest  latest-4      4.x + tag vX.Y.Z       not latest
 *   candidate          next          tag vX.Y.Z-rc.N only   pre-release
 *
 * After candidates, a plain `pnpm release` makes the final version. On a
 * branch other than main the proposal is a patch, and more has to be typed.
 *
 * Stages 6 to 8 skip what is done already. steps.mjs decides that;
 * steps.test.mjs tests it (first part of `pnpm test`).
 *
 * Stages:
 *   1. Preflight     git/tooling sanity
 *   2. Verify        build + lint + test (turbo, dependency order)
 *   3. Pack checks   publint + arethetypeswrong on every publishable package
 *   4. Smoke test    install packed tarballs into the starter example, boot it,
 *                    hit /api/health — tests what users actually download
 *   5. Version       conventional-commit scan -> suggested bump -> changeset;
 *                    also re-pins @expressots/* in templates/ and examples/,
 *                    and builds every package at the new version
 *   6. Publish       nothing is built here: stop if a package is not built, then
 *                    push templates/ as tag vX.Y.Z to expressots/templates (the
 *                    CLI scaffolds via degit expressots/templates#v<cli version>,
 *                    so the tag has to be there before the CLI is), then
 *                    changeset publish (topological order) + tags, then wait
 *                    until npm serves the file of every package
 *   7. Templates     move the branch of expressots/templates (see above) to that
 *                    tag, gh release create there
 *   8. GitHub        tag vX.Y.Z, push the commit and tags, gh release create
 *                    with generated notes (changesets only tags per-package)
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline/promises";
import { fileURLToPath } from "node:url";
import { conditionsStage } from "./conditions.mjs";
import { exec, failure, stopTree, stoppedBy } from "./exec.mjs";
import {
  RESUME,
  applyChangesets,
  assertBuilt,
  assertNotBehind,
  assertTemplatesPushable,
  chooseStep,
  compareVersions,
  describeLine,
  distTags,
  hasRelease,
  isCandidate,
  linkTarballs,
  moveTemplatesBranch,
  nextVersion,
  pendingChangesets,
  pendingStep,
  pinned,
  planResume,
  previousVersion as versionBefore,
  pushTags,
  releaseArgs,
  releaseCommand,
  releaseLine,
  tagByHand,
  tagTemplates,
  templatesBranchByHand,
  templatesReleaseArgs,
  templatesReleaseCommand,
  templatesTagByHand,
  waitForTarballs,
} from "./steps.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const args = process.argv.slice(2);
const FLAGS = ["--candidate", "--publish-only", "--report-only", "--skip-smoke", "--skip-templates", "--yes"];
// A mistyped --candidate would release the final version.
const unknown = args.filter((arg) => arg !== "--" && !FLAGS.includes(arg));
if (unknown.length) {
  console.error(`Unknown: ${unknown.join(" ")}. The flags are ${FLAGS.join(" ")}`);
  process.exit(1);
}
const CANDIDATE = args.includes("--candidate");
const REPORT_ONLY = args.includes("--report-only");
const SKIP_SMOKE = args.includes("--skip-smoke");
const SKIP_TEMPLATES = args.includes("--skip-templates");
const YES = args.includes("--yes");
/**
 * Finish the release whose version is already committed, without bumping
 * again: plain `pnpm release` always bumps (4.2.1 -> 4.2.2). Does only what is
 * missing, and refuses when there is nothing to resume.
 */
const PUBLISH_ONLY = args.includes("--publish-only");

const TEMPLATES_REPO = "git@github.com:expressots/templates.git";

const c = {
  dim: (s) => `\x1b[2m${s}\x1b[0m`,
  bold: (s) => `\x1b[1m${s}\x1b[0m`,
  green: (s) => `\x1b[32m${s}\x1b[0m`,
  red: (s) => `\x1b[31m${s}\x1b[0m`,
  yellow: (s) => `\x1b[33m${s}\x1b[0m`,
  cyan: (s) => `\x1b[36m${s}\x1b[0m`,
};

/** @type {{stage: string, name: string, status: "pass"|"fail"|"warn"|"skip", detail?: string, seconds?: number}[]} */
const results = [];
function record(stage, name, status, detail = "", seconds) {
  results.push({ stage, name, status, detail, seconds });
  const icon = { pass: c.green("✔"), fail: c.red("✘"), warn: c.yellow("⚠"), skip: c.dim("–") }[status];
  const time = seconds !== undefined ? c.dim(` (${seconds.toFixed(1)}s)`) : "";
  console.log(`  ${icon} ${name}${time}${detail ? c.dim(` — ${detail}`) : ""}`);
}

/** Run a program and return its trimmed output. */
function sh(program, args, opts = {}) {
  return exec(program, args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...opts }).trim();
}

/** Run a program as a timed check. Returns true on success. */
function check(stage, name, program, args, { cwd = ROOT, failStatus = "fail" } = {}) {
  const start = Date.now();
  try {
    sh(program, args, { cwd });
    record(stage, name, "pass", "", (Date.now() - start) / 1000);
    return true;
  } catch (err) {
    const { detail, tail } = failure(err);
    record(stage, name, failStatus, detail, (Date.now() - start) / 1000);
    console.log(c.dim(tail.replace(/^/gm, "      ")));
    return false;
  }
}

/** Print an error from steps.mjs with its fix. */
function explain(err) {
  console.log(c.red(`  ${err.message}`));
  if (err.fix) console.log(c.yellow(err.fix.replace(/^/gm, "  Fix: ")));
}

/**
 * From here the version is committed. Ctrl-C reaches this script too, but Node
 * runs a listener only between two steps: `pause()` lets it. Without a
 * listener the script would end without a word.
 */
function stopped() {
  sayStopped();
  process.exit(130);
}
const sayStopped = () =>
  console.log(c.yellow(`\n  Stopped. Finish v${newVersion} with: ${RESUME}\n  (plain 'pnpm release' would bump again instead of resuming.)`));
const pause = () => new Promise((resolve) => setImmediate(resolve));

/** Ask in the terminal, where readline takes Ctrl-C for itself. */
async function ask(question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  rl.on("SIGINT", stopped);
  const answer = (await rl.question(question)).trim();
  rl.close();
  return answer;
}

function header(title) {
  console.log(`\n${c.bold(c.cyan(`━━ ${title} `.padEnd(60, "━")))}`);
}

function workspacePackages() {
  const dirs = ["packages", "apps"]
    .flatMap((d) => fs.readdirSync(path.join(ROOT, d)).map((n) => path.join(d, n)))
    .filter((p) => fs.existsSync(path.join(ROOT, p, "package.json")));
  return dirs.map((dir) => ({ dir, pkg: JSON.parse(fs.readFileSync(path.join(ROOT, dir, "package.json"), "utf8")) }));
}

const publicPackages = () => workspacePackages().filter(({ pkg }) => !pkg.private).map(({ pkg }) => pkg);

/** The changesets `fixed` group: the packages that carry the release version. */
const fixedGroup = () => JSON.parse(fs.readFileSync(path.join(ROOT, ".changeset/config.json"), "utf8")).fixed[0];

function lockedNames() {
  const group = new Set(fixedGroup());
  return publicPackages().map(({ name }) => name).filter((name) => group.has(name));
}

// ----------------------------------------------------------- release line
/** npm's dist-tags of the packages with the release version, asked now. */
const askNpm = (again) => distTags({ names: lockedNames(), registry: sh("npm", ["config", "get", "registry"]), fetch, again });

const describe = (line) => describeLine(line, { skipTemplates: SKIP_TEMPLATES });

/** What the commits and the changesets ask for, for chooseStep(). */
function stepsAskedFor(currentVersion, tags) {
  let range = "";
  try { range = `${sh("git", ["describe", "--tags", "--abbrev=0"])}..HEAD`; }
  catch { range = "HEAD~50..HEAD"; }
  const subjects = sh("git", ["log", range, "--pretty=%s"]).split("\n").filter(Boolean);
  const breaking = subjects.filter((s) => /^\w+(\(.+\))?!:/.test(s)).length
    + sh("git", ["log", range, "--grep=BREAKING CHANGE", "--pretty=%H"]).split("\n").filter(Boolean).length;
  const feats = subjects.filter((s) => /^feat(\(.+\))?:/.test(s)).length;
  const fixes = subjects.filter((s) => /^fix(\(.+\))?:/.test(s)).length;
  const changesets = pendingChangesets(ROOT).map((file) => ({ file, text: fs.readFileSync(path.join(ROOT, ".changeset", file), "utf8") }));

  return {
    commits: `Commits since last tag (${c.dim(range)}): ${subjects.length} total — ${breaking} breaking, ${feats} feat, ${fixes} fix`,
    current: currentVersion,
    candidate: CANDIDATE,
    maintenance: sh("git", ["branch", "--show-current"]) !== "main" || compareVersions(currentVersion, tags.latest) < 0,
    scanned: breaking > 0 ? "major" : feats > 0 ? "minor" : "patch",
    pending: pendingStep(changesets, fixedGroup()),
  };
}

/** For a new major version: false when `enforce` is set and a proof is missing. */
const conditionsHold = (version, enforce) => conditionsStage({ version, enforce, root: ROOT, run: sh, header, record });

// ---------------------------------------------------------------- stage 1
function preflight() {
  header("Stage 1 · Preflight");
  let ok = true;

  const dirty = sh("git", ["status", "--porcelain"]);
  if (dirty) { record("preflight", "clean working tree", "fail", `${dirty.split("\n").length} uncommitted file(s)`); ok = false; }
  else record("preflight", "clean working tree", "pass");

  const branch = sh("git", ["branch", "--show-current"]);
  if (branch !== "main") record("preflight", `on main branch`, "warn", `currently on '${branch}'`);
  else record("preflight", "on main branch", "pass");

  try {
    sh("git", ["rev-parse", "--abbrev-ref", "@{upstream}"]);
    const behind = sh("git", ["rev-list", "--count", "HEAD..@{upstream}"]);
    if (behind !== "0") { record("preflight", "up to date with upstream", "fail", `${behind} commit(s) behind`); ok = false; }
    else record("preflight", "up to date with upstream", "pass");
  } catch {
    record("preflight", "up to date with upstream", "warn", "no upstream configured (not pushed yet)");
  }

  const nodeMajor = Number(process.versions.node.split(".")[0]);
  if (nodeMajor < 20) { record("preflight", "node >= 20", "fail", `node ${process.versions.node}`); ok = false; }
  else record("preflight", "node >= 20", "pass", `node ${process.versions.node}`);

  // Warn-only here so the version stage can be rehearsed while logged out;
  // publishStage() re-checks and hard-fails before anything leaves the machine.
  try { record("preflight", "npm authenticated", "pass", sh("npm", ["whoami"])); }
  catch { record("preflight", "npm authenticated", "warn", "run `npm login` before publishing"); }

  try {
    assertTemplatesPushable({ templatesRepo: TEMPLATES_REPO, run: sh });
    record("preflight", "templates repo can be pushed to", "pass");
  } catch (err) {
    const needed = !REPORT_ONLY && !SKIP_TEMPLATES;
    record("preflight", "templates repo can be pushed to", needed ? "fail" : "warn");
    explain(err);
    if (needed) ok = false;
  }

  // Warn-only: githubReleaseStage() prints manual recovery steps on failure.
  try { sh("gh", ["auth", "status"]); record("preflight", "gh CLI authenticated", "pass"); }
  catch { record("preflight", "gh CLI authenticated", "warn", "run `gh auth login` — needed for the GitHub release stage"); }

  return ok;
}

// ---------------------------------------------------------------- stage 2
function verify() {
  header("Stage 2 · Build, lint, test");
  let ok = true;
  ok = check("verify", "turbo build (all packages, dependency order)", "pnpm", ["build"]) && ok;
  ok = check("verify", "turbo lint", "pnpm", ["lint"]) && ok;
  ok = check("verify", "turbo test", "pnpm", ["test"]) && ok;
  return ok;
}

// ---------------------------------------------------------------- stage 3
function packChecks(packDir) {
  header("Stage 3 · Package correctness (publint + arethetypeswrong)");
  let ok = true;
  const publishable = workspacePackages().filter(({ pkg }) => !pkg.private);

  fs.mkdirSync(packDir, { recursive: true });
  const tarballs = {};
  for (const { dir, pkg } of publishable) {
    const start = Date.now();
    try {
      const out = sh("pnpm", ["pack", "--pack-destination", packDir], { cwd: path.join(ROOT, dir) });
      const tgz = out.split("\n").pop().trim();
      tarballs[pkg.name] = tgz;
      record("pack", `pack ${pkg.name}`, "pass", path.basename(tgz), (Date.now() - start) / 1000);
    } catch (err) {
      record("pack", `pack ${pkg.name}`, "fail", String(err.message).split("\n")[0], (Date.now() - start) / 1000);
      ok = false;
    }
  }

  for (const { dir, pkg } of publishable) {
    ok = check("pack", `publint ${pkg.name}`, "pnpm", ["exec", "publint", path.join(ROOT, dir)]) && ok;
    if (!tarballs[pkg.name]) continue;

    // Bin-only packages (no main/exports/types) have no importable surface;
    // attw has nothing to analyze and crashes on them.
    if (!pkg.main && !pkg.exports && !pkg.types) {
      record("pack", `attw ${pkg.name}`, "pass", "bin-only package — no importable entry points, attw n/a");
      continue;
    }

    // ESM-only packages intentionally ship no CJS build (engines require
    // Node >= 20.19, where require(esm) works natively). Tell attw the
    // supported profile instead of warning about resolutions we don't claim.
    const esmOnly = pkg.type === "module" && !JSON.stringify(pkg.exports ?? {}).includes('"require"');
    const profile = esmOnly ? ["--profile", "esm-only"] : [];
    // attw is advisory: strict resolution nits should be visible, not blocking
    check("pack", `attw ${pkg.name}`, "pnpm", ["exec", "attw", tarballs[pkg.name], "--format", "table-flipped", ...profile], { failStatus: "warn" });
  }
  return { ok, tarballs };
}

// ---------------------------------------------------------------- stage 4
async function smokeTest(tarballs) {
  header("Stage 4 · Smoke test (a v5 and a v4 project against packed tarballs)");
  if (SKIP_SMOKE) { record("smoke", "v5 and v4 project boot", "skip", "--skip-smoke"); return true; }
  const v5 = await boots("v5", "examples/01-starter-api", "dist/main.js", 3123, tarballs);
  // v4 has compat under core's name. A port of its own: the first may still stop.
  const v4 = await boots("v4", "templates/application", "dist/src/main.js", 3124, tarballs);
  return v5 && v4;
}

async function boots(label, project, main, PORT, tarballs) {
  const start = Date.now();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-smoke-"));
  const app = path.join(tmp, "app");
  fs.cpSync(path.join(ROOT, project), app, {
    recursive: true,
    filter: (src) => !src.includes("node_modules") && !src.includes(`${path.sep}dist`),
  });

  // point every @expressots/* package at the freshly packed tarballs
  const pkgPath = path.join(app, "package.json");
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  fs.writeFileSync(pkgPath, JSON.stringify(linkTarballs(pkg, tarballs), null, 2));

  try {
    sh("npm", ["install", "--no-audit", "--no-fund", "--loglevel=error"], { cwd: app });
    record("smoke", `${label}: npm install from tarballs`, "pass", "", (Date.now() - start) / 1000);
  } catch (err) {
    record("smoke", `${label}: npm install from tarballs`, "fail", stoppedBy(err) ?? `${err.stderr || err.message}`.split("\n")[0]);
    return false;
  }

  if (!check("smoke", `${label}: npm run build`, "npm", ["run", "build"], { cwd: app })) return false;

  const server = spawn("node", [main], { cwd: app, env: { ...process.env, PORT: String(PORT), NODE_ENV: "production" }, stdio: ["ignore", "pipe", "pipe"], detached: true });
  let bootLog = "";
  server.stdout.on("data", (d) => (bootLog += d));
  server.stderr.on("data", (d) => (bootLog += d));

  let healthy = false;
  let body = "";
  for (let i = 0; i < 40 && !healthy; i++) {
    await new Promise((r) => setTimeout(r, 500));
    for (const route of ["/api/health", "/health", "/api/"]) {
      try {
        const res = await fetch(`http://127.0.0.1:${PORT}${route}`);
        if (res.ok) { healthy = true; body = `${route} -> 2xx`; break; }
      } catch { /* not up yet */ }
    }
    if (server.exitCode !== null) break;
  }
  const running = stopTree(server);
  if (running) record("smoke", `${label}: server stopped`, "warn", `process ${server.pid} may still use port ${PORT}, end it with: taskkill /pid ${server.pid} /T /F (${running})`);

  if (healthy) record("smoke", `${label}: server boots and responds`, "pass", body, (Date.now() - start) / 1000);
  else {
    record("smoke", `${label}: server boots and responds`, "fail", server.exitCode !== null ? `process exited ${server.exitCode}` : "no HTTP response in 20s");
    console.log(c.dim(bootLog.split("\n").slice(-10).join("\n").replace(/^/gm, "      ")));
  }
  return healthy;
}

// ---------------------------------------------------------------- report
function writeReport(currentVersion) {
  const failed = results.filter((r) => r.status === "fail");
  const warned = results.filter((r) => r.status === "warn");
  const ready = failed.length === 0;

  const dir = path.join(ROOT, ".release-reports");
  fs.mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:T]/g, "-").slice(0, 16);
  const file = path.join(dir, `release-report-${currentVersion}-${stamp}.md`);

  const lines = [
    `# Release readiness report — v${currentVersion}`,
    ``,
    `Generated: ${new Date().toISOString()}`,
    ``,
    `Release: ${describe(planned)}`,
    ``,
    `**Verdict: ${ready ? "✅ PRODUCTION READY" : "❌ NOT READY"}** — ${failed.length} failure(s), ${warned.length} warning(s)`,
    ``,
    `| Stage | Check | Status | Detail |`,
    `| ----- | ----- | ------ | ------ |`,
    // Escape backslashes before pipes so a trailing '\' cannot neutralize
    // the pipe escape, then flatten whitespace to keep table rows intact.
    ...results.map(
      (r) =>
        `| ${r.stage} | ${r.name} | ${r.status.toUpperCase()} | ${r.detail?.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/\s+/g, " ") ?? ""} |`,
    ),
  ];
  fs.writeFileSync(file, lines.join("\n") + "\n");

  header("Readiness report");
  console.log(`  Verdict: ${ready ? c.green(c.bold("PRODUCTION READY")) : c.red(c.bold("NOT READY"))}`);
  if (failed.length) failed.forEach((r) => console.log(`  ${c.red("✘")} ${r.stage}: ${r.name}`));
  if (warned.length) warned.forEach((r) => console.log(`  ${c.yellow("⚠")} ${r.stage}: ${r.name} ${c.dim(r.detail ?? "")}`));
  console.log(c.dim(`  Full report: ${path.relative(ROOT, file)}`));
  return ready;
}

// ---------------------------------------------------------------- stage 5
/**
 * templates/ and examples/ are not pnpm workspace members, so changesets
 * never touches them — their exact `@expressots/*` pins are rewritten here
 * to the released version and committed with the release.
 */
function syncPinnedVersions(newVersion) {
  const names = new Set(workspacePackages().filter(({ pkg }) => !pkg.private).map(({ pkg }) => pkg.name));
  const touched = [];

  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== "node_modules" && entry.name !== "dist") walk(full);
      } else if (entry.name === "package.json") {
        const raw = fs.readFileSync(full, "utf8");
        const pkg = JSON.parse(raw);
        let changed = false;
        for (const section of ["dependencies", "devDependencies", "peerDependencies"]) {
          for (const dep of Object.keys(pkg[section] ?? {})) {
            const spec = pinned(pkg[section][dep], newVersion);
            if (names.has(dep) && pkg[section][dep] !== spec) { pkg[section][dep] = spec; changed = true; }
          }
        }
        if (changed) {
          const indent = raw.match(/^[ \t]+/m)?.[0] ?? "  ";
          fs.writeFileSync(full, JSON.stringify(pkg, null, indent) + "\n");
          touched.push(path.relative(ROOT, full));
        }
      }
    }
  };
  for (const top of ["templates", "examples"]) {
    const dir = path.join(ROOT, top);
    if (fs.existsSync(dir)) walk(dir);
  }
  return touched;
}

async function versionStage(currentVersion, tags, asked) {
  header("Stage 5 · Version bump");

  let suggested = "patch";
  try { suggested = chooseStep(asked); }
  catch (err) { explain(err); if (YES) return null; }
  const next = (step) => nextVersion(currentVersion, step, CANDIDATE);
  console.log(`  ${asked.commits}`);
  console.log(`  Suggested bump: ${c.bold(suggested)} (${currentVersion} → ${next(suggested)})`);

  let type = suggested;
  let summary = "";
  if (!YES) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const answer = (await rl.question(`  Accept '${suggested}'? [Enter=yes / major / minor / patch / q=abort] `)).trim().toLowerCase();
    if (answer === "q") { rl.close(); return null; }
    const typed = ["major", "minor", "patch"].includes(answer) ? answer : undefined;
    try { type = chooseStep({ ...asked, typed }); }
    catch (err) { rl.close(); explain(err); return null; }
    if (typed && type !== typed) record("version", `${type}, not ${typed}`, "warn", `.changeset/${asked.pending.file} asks for it`);
    // A candidate's summary would not reach the changelog of the final version.
    if (!CANDIDATE) summary = (await rl.question(`  One-line release summary [Release v${next(type)}]: `)).trim();
    rl.close();
  }
  const requestedVersion = next(type);
  summary ||= `Release v${requestedVersion}`;

  const line = releaseLine({ version: requestedVersion, tags });
  try { assertNotBehind(line); }
  catch (err) { explain(err); return null; }
  console.log(`  ${c.bold(describe(line))}`);

  if (!conditionsHold(requestedVersion, true)) return null;

  const preexisting = pendingChangesets(ROOT);
  if (preexisting.length) record("version", "pre-existing changesets folded into this release", "warn", preexisting.join(", "));

  const publishableNames = new Set(workspacePackages().filter(({ pkg }) => !pkg.private).map(({ pkg }) => pkg.name));
  const frontmatter = fixedGroup().filter((n) => publishableNames.has(n)).map((n) => `"${n}": ${type}`).join("\n");
  fs.writeFileSync(path.join(ROOT, `.changeset/release-${requestedVersion}.md`), `---\n${frontmatter}\n---\n\n${summary}\n`);

  applyChangesets({
    root: ROOT,
    candidate: CANDIDATE,
    manifest: path.join(ROOT, workspacePackages().find(({ pkg }) => pkg.name === lockedNames()[0]).dir, "package.json"),
    // exec directly: sh() trims the captured output, but with inherited stdio
    // there is none.
    changeset: (...words) => exec("pnpm", ["changeset", ...words], { cwd: ROOT, stdio: ["ignore", "inherit", "inherit"] }),
  });

  // Read the version back rather than trusting the bump we asked for.
  // `changeset version` takes the MAXIMUM bump across every changeset.
  // chooseStep() has counted those in, so another version is a surprise, and
  // nobody has agreed to it or to where it would go.
  const newVersion = readPublishedVersion();
  if (newVersion !== requestedVersion) {
    record("version", `changesets produced v${newVersion}, not v${requestedVersion}`, "fail");
    console.log(c.red("  Nothing was committed; inspect the tree, then `git stash -u` to undo the bump."));
    return null;
  }

  // A new major or a candidate moves the peer ranges between our packages, and
  // `pnpm install --frozen-lockfile` compares them with the lockfile. npm does
  // not have this version yet, so they have to be linked to the workspace.
  const locked = check("version", "lockfile has the new peer ranges", "pnpm", ["install", "--lockfile-only", "--config.link-workspace-packages=true"]);
  if (!locked) {
    console.log(c.red("  Nothing was committed; inspect the tree, then `git stash -u` to undo the bump."));
    return null;
  }

  const synced = syncPinnedVersions(newVersion);
  if (synced.length) record("version", `templates/examples pinned to v${newVersion}`, "pass", `${synced.length} package.json file(s)`);

  // Stage 2 built v${currentVersion}, and stage 6 publishes what is built
  // without building again. The version is in the built files: most packages
  // copy package.json and CHANGELOG.md into lib/, and compat's build writes it
  // to src/framework-version.ts, which belongs in this release commit.
  // (--publish-only skips this stage: there stage 2 built the bumped version.)
  const rebuilt = check("version", `every package built at v${newVersion}`, "pnpm", ["build"]);
  if (!rebuilt) {
    console.log(c.red("  The build failed after the version bump. Nothing was committed; inspect the tree, then `git checkout .` to undo the bump."));
    return null;
  }

  sh("git", ["add", "-A"]);
  sh("git", ["commit", "-m", `chore(release): v${newVersion}`]);
  record("version", `bumped to v${newVersion} and committed`, "pass", `changelogs updated`);
  return newVersion;
}

/**
 * The version `changeset version` actually wrote, read from the packages in
 * the changesets `fixed` group — the ones whose versions are kept in lockstep
 * and that define "the release version".
 *
 * Deliberately scoped to that group: not every publishable package is in it.
 * `@expressots/boost-ts` versions independently (1.x), so comparing across all
 * publishable packages would always "disagree" and abort every release.
 *
 * Within the group, disagreement means the bump did not apply cleanly, which
 * is worth failing on rather than guessing past.
 */
function readPublishedVersion() {
  const inGroup = new Set(fixedGroup());

  const versions = new Map();
  for (const { pkg } of workspacePackages()) {
    if (!pkg.private && inGroup.has(pkg.name)) versions.set(pkg.name, pkg.version);
  }

  if (versions.size === 0) {
    throw new Error(
      "Release aborted: no publishable packages found in the changesets 'fixed' group.",
    );
  }

  const distinct = [...new Set(versions.values())];
  if (distinct.length !== 1) {
    const detail = [...versions].map(([n, v]) => `${n}@${v}`).join(", ");
    throw new Error(
      `Release aborted: packages in the 'fixed' group disagree on version after 'changeset version' (${detail}). ` +
        `They are version-locked and must match.`,
    );
  }

  return distinct[0];
}

// ---------------------------------------------------------------- stage 6
/** `unpublished`: the packages npm does not have. All done when empty. */
async function publishStage(line, unpublished) {
  const newVersion = line.version;
  header("Stage 6 · Templates tag, then npm");
  console.log(`  ${c.bold(describe(line))}`);

  if (unpublished.length) {
    try { assertNotBehind(line); }
    catch (err) {
      record("publish", `dist-tag ${line.distTag}`, "fail");
      explain(err);
      return false;
    }
    try { sh("npm", ["whoami"]); }
    catch {
      record("publish", "npm authenticated", "fail", `run \`npm login\`, then: ${RESUME}`);
      return false;
    }
  }

  if (!YES) {
    const tag = SKIP_TEMPLATES ? "" : `Push the templates tag v${newVersion}, then `;
    const what = unpublished.length ? `${tag}publish v${newVersion} to npm as ${line.distTag} (${unpublished.length} package(s)), then tag and release` : `${tag}tag and release v${newVersion}`;
    if ((await ask(`  ${what}? [y/N] `)).toLowerCase() !== "y") {
      sayStopped();
      return false;
    }
  }

  // After the question, which can wait for hours.
  try {
    const ready = workspacePackages().filter(({ pkg }) => unpublished.includes(pkg.name));
    assertBuilt(ready.map(({ dir, pkg }) => ({ dir: path.join(ROOT, dir), pkg })));
  } catch (err) {
    record("publish", "every package is built", "fail");
    explain(err);
    return false;
  }

  if (!templatesTagStep(line)) {
    if (unpublished.length) console.log(c.yellow("  This run published nothing to npm."));
    return false;
  }

  await pause();
  if (unpublished.length) {
    // npm wants the code for each package. changesets passes on the one it is
    // given, and asks again only when that one has expired.
    const count = unpublished.length;
    const code = YES || count < 2 ? "" : await ask(`  npm's one-time code, for all ${count} packages [Enter = npm asks itself]: `);
    const env = code ? { ...process.env, NPM_CONFIG_OTP: code } : process.env;
    try {
      exec("pnpm", ["changeset", "publish", "--tag", line.distTag], { cwd: ROOT, stdio: "inherit", env });
      record("publish", `published v${newVersion}`, "pass", `dist-tag ${line.distTag}`);
    } catch {
      record("publish", `published v${newVersion}`, "fail", "see the output of changeset publish above");
      console.log(c.yellow(`  Publish the rest and finish with: ${RESUME}`));
      return false;
    }
  } else record("publish", "every package is on npm already", "skip");

  // The templates' branch names these versions, and people see it at once.
  const start = Date.now();
  try {
    await waitForTarballs({
      packages: publicPackages(),
      registry: sh("npm", ["config", "get", "registry"]),
      fetch,
      log: (line) => console.log(c.dim(`  … ${line}`)),
    });
    record("publish", "npm serves the file of every package", "pass", "", (Date.now() - start) / 1000);
    return true;
  } catch (err) {
    record("publish", "npm serves the file of every package", "fail", "", (Date.now() - start) / 1000);
    explain(err);
    return false;
  }
}

/**
 * The monorepo's templates/ directory is the source of truth, but installed
 * CLIs scaffold with `degit expressots/templates/<folder>#v<cli version>` —
 * a small standalone repo, so `ex new` downloads ~360 KB instead of the
 * whole monorepo tree. This pushes templates/ there as the version tag that
 * the CLI expects, before npm has that CLI. A second run finds the tag.
 */
function templatesTagStep(line) {
  const name = `templates tag v${line.version}`;
  if (SKIP_TEMPLATES) { record("templates", name, "skip", "--skip-templates"); return true; }

  const start = Date.now();
  try {
    record("templates", name, "pass", tagTemplates({ line, templatesRepo: TEMPLATES_REPO, run: sh }), (Date.now() - start) / 1000);
    return true;
  } catch (err) {
    record("templates", name, "fail");
    explain(err);
    if (!err.fix) {
      console.log(c.yellow(`  Resume with: ${RESUME}`));
      const older = line.templatesBranch && line.templatesBranch !== "main";
      console.log(c.yellow(`  Or first by hand: clone ${TEMPLATES_REPO}${older ? ` at its branch ${line.templatesBranch} (main if there is none yet)` : ""}, replace its content with the monorepo's templates/,`));
      console.log(c.yellow(`  then: ${templatesTagByHand(line)}`));
    }
    return false;
  }
}

// ---------------------------------------------------------------- stage 7
/** What people see of the templates: the branch and the GitHub release. */
function templatesStage(line) {
  const newVersion = line.version;
  header("Stage 7 · Branch and release of expressots/templates");
  if (SKIP_TEMPLATES) { record("templates", "branch + release", "skip", "--skip-templates"); return true; }

  const start = Date.now();
  try {
    record("templates", "templates branch", "pass", moveTemplatesBranch({ line, templatesRepo: TEMPLATES_REPO, run: sh }), (Date.now() - start) / 1000);
  } catch (err) {
    record("templates", `templates branch ${line.templatesBranch}`, "fail");
    explain(err);
    console.log(c.yellow(`  'ex new' works: the tag v${newVersion} is online. Resume with: ${RESUME}`));
    console.log(c.yellow(`  Or by hand, in a new clone of ${TEMPLATES_REPO}: ${templatesBranchByHand(line)}`));
    return false;
  }

  // Warn-only: the tag is what the CLI needs; the Release is cosmetic.
  const name = `GitHub release ExpressoTS Templates ${newVersion}`;
  try {
    if (hasRelease({ version: newVersion, run: sh, repo: "expressots/templates" })) record("templates", name, "pass", "exists already");
    else {
      sh("gh", templatesReleaseArgs(line));
      record("templates", name, "pass");
    }
  } catch (err) {
    record("templates", name, "warn", String(err.message).split("\n")[0]);
    console.log(c.yellow(`  Create manually: ${templatesReleaseCommand(line)}`));
  }
  return true;
}

// ---------------------------------------------------------------- stage 8
/**
 * changesets only creates per-package git tags (@expressots/core@X.Y.Z), and
 * loses them when it is stopped; the repo's Releases page tracks unified
 * vX.Y.Z tags. This stage creates the missing ones on the release commit,
 * pushes everything, and publishes a GitHub Release with generated notes so
 * "Latest" always reflects the newest version.
 */
function githubReleaseStage(line, previousVersion) {
  const newVersion = line.version;
  header("Stage 8 · GitHub release");
  const start = Date.now();
  let tagged = false;
  try {
    const pushed = pushTags({ line, lockedNames: lockedNames(), run: sh });
    tagged = true;
    record("github", `tagged v${newVersion}`, "pass", pushed.length ? `pushed ${pushed.join(", ")}` : "the tags exist already", (Date.now() - start) / 1000);
    const exists = hasRelease({ version: newVersion, run: sh });
    if (!exists) sh("gh", releaseArgs(line, previousVersion));
    record("github", `released v${newVersion}`, "pass", exists ? "exists already" : "");
    return true;
  } catch (err) {
    record("github", `${tagged ? "released" : "tagged"} v${newVersion}`, "fail");
    explain(err);
    if (!err.fix) {
      console.log(c.yellow(`  Resume with: ${RESUME}`));
      console.log(c.yellow(`  Or by hand: ${tagged ? "" : `${tagByHand(newVersion)} && `}${releaseCommand(line, previousVersion)}`));
    }
    return false;
  }
}

/** What --publish-only has to do. Ends the script when that is nothing. */
async function resumePlan(version) {
  header("Resume");
  try {
    const plan = await planResume({
      version,
      packages: publicPackages(),
      lockedNames: lockedNames(),
      pendingChangesets: pendingChangesets(ROOT),
      registry: sh("npm", ["config", "get", "registry"]),
      templatesRepo: SKIP_TEMPLATES ? undefined : TEMPLATES_REPO,
      templatesBranch: planned.templatesBranch,
      run: sh,
      fetch,
    });
    for (const { name, done } of plan.steps) console.log(done ? `  ${c.green("✔ done   ")} ${name}` : `  ${c.yellow("… missing")} ${name}`);
    return plan;
  } catch (err) {
    explain(err);
    process.exit(1);
  }
}

// ---------------------------------------------------------------- main
const currentVersion = JSON.parse(fs.readFileSync(path.join(ROOT, "packages/core/package.json"), "utf8")).version;
console.log(c.bold(`ExpressoTS release pipeline — current version v${currentVersion}${REPORT_ONLY ? " (report only)" : ""}`));

let tags;
let asked;
let planned;
try {
  tags = await askNpm(["pnpm release", ...args].join(" "));
  asked = PUBLISH_ONLY ? undefined : stepsAskedFor(currentVersion, tags);
  let version = currentVersion;
  if (asked) {
    try { version = nextVersion(currentVersion, chooseStep(asked), CANDIDATE); }
    catch (err) {
      explain(err);
      if (YES && !REPORT_ONLY) process.exit(1);
      // Without --yes the version stage asks.
      version = nextVersion(currentVersion, "patch", CANDIDATE);
    }
  }
  planned = releaseLine({ version, tags });
  console.log(`  ${c.bold(describe(planned))}${asked ? c.dim("  (proposed)") : ""}`);
} catch (err) {
  explain(err);
  process.exit(1);
}

const okPreflight = preflight();
// Before the stages that take minutes: they are for nothing when it refuses.
const plan = PUBLISH_ONLY ? await resumePlan(currentVersion) : undefined;

// The rest of a release that npm has in part has to go out. Without --yes a
// person can still choose another version: the version stage checks that one.
const begun = plan && lockedNames().some((name) => !plan.unpublished.includes(name));
if (!conditionsHold(planned.version, !REPORT_ONLY && !begun && (PUBLISH_ONLY || YES))) process.exit(1);

let okPackages = true;
if (plan && !plan.unpublished.length) record("verify", "build, tests, package checks and smoke test", "skip", "every package is on npm already");
else {
  const okVerify = verify();
  const packDir = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-pack-"));
  const { ok: okPack, tarballs } = packChecks(packDir);
  okPackages = (await smokeTest(tarballs)) && okVerify && okPack;
}

const ready = writeReport(currentVersion) && okPreflight && okPackages;

if (REPORT_ONLY) process.exit(ready ? 0 : 1);
if (!ready) {
  console.log(c.red(c.bold("\nAborting: fix the failures above before releasing.")));
  process.exit(1);
}

let newVersion;

if (PUBLISH_ONLY) {
  newVersion = currentVersion;
  header("Stage 5 · Version bump");
  record("version", `skipped — publishing the committed v${newVersion}`, "skip", "--publish-only");
} else {
  newVersion = await versionStage(currentVersion, tags, asked);
  if (!newVersion) { console.log(c.yellow("Aborted at version stage.")); process.exit(1); }
}
process.on("SIGINT", stopped);
// Not the last candidate: the notes of a final version start before them all.
const previousVersion = PUBLISH_ONLY || isCandidate(currentVersion) ? versionBefore({ version: newVersion, run: sh }) : currentVersion;

// Asked again: another line can have released while the tests ran.
let line;
try { line = releaseLine({ version: newVersion, tags: await askNpm(RESUME) }); }
catch (err) { explain(err); process.exit(1); }

const unpublished = plan?.unpublished ?? publicPackages().map(({ name }) => name);
if (!(await publishStage(line, unpublished))) process.exit(1);
await pause();
const synced = templatesStage(line);
await pause();
const released = githubReleaseStage(line, previousVersion);
if (synced && released) console.log(c.bold(`\n  Done. v${newVersion} is published, pushed, and released.`));
else console.log(c.red(c.bold(`\n  v${newVersion} is published, but not finished. After the fix above: ${RESUME}`)));
process.exit(synced && released ? 0 : 1);
