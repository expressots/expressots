// Runs a small application in its own Node process against the BUILT
// packages (`lib/`), from a folder that has them installed.
//
// Some behaviour is decided outside what a test can reach from inside
// Jest: which build of core is loaded, how it finds optional packages,
// what the process writes to its output streams. Tests of that behaviour
// start a real process with this helper. Build before running them on
// their own; `pnpm test` does.

import { spawnSync } from "../../../../scripts/test-support/child-process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as ts from "typescript";

/** Root of the adapter-express package. */
export const packageRoot = path.resolve(__dirname, "..", "..");

/** What an application has installed by default, besides this package. */
export const defaultInstalled = ["@expressots/core", "class-validator", "class-transformer"];

/**
 * Create a folder that has this package and `installed` in its
 * `node_modules`, the way an application's folder does.
 */
export function createApplicationFolder(installed: Array<string> = defaultInstalled): string {
  if (!fs.existsSync(path.join(packageRoot, "lib", "cjs", "index.js"))) {
    throw new Error("lib/ is missing: build the package before running this test.");
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-app-"));
  const link = (name: string, target: string): void => {
    const destination = path.join(dir, "node_modules", name);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.symlinkSync(target, destination, "junction");
  };
  link("@expressots/adapter-express", packageRoot);
  // What core depends on is there too, and what compat does, which holds v4's
  // core: npm puts it all beside core.
  const core = fs.realpathSync(path.join(packageRoot, "node_modules", "@expressots", "core"));
  const from = [packageRoot, core, path.join(core, "node_modules", "@expressots", "compat")];
  for (const name of installed) {
    const found = from.map((root) => path.join(root, "node_modules", name)).find(fs.existsSync);
    if (!found) throw new Error(`${name} is not installed for this package or for core.`);
    link(name, fs.realpathSync(found));
  }
  return dir;
}

/** Compile application source as the framework's users compile theirs. */
export function compileApplication(source: string, module: ts.ModuleKind): string {
  return ts.transpileModule(source, {
    compilerOptions: {
      module,
      target: ts.ScriptTarget.ES2021,
      // Legacy decorators, with parameter types emitted so the class of
      // a handler's parameter can be read at runtime.
      experimentalDecorators: true,
      emitDecoratorMetadata: true,
      esModuleInterop: true,
    },
  }).outputText;
}

export interface ApplicationRun {
  /** Files of the application, by name. */
  files: Record<string, string>;
  /** Arguments for `node`, run in the application's folder. */
  command: Array<string>;
  /** Environment variables added to this process's own. */
  env?: Record<string, string>;
  /** Packages the application has installed. */
  installed?: Array<string>;
  /** JSON files the application leaves in its folder, to read back. */
  collect?: Array<string>;
}

export interface ApplicationResult {
  stdout: string;
  stderr: string;
  /** Exit status of the process, `null` when it was killed. */
  status: number | null;
  /** Parsed content of `results.json`, when the application wrote one. */
  results: unknown;
  /** Parsed content of each file named in `collect` that was written. */
  collected: Record<string, unknown>;
}

/**
 * The environment for an application's process. It must not think it is one of
 * this run's workers, nor inherit settings that change what it prints.
 */
export function applicationEnvironment(added: Record<string, string> = {}): NodeJS.ProcessEnv {
  const {
    JEST_WORKER_ID: _worker,
    NO_COLOR: _noColor,
    FORCE_COLOR: _forceColor,
    EXPRESSOTS_LOG: _log,
    ...env
  } = process.env;
  return { ...env, NODE_ENV: "test", ...added };
}

/**
 * Run an application to completion and collect what it wrote.
 *
 * The application starts from a file. `node -e` would not do: it defines
 * `require` as a global, which hides faults that only show where there is
 * none (an ES module).
 */
export function runApplication(run: ApplicationRun): ApplicationResult {
  const dir = createApplicationFolder(run.installed);
  try {
    for (const [name, content] of Object.entries(run.files)) {
      fs.writeFileSync(path.join(dir, name), content);
    }
    const child = spawnSync(process.execPath, run.command, {
      cwd: dir,
      encoding: "utf-8",
      timeout: 60_000,
      env: applicationEnvironment(run.env),
    });
    const readJson = (name: string): unknown => {
      const file = path.join(dir, name);
      return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf-8")) : undefined;
    };
    const collected: Record<string, unknown> = {};
    for (const name of run.collect ?? []) {
      const content = readJson(name);
      if (content !== undefined) collected[name] = content;
    }
    return {
      stdout: child.stdout,
      stderr: child.stderr,
      status: child.status,
      results: readJson("results.json"),
      collected,
    };
  } finally {
    removeApplicationFolder(dir);
  }
}

/** Block this thread for `ms` milliseconds. */
function pause(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/**
 * Remove an application's folder once its process has exited.
 *
 * On Windows the folder stays locked for a moment after that: a
 * development run watches it and keeps Studio's database in it, and
 * removing it then fails with EBUSY. The removal is tried again every
 * 100 ms, for up to 30 seconds. `rmSync` has options for this, but the
 * wait they gave on Windows was too short to outlast the lock.
 *
 * A folder that is still locked after 30 seconds is held by something
 * that should not be running, and that is reported as the failure it is.
 */
export function removeApplicationFolder(dir: string): void {
  const started = Date.now();
  for (;;) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
      break;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      const locked = code === "EBUSY" || code === "EPERM" || code === "ENOTEMPTY";
      if (!locked || Date.now() - started > 30_000) throw error;
      pause(100);
    }
  }
  const waited = Date.now() - started;
  if (waited > 2_000) {
    // Worth knowing about before it becomes a failure.
    console.warn(
      `Removing ${dir} took ${waited} ms: the folder stayed locked after its process exited.`,
    );
  }
}
