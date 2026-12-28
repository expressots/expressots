/**
 * package-managers.mjs
 *
 * What a person does after `expressots new`, with each package manager: a new
 * project from templates/, with tarballs of this build instead of the versions
 * on npm, is installed, built and tested. Then it has to hold one copy of
 * @expressots/core, and a v4 one one of @expressots/compat. With two, TypeScript refuses the project ("Types have
 * separate declarations of a private property"), and each copy has its own
 * registries.
 *
 *   pnpm build && pnpm test:package-managers
 *   pnpm test:package-managers npm yarn@4.9.2
 *
 * npm and bun are the ones on PATH, corepack brings the others. It needs the
 * network and does not run on Windows, so it is no part of `pnpm test`.
 */
import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { serveTarballs } from "./registry.mjs";
import { failure } from "./release/exec.mjs";
import { addressesFor, pinned } from "./release/steps.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLI = path.join(ROOT, "packages/cli/bin/cli.js");
const run = promisify(execFile);

const MANAGERS = [
  "npm",
  "pnpm@10.14.0",
  "pnpm@11.29.1",
  "pnpm@12.30.1",
  "yarn@1.22.22",
  "yarn@4.19.0",
  "bun",
];

/** The arguments of `expressots new` for each starter. */
export const STARTERS = {
  application: ["--compat"],
  "v5-preview": [],
};

const ENV = {
  ...process.env,
  COREPACK_ENABLE_DOWNLOAD_PROMPT: "0",
  COREPACK_ENABLE_STRICT: "0",
  YARN_ENABLE_IMMUTABLE_INSTALLS: "false",
};
/** Only for `expressots new`: the project's own commands run without them. */
const SCAFFOLD = {
  EXPRESSOTS_DEV: "1",
  EXPRESSOTS_SKIP_INSTALL: "1",
  EXPRESSOTS_USE_LOCAL_TEMPLATES: "1",
};
/** Longer than any step takes with an empty cache. */
const STEP_TIMEOUT = 5 * 60_000;
const start = (program, args, cwd, env) =>
  run(program, args, {
    cwd,
    timeout: STEP_TIMEOUT,
    env: { ...ENV, ...env },
    maxBuffer: 64 * 2 ** 20,
  });

export const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

/** Pack every public package. Returns its name -> `file:` address. */
export async function packWorkspace(dest) {
  const packages = ["packages", "apps"]
    .flatMap((group) =>
      fs
        .readdirSync(path.join(ROOT, group))
        .map((entry) => path.join(ROOT, group, entry)),
    )
    .filter((dir) => fs.existsSync(path.join(dir, "package.json")))
    .map((dir) => ({ dir, pkg: readJson(path.join(dir, "package.json")) }))
    .filter(({ pkg }) => pkg.name.startsWith("@expressots/") && !pkg.private);

  const packed = {};
  for (const { dir, pkg } of packages) {
    if (pkg.main && !fs.existsSync(path.join(dir, pkg.main)))
      throw new Error(`${pkg.name} is not built. Run pnpm build first.`);
    await start("pnpm", ["pack", "--pack-destination", dest], dir);
    const file = `${pkg.name.slice(1).replace("/", "-")}-${pkg.version}.tgz`;
    packed[pkg.name] = `file:${path.join(dest, file)}`;
  }
  return packed;
}

/**
 * Take @expressots/* from a registry on localhost, by version. For Bun, whose
 * `overrides` reach no dependency with an alias: compat's `@expressots/core-v5`
 * would be the core of that version on npm.
 */
