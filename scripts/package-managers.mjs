/**
 * package-managers.mjs
 *
 * What a person does after `expressots new`, with each package manager: a new
 * project from templates/, with tarballs of this build instead of the versions
 * on npm, is installed, built and tested. Then it has to hold one copy of
 * @expressots/core. With two, TypeScript refuses the project ("Types have
 * separate declarations of a private property"), and each copy has its own
 * registries.
 *
 *   pnpm build && pnpm test:package-managers
 *   pnpm test:package-managers npm yarn@4.9.2 yarn@4.19.0+pnp
 *
 * npm and bun are the ones on PATH, corepack brings the others. Yarn's
 * Plug'n'Play (+pnp) needs Node 24: on Node 20 and 22, jest and the CLI cannot
 * read a TypeScript config there. It needs the network, and does not run on
 * Windows. `pnpm test` runs one of them, see package-managers.test.mjs.
 */
import { execFile } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { failure } from "./release/exec.mjs";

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
  "yarn@4.19.0+pnp",
  "bun",
];

/** The arguments of `expressots new` for each starter. */
export const STARTERS = {
  application: ["-t", "application", "-s", "api"],
  "v5-preview": ["--preview"],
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
const start = (program, args, cwd, env) =>
  run(program, args, {
    cwd,
    env: { ...ENV, ...env },
    maxBuffer: 64 * 2 ** 20,
  });

const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));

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
    .filter(({ pkg }) => !pkg.private && pkg.name.startsWith("@expressots/"));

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

/** Take @expressots/* from the tarballs, also below other packages. */
function linkTarballs(dir, manager, version, packed) {
  const file = path.join(dir, "package.json");
  const pkg = readJson(file);
  for (const section of ["dependencies", "devDependencies"])
    for (const name of Object.keys(pkg[section]))
      if (packed[name]) pkg[section][name] = packed[name];

  // bun reads `resolutions` only when there are no `overrides`.
  if (manager === "npm" || manager === "bun")
    pkg.overrides = { ...pkg.overrides, ...packed };
  else if (manager === "pnpm")
    fs.appendFileSync(
      path.join(dir, "pnpm-workspace.yaml"),
      `\noverrides: ${JSON.stringify(packed)}\n`,
    );
  else pkg.resolutions = packed;

  if (manager === "yarn") {
    const [number, linker] = version.split("+");
    pkg.packageManager = `yarn@${number}`;
    // An empty lockfile: this is a project, not a part of a folder above it.
    fs.writeFileSync(path.join(dir, "yarn.lock"), "");
    fs.writeFileSync(
      path.join(dir, ".yarnrc.yml"),
      `nodeLinker: ${linker ?? "node-modules"}\n`,
    );
  }
  fs.writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`);
}

/** Where the copies of a package are that a project installed. */
export function copiesOf(name, dir) {
  const pnp = path.join(dir, ".pnp.cjs");
  if (fs.existsSync(pnp)) {
    // Yarn's Plug'n'Play has no node_modules. What the application reaches
    // counts: the list also has an unused entry for each package with peers.
    // Each place is one copy, also when two lead to the same archive.
    const api = createRequire(pnp)(pnp);
    const seen = new Set();
    const copies = [];
    const walk = (locator) => {
      const id = `${locator.name}@${locator.reference}`;
      if (seen.has(id)) return;
      seen.add(id);
      const info = api.getPackageInformation(locator);
      if (locator.name === name) copies.push(info.packageLocation);
      for (const [dependency, reference] of info.packageDependencies)
        if (reference) walk(api.getLocator(dependency, reference));
    };
    walk(api.topLevel);
    return copies;
  }
  const [scope, base] = name.split("/");
  const parent = path.join("node_modules", scope);
  // Links are not followed, so pnpm's store below node_modules counts once.
  return fs
    .readdirSync(path.join(dir, "node_modules"), {
      recursive: true,
      withFileTypes: true,
    })
    .filter(
      (entry) =>
        entry.isDirectory() &&
        entry.name === base &&
        entry.parentPath.endsWith(parent),
    )
    .map((entry) => path.join(entry.parentPath, entry.name));
}

/**
 * One starter with one package manager. Returns the copies of core and micro.
 * Throws when a step fails; the project stays in `dest`.
 */
export async function tryStarter(starter, spec, packed, dest) {
  const [manager, version] = spec.split("@");
  const name = `${starter}-${spec.replace(/\W+/g, "-")}`;
  const dir = path.join(dest, name);
  const args = ["new", name, ...STARTERS[starter], "-p", manager, "-d", dest];
  await start(process.execPath, [CLI, ...args], dest, SCAFFOLD);
  linkTarballs(dir, manager, version ?? "", packed);

  const [program, ...first] = !version
    ? [manager]
    : manager === "yarn"
      ? ["corepack", "yarn"]
      : ["corepack", spec];
  for (const step of [["install"], ["run", "build"], ["run", "test"]]) {
    try {
      await start(program, [...first, ...step], dir);
    } catch (error) {
      const { tail } = failure(error);
      throw new Error(`${spec}, ${starter}: ${step.join(" ")}\n${tail}`);
    }
  }
  return {
    core: copiesOf("@expressots/core", dir),
    micro: copiesOf("@expressots/micro", dir),
  };
}

async function main(specs) {
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-pm-"));
  console.log(`Projects and tarballs: ${dest}`);
  const packed = await packWorkspace(dest);
  const queue = [...specs];
  const work = async () => {
    for (let spec = queue.shift(); spec; spec = queue.shift())
      for (const starter of Object.keys(STARTERS)) {
        let result;
        try {
          const { core, micro } = await tryStarter(starter, spec, packed, dest);
          const one = core.length === 1 && micro.length === 1;
          if (!one) process.exitCode = 1;
          result = `${one ? "ok" : "FAILED"}, copies of core: ${core.length}, of micro: ${micro.length}`;
        } catch (error) {
          process.exitCode = 1;
          result = `FAILED: ${error.message}`;
        }
        console.log(`${spec}, ${starter}: ${result}`);
      }
  };
  await Promise.all([work(), work(), work()]);
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  await main(process.argv.length > 2 ? process.argv.slice(2) : MANAGERS);
