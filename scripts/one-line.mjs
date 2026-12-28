/**
 * one-line.mjs
 *
 * A v4 project goes on with 5.x by one changed line in its package.json:
 *
 *   "@expressots/core": "npm:@expressots/compat@<version>"
 *
 * This proves it with the packages of this build, from a registry on
 * localhost, so that the alias is a real one:
 *
 *   1. templates/application with npm, pnpm, Yarn 4 and Bun: it installs,
 *      type-checks (also with v5 beside v4, and its declarations), builds,
 *      starts and answers, with one copy of v4's core and one of v5.
 *   2. The same project without the line: the compiler prints the line, and
 *      so does Node where types are not checked, in both module systems.
 *   3. The templates type-check, and with --examples the examples of v4 too.
 *   4. With --examples, every example of v5 installs with npm, type-checks,
 *      passes `expressots check` (where it has core) and its tests, and
 *      builds, without a database or Redis. One that has a package from the
 *      monorepo (`workspace:`) is left out.
 *
 *   pnpm build && pnpm test:one-line
 *   pnpm test:one-line npm bun
 *   pnpm test:one-line --examples
 *
 * npm and bun are the ones on PATH, corepack brings the others. It needs the
 * network for the packages of others, and does not run on Windows.
 */
import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import { createServer } from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs, promisify } from "node:util";
import { copiesOf, packWorkspace, readJson } from "./package-managers.mjs";
import { serveTarballs } from "./registry.mjs";
import { failure } from "./release/exec.mjs";
import { pinned } from "./release/steps.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PROJECT = "templates/application";
const VERSION = readJson(path.join(ROOT, "packages/core/package.json")).version;
const LINE = `npm:@expressots/compat@${VERSION}`;
const MANAGERS = {
  npm: ["npm"],
  pnpm: ["corepack", "pnpm@10.14.0"],
  yarn: ["corepack", "yarn@4.19.0"],
  bun: ["bun"],
};
const STEP_TIMEOUT = 5 * 60_000;
const run = promisify(execFile);

/** v5 beside v4 in one file, with types the compiler has to name itself. */
const BESIDE = `import { AppError, combineGuards, FrameworkError, Logger } from "@expressots/core";
import * as v5 from "@expressots/core/next";

export const KEY = v5.token<string>("KEY");
export const beside = v5.createApp([v5.createModule([{ provide: KEY, useValue: "v5" }])]);
export const guard = v5.requireAuth();
export const guards = combineGuards;
export const failed = () => new AppError("no", 400);
export const logger = new Logger();
export const isOneError: boolean = v5.FrameworkError === FrameworkError;
if (!isOneError) throw new Error("There are two FrameworkErrors.");
`;

/** Run one step; an error says which, with the end of its output. */
async function step(what, [program, ...args], cwd, dest) {
  try {
    const { stdout } = await run(program, args, {
      cwd,
      timeout: STEP_TIMEOUT,
      maxBuffer: 64 * 2 ** 20,
      env: {
        ...process.env,
        COREPACK_ENABLE_DOWNLOAD_PROMPT: "0",
        COREPACK_ENABLE_STRICT: "0",
        YARN_ENABLE_IMMUTABLE_INSTALLS: "false",
        YARN_ENABLE_GLOBAL_CACHE: "false",
        YARN_CACHE_FOLDER: path.join(dest, "yarn-cache"),
        HUSKY: "0",
        SKIP_DB: "1",
      },
    });
    return stdout;
  } catch (error) {
    const { detail, tail } = failure(error);
    throw new Error(`${what}: ${detail}\n${error.stdout || tail}`);
  }
}

