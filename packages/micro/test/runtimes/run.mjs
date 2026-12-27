/**
 * Runs micro's suites on Bun or on Deno, with that runtime's own test runner:
 * `node test/runtimes/run.mjs bun|deno`. The spec files are the ones Jest runs
 * on Node and Vitest on workerd. Each file has a process of its own, as in
 * Jest: some replace globals. It fails when a test fails, when a file runs no
 * test, or when the skipped tests are not those named in ./skips.mjs.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { SKIPS } from "./skips.mjs";

const HERE = "test/runtimes";
const ROOT = fileURLToPath(new URL("../..", import.meta.url));

/** Against the source, but for held-body.spec.ts and shutdown.spec.ts, whose processes run lib/cjs. */
const SUITES = [
  "test/behaviour.spec.ts",
  "test/middleware.spec.ts",
  "test/behaviour-node.spec.ts",
  "test/reused-buffer.spec.ts",
  "src/node/node.spec.ts",
  "src/node/light-headers.spec.ts",
  "src/node/light-url.spec.ts",
  "src/node/request-headers.spec.ts",
  "src/node/replaced-globals.spec.ts",
  "src/node/standard.spec.ts",
  "src/node/fallback.spec.ts",
  "src/node/framing.spec.ts",
  "src/node/held-body.spec.ts",
  "src/node/left-body.spec.ts",
  "src/node/shutdown.spec.ts",
];
/** A v5 application, on the built core, with each kind of decorators. */
const V5 = [`${HERE}/decorators.ts`, "test/workerd/test/next.spec.ts"];

const COMMANDS = {
  bun: (file, decorators, report) => [
    "test",
    ...(decorators ? ["--tsconfig-override", `${HERE}/tsconfig.${decorators}.json`] : []),
    ...["--preload", `./${HERE}/bun.ts`],
    ...["--reporter=junit", `--reporter-outfile=${report}`, `./${file}`],
  ],
  deno: (file, decorators, report) => [
    ...["test", "--allow-all", "--no-check", "--unstable-sloppy-imports"],
    // Standard decorators are Deno's default.
    ...(decorators === "legacy" ? ["--config", `${HERE}/deno.legacy.json`] : ["--no-config"]),
    ...["--import-map", `${HERE}/deno.imports.json`],
    ...["--lock", `${HERE}/deno.lock`, "--frozen"],
    ...["--preload", `./${HERE}/deno.ts`, "--junit-path", report, file],
  ],
};

const unescaped = (text) =>
  text
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&(lt|gt|quot|apos|amp);/g, (_, name) => {
      return { lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" }[name];
    });

/** The tests of a JUnit report. Deno lists each `describe` too, as "a" beside "a > b". */
function testsOf(report) {
  if (!existsSync(report)) return [];
  const cases = readFileSync(report, "utf8").matchAll(
    /<testcase name="([^"]*)"[^>]*?(?:\/>|>([\s\S]*?)<\/testcase>)/g,
  );
  const tests = Array.from(cases, ([, name, inner = ""]) => ({
    name: unescaped(name),
    skipped: inner.includes("<skipped"),
  }));
  return tests.filter(({ name }) => !tests.some((other) => other.name.startsWith(`${name} > `)));
}

const runtime = process.argv[2];
if (!Object.hasOwn(COMMANDS, runtime)) {
  console.error("Say which runtime: node test/runtimes/run.mjs bun|deno");
  process.exit(1);
}
const version = spawnSync(runtime, ["--version"], { encoding: "utf8" });
if (version.error || version.status !== 0) {
  console.error(`${runtime} does not start. Install the version in ${HERE}/.tool-versions.`);
  process.exit(1);
}
const running = /\d+\.\d+\.\d+\S*/.exec(version.stdout)?.[0];
const pinned = readFileSync(new URL(".tool-versions", import.meta.url), "utf8")
  .split(/\r?\n/)
  .map((line) => line.split(" "))
  .find(([name]) => name === runtime)[1];

const started = Date.now();
const reports = mkdtempSync(join(tmpdir(), "micro-runtimes-"));
const problems = [];
const cameUp = new Set();
let passed = 0;
let skipped = 0;

const runs = [
  ...SUITES.map((file) => ({ file })),
  ...["standard", "legacy"].flatMap((decorators) => V5.map((file) => ({ file, decorators }))),
];
for (const [index, { file, decorators }] of runs.entries()) {
  const label = decorators ? `${file} (${decorators} decorators)` : file;
  const report = join(reports, `${index}.xml`);
  console.log(`\n# ${label}`);
  const { status, signal } = spawnSync(runtime, COMMANDS[runtime](file, decorators, report), {
    cwd: ROOT,
    stdio: "inherit",
    // As Jest has it, whatever the shell says.
    env: { ...process.env, NODE_ENV: "test", MICRO_DECORATORS: decorators ?? "" },
    timeout: 120_000,
  });
  const tests = testsOf(report);
  const ran = tests.filter((test) => !test.skipped).length;
  if (status !== 0) problems.push(`${label} failed (${signal ?? `status ${status}`}).`);
  else if (ran === 0) problems.push(`${label} ran no test.`);
  else passed += ran;
  for (const { name } of tests.filter((test) => test.skipped)) {
    skipped++;
    const title = Object.keys(SKIPS[runtime]).find((known) => name.endsWith(known));
    if (title) cameUp.add(title);
    else problems.push(`${label} skipped a test skips.mjs does not name: ${name}`);
  }
}
rmSync(reports, { recursive: true });

console.log(`\nSkipped on ${runtime}:`);
for (const [title, cause] of Object.entries(SKIPS[runtime])) {
  if (cameUp.has(title)) console.log(`- ${title}\n    ${cause}`);
  else if (process.env.MICRO_RUN_SKIPPED !== "1") {
    problems.push(`skips.mjs names a test that did not come up: ${title}`);
  }
}
const seconds = ((Date.now() - started) / 1000).toFixed(1);
console.log(
  `\n${runtime} ${running}${running === pinned ? "" : ` (pinned: ${pinned})`}: ` +
    `${passed} passed, ${skipped} skipped, ${runs.length} runs, ${seconds} s`,
);
for (const problem of problems) console.error(`FAILED: ${problem}`);
process.exit(problems.length > 0 ? 1 : 0);
