// `nodeRequire` in both module formats.
//
// The package ships a CJS build and an ESM build from the same source.
// Jest runs the source as CJS, so the first group covers that directly.
// The second group compiles the file to an ES module and runs it with
// Node, because that is the build where it used to throw for every
// specifier.

import { spawnSync } from "../../../../scripts/test-support/child-process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as ts from "typescript";
import {
  appRequire,
  entryRequire,
  isInstalled,
  nodeRequire,
  requireInstalled,
} from "./node-require";

describe("nodeRequire in the CJS build", () => {
  it("loads a Node built-in", () => {
    const loaded = nodeRequire<typeof import("node:fs")>("node:fs");

    expect(typeof loaded.readFileSync).toBe("function");
  });

  it("loads an installed optional peer", () => {
    const loaded = nodeRequire<{ validate: unknown }>("class-validator");

    expect(typeof loaded.validate).toBe("function");
  });

  it("throws MODULE_NOT_FOUND for a package that is not installed", () => {
    expect(() => nodeRequire("expressots-package-that-does-not-exist")).toThrow(
      expect.objectContaining({ code: "MODULE_NOT_FOUND" }),
    );
  });

  it("resolves from the working directory through appRequire", () => {
    const resolved = appRequire().resolve("class-validator");

    expect(resolved).toContain("class-validator");
  });
});

describe("a package beside the entry file, with another working directory", () => {
  const entry = process.argv[1];
  let dir: string;

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "node-require-entry-"));
    const packageDir = path.join(dir, "app", "node_modules", "beside-entry");
    fs.mkdirSync(packageDir, { recursive: true });
    fs.writeFileSync(path.join(packageDir, "index.js"), "module.exports = 7;");
    fs.writeFileSync(path.join(dir, "app", "main.js"), "");
    fs.symlinkSync(path.join(dir, "app", "main.js"), path.join(dir, "link.js"));
  });

  afterEach(() => {
    process.argv[1] = entry;
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it.each(["app/main.js", "link.js"])("is found from %s", (file) => {
    expect(isInstalled("beside-entry")).toBe(false);
    process.argv[1] = path.join(dir, file);
    expect(isInstalled("beside-entry")).toBe(true);
    expect(requireInstalled("beside-entry")).toBe(7);
  });

  it("is not there without an entry file, or with one that is gone", () => {
    process.argv.length = 1;
    expect(entryRequire()).toBeUndefined();
    process.argv[1] = path.join(dir, "gone.js");
    expect(isInstalled("beside-entry")).toBe(false);
    expect(() => requireInstalled("beside-entry")).toThrow("beside-entry");
  });
});

describe("nodeRequire in the ESM build", () => {
  let dir: string;

  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "node-require-esm-"));
    const source = fs.readFileSync(
      path.join(__dirname, "node-require.ts"),
      "utf-8",
    );
    const compiled = ts.transpileModule(source, {
      compilerOptions: {
        module: ts.ModuleKind.ESNext,
        target: ts.ScriptTarget.ES2022,
      },
    });
    fs.writeFileSync(path.join(dir, "node-require.mjs"), compiled.outputText);
    fs.writeFileSync(
      path.join(dir, "runner.mjs"),
      [
        'import { appRequire, nodeRequire } from "./node-require.mjs";',
        "const attempt = (action) => {",
        "  try { return action(); }",
        "  catch (error) { return `threw ${error.constructor.name}: ${error.code ?? error.message}`; }",
        "};",
        "console.log(JSON.stringify({",
        '  hasRequire: typeof require !== "undefined",',
        '  builtin: attempt(() => typeof nodeRequire("node:fs").readFileSync),',
        '  optionalPeer: attempt(() => typeof nodeRequire("class-validator").validate),',
        '  missing: attempt(() => nodeRequire("expressots-package-that-does-not-exist")),',
        '  appResolve: attempt(() => appRequire().resolve("class-validator").includes("class-validator")),',
        "}));",
      ].join("\n"),
    );
  });

  afterAll(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  /** Run the compiled module with the package directory as the app. */
  function runAsEsm(): Record<string, unknown> {
    const result = spawnSync(process.execPath, [path.join(dir, "runner.mjs")], {
      cwd: process.cwd(),
      encoding: "utf-8",
    });
    if (result.status !== 0) {
      throw new Error(`runner failed:\n${result.stderr}`);
    }
    return JSON.parse(result.stdout) as Record<string, unknown>;
  }

  it("runs where there is no require in scope", () => {
    expect(runAsEsm().hasRequire).toBe(false);
  }, 130_000);

  it("loads a Node built-in", () => {
    expect(runAsEsm().builtin).toBe("function");
  }, 130_000);

  it("loads an installed optional peer", () => {
    expect(runAsEsm().optionalPeer).toBe("function");
  }, 130_000);

  it("reports a missing package as MODULE_NOT_FOUND, not a syntax error", () => {
    expect(runAsEsm().missing).toBe("threw Error: MODULE_NOT_FOUND");
  }, 130_000);

  it("resolves from the working directory through appRequire", () => {
    expect(runAsEsm().appResolve).toBe(true);
  }, 130_000);

  // An application lists this package as @expressots/core, or beside v5's.
  it.each([
    ["under the name @expressots/core", "core", false],
    ["under its own name, beside v5's core", "compat", true],
  ])(
    "finds what only this package can see, %s",
    (_as, name, besideV5) => {
      const app = path.join(dir, name);
      const write = (file: string, content: string): void => {
        const target = path.join(app, "node_modules", file);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, content);
      };
      const own = `@expressots/${name}`;
      write(
        `${own}/package.json`,
        '{"exports":{".":"./i.js","./di":"./i.js"}}',
      );
      write(`${own}/i.js`, "");
      write(`${own}/node_modules/only-here/index.js`, "module.exports = 42;");
      if (besideV5) {
        write("@expressots/core/package.json", '{"exports":{".":"./i.js"}}');
        write("@expressots/core/i.js", "");
      }
      fs.writeFileSync(
        path.join(dir, "own.mjs"),
        'import { nodeRequire } from "./node-require.mjs";\nconsole.log(nodeRequire("only-here"));',
      );
      const run = spawnSync(process.execPath, [path.join(dir, "own.mjs")], {
        cwd: app,
        encoding: "utf-8",
      });
      expect(run.stderr).toBe("");
      expect(run.stdout.trim()).toBe("42");
    },
    130_000,
  );
});