function useRegistry(dir, packed, registry) {
  const file = path.join(dir, "package.json");
  const pkg = readJson(file);
  for (const section of ["dependencies", "devDependencies"])
    for (const [name, spec] of Object.entries(pkg[section]))
      if (packed[name]) {
        const [, version] = /-(\d[^/\\]*)\.tgz$/.exec(packed[name]);
        pkg[section][name] = pinned(spec, version);
      }
  fs.writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`);
  fs.appendFileSync(
    path.join(dir, ".npmrc"),
    `\n@expressots:registry=${registry}\n`,
  );
}

/** Take @expressots/* from the tarballs, also below other packages. */
function linkTarballs(dir, manager, version, tarballs) {
  const file = path.join(dir, "package.json");
  const pkg = readJson(file);
  const packed = addressesFor(pkg, tarballs);
  for (const section of ["dependencies", "devDependencies"])
    for (const name of Object.keys(pkg[section]))
      if (packed[name]) pkg[section][name] = packed[name];

  if (manager === "npm") pkg.overrides = { ...pkg.overrides, ...packed };
  else if (manager === "pnpm")
    fs.appendFileSync(
      path.join(dir, "pnpm-workspace.yaml"),
      `\noverrides: ${JSON.stringify(packed)}\n`,
    );
  else pkg.resolutions = packed;

  if (manager === "yarn") {
    pkg.packageManager = `yarn@${version}`;
    // An empty lockfile: this is a project, not a part of a folder above it.
    fs.writeFileSync(path.join(dir, "yarn.lock"), "");
    // As `expressots new` writes it for the Yarn on PATH, here for this one.
    fs.writeFileSync(
      path.join(dir, ".yarnrc.yml"),
      "nodeLinker: node-modules\n",
    );
  }
  fs.writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`);
}

/**
 * Where the copies of a package are that a project installed, whatever name
 * they have there: a v4 project has @expressots/compat as @expressots/core.
 */
export function copiesOf(name, dir) {
  const parent = path.join("node_modules", "@expressots");
  // Links are not followed, so pnpm's store below node_modules counts once.
  return fs
    .readdirSync(path.join(dir, "node_modules"), {
      recursive: true,
      withFileTypes: true,
    })
    .filter((entry) => entry.isDirectory() && entry.parentPath.endsWith(parent))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .filter((copy) => readJson(path.join(copy, "package.json")).name === name);
}

/**
 * One starter with one package manager. `registry` is the address of one with
 * the same tarballs, for Bun. Returns the copies of core, compat and
 * micro.
 * Throws when a step fails; the project stays in `dest`.
 */
export async function tryStarter(starter, spec, packed, dest, registry) {
  const [manager, version] = spec.split("@");
  const name = `${starter}-${spec.replace(/\W+/g, "-")}`;
  const dir = path.join(dest, name);
  const args = ["new", name, ...STARTERS[starter], "-p", manager, "-d", dest];
  await start(process.execPath, [CLI, ...args], dest, SCAFFOLD);
  if (manager === "bun") useRegistry(dir, packed, registry);
  else linkTarballs(dir, manager, version ?? "", packed);

  const [program, ...first] = !version
    ? [manager]
    : manager === "yarn"
      ? ["corepack", "yarn"]
      : ["corepack", spec];
  // Yarn 1 keeps a tarball by its path from the project, also that of an older
  // build, so each run has its own cache.
  const env = { YARN_CACHE_FOLDER: path.join(dest, "yarn-cache") };
  for (const args of [["install"], ["run", "build"], ["run", "test"]]) {
    try {
      await start(program, [...first, ...args], dir, env);
    } catch (error) {
      const { detail, tail } = failure(error);
      const step = `${args.join(" ")}: ${detail}`;
      throw new Error(`${step}\n${tail}`);
    }
  }
  return {
    core: copiesOf("@expressots/core", dir),
    compat: copiesOf("@expressots/compat", dir),
    micro: copiesOf("@expressots/micro", dir),
  };
}

async function main(specs) {
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-pm-"));
  console.log(`Projects and tarballs: ${dest}`);
  const packed = await packWorkspace(dest);
  const registry = await serveTarballs(dest);
  const queue = [...specs];
  const work = async () => {
    for (let spec = queue.shift(); spec; spec = queue.shift())
      for (const starter of Object.keys(STARTERS)) {
        let result;
        try {
          const copies = Object.entries(
            await tryStarter(starter, spec, packed, dest, registry.url),
          );
          // A v5 application has nothing of v4.
          const one = copies.every(
            ([name, dirs]) =>
              dirs.length ===
              (name === "compat" && starter === "v5-preview" ? 0 : 1),
          );
          if (!one) process.exitCode = 1;
          result = `${one ? "ok" : "FAILED"}, copies: ${copies.map(([name, dirs]) => `${dirs.length} of ${name}`).join(", ")}`;
        } catch (error) {
          process.exitCode = 1;
          result = `FAILED: ${error.message}`;
        }
        console.log(`${spec}, ${starter}: ${result}`);
      }
  };
  await Promise.all([work(), work(), work()]);
  registry.close();
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  await main(process.argv.length > 2 ? process.argv.slice(2) : MANAGERS);
