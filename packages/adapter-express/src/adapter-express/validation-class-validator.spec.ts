// Validation of a body typed with a class-validator class, end to end.
//
// A real application is started with `addValidation()` and sent requests
// over HTTP, with the real class-validator and class-transformer packages.
// It runs three ways: as a CommonJS application, as an ES module, and
// inside Jest, which is how the application template tests itself.
//
// None of the three used to validate:
//
// - CommonJS: the adapter loaded `ClassValidatorAdapter` with a dynamic
//   `import("@expressots/core")`, which from the CJS build loads core's
//   ESM build as a second copy of the framework.
// - ES module: core's ESM build could not load optional packages at all.
//   Its two ways of finding one both failed there: one called a `require`
//   that only exists in CommonJS, the other read `import.meta` through
//   `eval`, which is a syntax error.
// - Jest: it refuses any `import()` made by the code it runs, so the
//   application did not start.
//
// In the first two the framework concluded the packages were absent,
// skipped validation and let the request through.
//
// The application runs in its own process against the BUILT packages
// (`lib/`), from a folder that has them installed, because that is where
// the fault was: which build of core gets loaded, and how it finds
// packages, are both decided by the module system. Build before running
// this file on its own; `pnpm test` does.

import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as ts from "typescript";

const packageRoot = path.resolve(__dirname, "..", "..");

/** What the application has installed, besides this package. */
const installed = ["@expressots/core", "class-validator", "class-transformer"];

/**
 * Create a folder that has this package and `installed` in its
 * `node_modules`, the way an application's folder does.
 */
function createApplicationFolder(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-validation-app-"));
  const link = (name: string, target: string): void => {
    const destination = path.join(dir, "node_modules", name);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.symlinkSync(target, destination, "junction");
  };
  link("@expressots/adapter-express", packageRoot);
  for (const name of installed) {
    link(name, fs.realpathSync(path.join(packageRoot, "node_modules", name)));
  }
  return dir;
}

const application = `
import { AppExpress, body, controller, Post } from "@expressots/adapter-express";
import { createTestApp, CreateModule } from "@expressots/core";
import { IsString, MinLength } from "class-validator";

class CreateUserDto {
  @IsString()
  @MinLength(5)
  nickname!: string;
}

@controller("/users")
class UserController {
  @Post("/") create(@body() dto: CreateUserDto) {
    return { saved: dto.nickname };
  }
}

class App extends AppExpress {
  private readonly modules = this.configContainer([CreateModule([UserController])]);
  globalConfiguration() {}
  async configureServices() {
    this.Middleware.parse();
    this.Middleware.addValidation();
  }
  async postServerInitialization() {}
  async serverShutdown() {}
}

/** Start the application, send it three bodies, and report the replies. */
export async function run() {
  const testApp = await createTestApp(App, { autoCleanup: false });
  const post = async (payload: unknown) => {
    const response = await fetch(testApp.baseUrl + "/users", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    return { status: response.status, text: await response.text() };
  };
  try {
    return {
      valid: await post({ nickname: "adalovelace" }),
      tooShort: await post({ nickname: "ab" }),
      missing: await post({}),
    };
  } finally {
    await testApp.cleanup();
  }
}
`;

/** Compile the application as the framework's users compile theirs. */
function compileApplication(module: ts.ModuleKind): string {
  return ts.transpileModule(application, {
    compilerOptions: {
      module,
      target: ts.ScriptTarget.ES2021,
      // Legacy decorators, with parameter types emitted so the class of
      // the body can be read at runtime.
      experimentalDecorators: true,
      emitDecoratorMetadata: true,
      esModuleInterop: true,
    },
  }).outputText;
}

const saveAndExit = `.then(
  (results) => {
    fs.writeFileSync("results.json", JSON.stringify(results));
    process.exit(0);
  },
  (error) => {
    console.error(error);
    process.exit(1);
  },
);`;

interface Runner {
  /** How the application is run, for the name of the test. */
  name: string;
  /** Files of the application, by name. */
  files: Record<string, string>;
  /** Arguments for `node`, run in the application's folder. */
  command: Array<string>;
}

// Each runner starts from a file. `node -e` would not do: it defines
// `require` as a global, which is exactly what the ESM build was missing,
// and hides the fault this test exists to catch.
const runners: Array<Runner> = [
  {
    name: "a CommonJS application",
    files: {
      "app.cjs": compileApplication(ts.ModuleKind.CommonJS),
      "main.cjs": `const fs = require("node:fs");\nrequire("./app.cjs").run()${saveAndExit}`,
    },
    command: ["main.cjs"],
  },
  {
    name: "an ES module application",
    files: {
      "app.mjs": compileApplication(ts.ModuleKind.ESNext),
      "main.mjs": `import * as fs from "node:fs";\nimport { run } from "./app.mjs";\nrun()${saveAndExit}`,
    },
    command: ["main.mjs"],
  },
  {
    name: "a CommonJS application tested with Jest",
    files: {
      "app.cjs": compileApplication(ts.ModuleKind.CommonJS),
      "app.test.js": [
        'const fs = require("node:fs");',
        'test("the application answers", async () => {',
        '  const results = await require("./app.cjs").run();',
        '  fs.writeFileSync("results.json", JSON.stringify(results));',
        "}, 30000);",
      ].join("\n"),
      "jest.config.json": JSON.stringify({ testEnvironment: "node", transform: {} }),
    },
    command: [
      path.join(path.dirname(require.resolve("jest/package.json")), "bin", "jest.js"),
      "--ci",
      "--runInBand",
      "--watchman=false",
    ],
  },
];

interface Reply {
  status: number;
  text: string;
}

describe.each(runners)(
  "a body typed with a class-validator class, in $name",
  ({ files, command }) => {
    let output = "";
    let results: Record<"valid" | "tooShort" | "missing", Reply>;

    beforeAll(() => {
      if (!fs.existsSync(path.join(packageRoot, "lib", "cjs", "index.js"))) {
        throw new Error("lib/ is missing: build the package before running this test.");
      }

      const dir = createApplicationFolder();
      try {
        for (const [name, content] of Object.entries(files)) {
          fs.writeFileSync(path.join(dir, name), content);
        }
        // The inner process must not think it is one of this run's workers.
        const { JEST_WORKER_ID: _worker, ...env } = process.env;
        const run = spawnSync(process.execPath, command, {
          cwd: dir,
          encoding: "utf-8",
          timeout: 60_000,
          env: { ...env, NODE_ENV: "test", NO_COLOR: "1" },
        });
        output = `${run.stdout}\n${run.stderr}`;
        const saved = path.join(dir, "results.json");
        if (!fs.existsSync(saved)) {
          throw new Error(`the application did not report results:\n${output}`);
        }
        results = JSON.parse(fs.readFileSync(saved, "utf-8"));
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }, 90_000);

    it("finds the installed validation packages", () => {
      expect(output).not.toContain("Package [class-validator]");
      expect(output).not.toContain("Package [class-transformer]");
    });

    it("accepts a body that satisfies the class's rules", () => {
      expect(results.valid.status).toBe(201);
      expect(JSON.parse(results.valid.text)).toEqual({ saved: "adalovelace" });
    });

    it("rejects a body that breaks a rule, naming the field", () => {
      expect(results.tooShort.status).toBe(400);
      expect(results.tooShort.text).toContain("nickname");
    });

    it("rejects a body that leaves a required field out", () => {
      expect(results.missing.status).toBe(400);
      expect(results.missing.text).toContain("nickname");
    });
  },
);