/** A copy of a project outside the monorepo, with this build's versions. */
function copy(from, name, dest, registry, core) {
  const dir = path.join(dest, name);
  fs.cpSync(path.join(ROOT, from), dir, {
    recursive: true,
    filter: (source) => !/^(node_modules|dist)$/.test(path.basename(source)),
  });
  const file = path.join(dir, "package.json");
  const pkg = readJson(file);
  for (const section of ["dependencies", "devDependencies"])
    for (const [dep, spec] of Object.entries(pkg[section] ?? {}))
      if (dep.startsWith("@expressots/"))
        pkg[section][dep] = pinned(spec, VERSION);
  if (core) pkg.dependencies["@expressots/core"] = core;
  delete pkg.packageManager;
  fs.writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`);
  fs.appendFileSync(
    path.join(dir, ".npmrc"),
    `\n@expressots:registry=${registry}\n`,
  );
  // An empty lockfile: this is a project, not a part of a folder above it.
  fs.writeFileSync(path.join(dir, "yarn.lock"), "");
  fs.writeFileSync(
    path.join(dir, ".yarnrc.yml"),
    `nodeLinker: node-modules
npmScopes: { expressots: { npmRegistryServer: "${registry}" } }
unsafeHttpWhitelist: ["127.0.0.1"]
`,
  );
  return dir;
}

const tsc = (...args) => [
  process.execPath,
  "node_modules/typescript/bin/tsc",
  ...["--incremental", "false", "--tsBuildInfoFile", "null"],
  ...args,
];

const freePort = () =>
  new Promise((resolve) => {
    const server = createServer().listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

/** Start the built project and ask it for its health. */
async function answers(dir) {
  const port = await freePort();
  const app = spawn(process.execPath, ["dist/src/main.js"], {
    cwd: dir,
    env: { ...process.env, PORT: String(port), NODE_ENV: "production" },
  });
  let output = "";
  for (const stream of [app.stdout, app.stderr])
    stream.on("data", (chunk) => (output += chunk));
  try {
    for (const until = Date.now() + 20_000; Date.now() < until;) {
      const response = await fetch(`http://127.0.0.1:${port}/api/health`).catch(
        () => undefined,
      );
      if (response?.ok && (await response.json()).status === "ok") return;
      if (app.exitCode !== null) break;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`It does not answer.\n${output.slice(-2000)}`);
  } finally {
    app.kill();
  }
}

/** The project with the line, and one package manager. */
async function aliased(manager, dest, registry) {
  const dir = copy(PROJECT, `v4-${manager}`, dest, registry, LINE);
  const does = (what, command) => step(what, command, dir, dest);
  await does("install", [...MANAGERS[manager], "install"]);
  await does("type check", tsc("--noEmit"));
  await does("build", [...MANAGERS[manager], "run", "build"]);
  await answers(dir);

  fs.writeFileSync(path.join(dir, "src/beside.ts"), BESIDE);
  await does(
    "v5 beside v4, with declarations",
    tsc("--declaration", "--outDir", "beside"),
  );
  await does("v5 beside v4, run", [process.execPath, "beside/src/beside.js"]);

  const copies = ["@expressots/compat", "@expressots/core"].map((name) => ({
    name,
    at: copiesOf(name, dir),
  }));
  for (const { name, at } of copies)
    if (at.length !== 1)
      throw new Error(`${at.length} copies of ${name}: ${at.join(", ")}`);
}

/** The project with core's version raised, as any other, and no line. */
async function forgotten(dest, registry) {
  const dir = copy(PROJECT, "forgotten", dest, registry, VERSION);
  await step("install", [...MANAGERS.npm, "install"], dir, dest);
  const output = await step("type check", tsc("--noEmit"), dir, dest).then(
    () => "",
    (error) => error.message,
  );
  if (!output.includes("npm:@expressots/compat@^5.0.0"))
    throw new Error(`The compiler does not name the line.\n${output}`);

  // With types unchecked, as in `expressots dev`, the adapter loads first.
  const adapter = JSON.stringify("@expressots/adapter-express");
  for (const [file, load] of [
    ["forgotten.cjs", `require(${adapter});`],
    ["forgotten.mjs", `import ${adapter};`],
  ]) {
    fs.writeFileSync(path.join(dir, file), load);
    const run = await step(file, [process.execPath, file], dir, dest).then(
      () => "",
      (error) => error.message,
    );
    if (
      !run.includes("EXP1012") ||
      !run.includes("npm:@expressots/compat@^5.0.0")
    )
      throw new Error(`${file} does not name the line.\n${run}`);
  }
}

async function typeChecks(from, dest, registry) {
  const dir = copy(from, from.replace("/", "-"), dest, registry);
  const install = ["install", "--ignore-scripts", "--no-frozen-lockfile"];
  await step("install", [...MANAGERS.pnpm, ...install], dir, dest);
  if (fs.existsSync(path.join(dir, "prisma")))
    await step("prisma", ["npx", "prisma", "generate"], dir, dest);
  const isLibrary = !fs.existsSync(path.join(dir, "tsconfig.json"));
  const project = isLibrary ? ["-p", "tsconfig.cjs.json"] : [];
  await step("type check", tsc("--noEmit", ...project), dir, dest);
}

const projectsIn = (top) =>
  fs
    .readdirSync(path.join(ROOT, top))
    .map((name) => `${top}/${name}`)
    .filter((dir) => fs.existsSync(path.join(ROOT, dir, "package.json")));

/**
 * An example of v5, as its README has it. `expressots check` reads .env, where
 * every setting that .env.example leaves open gets a random value. The tests
 * do not read it: they make their own, and see that there is no database.
 */
async function passes(from, dest, registry) {
  const dir = copy(from, from.replace("/", "-"), dest, registry);
  const example = path.join(dir, ".env.example");
  if (fs.existsSync(example))
    fs.writeFileSync(
      path.join(dir, ".env"),
      fs
        .readFileSync(example, "utf8")
        .replace(/(?<=^\w+=)$|(?<=^\w+=.*)replace-me/gm, () =>
          randomBytes(24).toString("hex"),
        ),
    );
  const does = (what, command) => step(what, command, dir, dest);
  await does("install", [...MANAGERS.npm, "install"]);
  if (fs.existsSync(path.join(dir, "prisma")))
    await does("prisma", ["npx", "prisma", "generate"]);
  await does("type check", tsc("--noEmit"));
  // One on micro alone has no application to check.
  if (dependenciesOf(from)["@expressots/core"])
    await does("npm run check", [...MANAGERS.npm, "run", "check"]);
  await does("npm test", [...MANAGERS.npm, "test"]);
  await does("build", [...MANAGERS.npm, "run", "build"]);
}

const dependenciesOf = (dir) =>
  readJson(path.join(ROOT, dir, "package.json")).dependencies;

/** Whether it has the line: a project of v5 has core itself, or micro alone. */
const hasLine = (dir) =>
  !!dependenciesOf(dir)["@expressots/core"]?.startsWith(
    "npm:@expressots/compat@",
  );

const isWorkspace = (dir) =>
  Object.values(dependenciesOf(dir)).some((spec) =>
    spec.startsWith("workspace:"),
  );

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { examples: { type: "boolean" } },
  });
  const managers = positionals.length ? positionals : Object.keys(MANAGERS);
  const unknown = managers.filter((name) => !MANAGERS[name]);
  if (unknown.length)
    throw new Error(
      `Unknown: ${unknown.join(", ")}. Take ${Object.keys(MANAGERS).join(", ")}.`,
    );

  const dest = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-line-"));
  console.log(`Projects and tarballs: ${dest}`);
  await packWorkspace(dest);
  const registry = await serveTarballs(dest);

  const examples = values.examples ? projectsIn("examples") : [];
  const queue = [
    ...managers.map((name) => [
      `${PROJECT} with the line, ${name}`,
      () => aliased(name, dest, registry.url),
    ]),
    [
      `${PROJECT} without it: the compiler names it`,
      () => forgotten(dest, registry.url),
    ],
    ...[...projectsIn("templates"), ...examples.filter(hasLine)].map((dir) => [
      `${dir} type-checks`,
      () => typeChecks(dir, dest, registry.url),
    ]),
    ...examples
      .filter((dir) => !hasLine(dir) && !isWorkspace(dir))
      .map((dir) => [
        `${dir} passes on v5`,
        () => passes(dir, dest, registry.url),
      ]),
  ];
  const work = async () => {
    for (let job = queue.shift(); job; job = queue.shift()) {
      const [name, check] = job;
      const start = Date.now();
      let result = "ok";
      try {
        await check();
      } catch (error) {
        process.exitCode = 1;
        result = `FAILED: ${error.message}`;
      }
      const seconds = Math.round((Date.now() - start) / 1000);
      console.log(`${name}: ${result} (${seconds} s)`);
    }
  };
  await Promise.all([work(), work(), work(), work()]);
  registry.close();
  if (!process.exitCode) fs.rmSync(dest, { recursive: true, force: true });
}

await main();
