// What a project gets from the package's entries: v5 at the root, and the
// alias to take for a v4 project that was updated without it.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as ts from "typescript";
import {
  frameworkErrorCodes,
  type FrameworkErrorCode,
  type FrameworkErrorCodeInfo,
} from "./diagnostics/index";
import * as core from "./index";
import * as next from "./next/index";
import * as testing from "./testing/index";

const root = join(__dirname, "..");
const ALIAS = '"@expressots/core": "npm:@expressots/compat@^5.0.0"';
/** A plain `npm install` keeps core 5: both are the same version to it. */
const WITH_NPM = "npm install @expressots/core@npm:@expressots/compat@5";
const V4_NAMES = ["AppContainer", "CreateModule", "bootstrap", "loadEnvSync"];

it("has v5 at its root, as at /next, and the v4 names it explains", () => {
  const names = Object.keys(next);
  expect(names).toContain("createApp");
  expect(Object.keys(core).sort()).toEqual([...names, ...V4_NAMES].sort());
  for (const name of names)
    expect(core[name as keyof typeof next]).toBe(
      next[name as keyof typeof next],
    );
  const { exports } = JSON.parse(
    readFileSync(join(root, "package.json"), "utf8"),
  );
  expect(exports["./next"]).toEqual(exports["."]);
});

it("needs @expressots/micro and nothing else", () => {
  const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  expect(Object.keys(manifest.dependencies)).toEqual(["@expressots/micro"]);
  expect(manifest.peerDependencies).toBeUndefined();
});

describe("a v4 project without the alias", () => {
  /** The errors of a file, against this package's source. */
  function compile(code: string): Array<string> {
    // TypeScript asks its host for names with "/", on Windows too.
    const file = join(__dirname, "forgotten-alias.ts").replace(/\\/g, "/");
    const options: ts.CompilerOptions = {
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
      moduleResolution: ts.ModuleResolutionKind.Node10,
      experimentalDecorators: true,
      types: ["node"],
      baseUrl: root,
      paths: {
        "@expressots/core": ["src/index.ts"],
        "@expressots/core/testing": ["src/testing/index.ts"],
      },
    };
    const host = ts.createCompilerHost(options);
    const { getSourceFile, fileExists } = host;
    host.fileExists = (name) => name === file || fileExists(name);
    host.getSourceFile = (name, version) =>
      name === file
        ? ts.createSourceFile(name, code, version)
        : getSourceFile(name, version);
    const program = ts.createProgram([file], options, host);
    return program
      .getSemanticDiagnostics(program.getSourceFile(file))
      .map((error) => ts.flattenDiagnosticMessageText(error.messageText, "\n"));
  }

  it("reads the line to change from the compiler, once per name", () => {
    const errors = compile(`
import { AppContainer, bootstrap, CreateModule, loadEnvSync } from "@expressots/core";
import { setupExpressoTSMatchers } from "@expressots/core/testing";
loadEnvSync();
loadEnvSync({ files: { development: ".env" } });
CreateModule([class {}]);
void bootstrap(class {}, { port: 3000 });
setupExpressoTSMatchers();
export const config: AppContainer = new AppContainer(class {});
`);
    expect(errors.length).toBeGreaterThanOrEqual(6);
    for (const error of errors) {
      expect(error).toContain(ALIAS.replace(/"/g, "'"));
      expect(error).toContain(WITH_NPM);
      expect(error).toContain("npx expressots upgrade");
    }
  }, 30_000); // a whole type check, slow on a cold machine

  it("reads the same in the EXP1012 a call throws", () => {
    const v4 = { ...core, ...testing } as unknown as Record<
      string,
      new () => unknown
    >;
    for (const name of [...V4_NAMES, "setupExpressoTSMatchers"]) {
      let error: unknown;
      try {
        new v4[name]();
      } catch (thrown) {
        error = thrown;
      }
      expect(error).toBeInstanceOf(core.FrameworkError);
      expect(error).toMatchObject({ code: "EXP1012" });
      expect((error as Error).message).toContain(name);
      expect((error as Error).message).toContain(ALIAS);
      expect((error as Error).message).toContain(WITH_NPM);
    }
  });

  it("reads it from createTestApp() with an AppExpress class", async () => {
    class App {}
    const failed = testing.createTestApp(App as unknown as core.App);
    await expect(failed).rejects.toMatchObject({ code: "EXP1012" });
    await expect(failed).rejects.toThrow(ALIAS);
  });
});

describe("createTestApp()", () => {
  const KEY = core.token<string>("KEY");

  it("starts a v5 application with mocks and answers without a port", async () => {
    interface Bindings {
      KEY: string;
    }
    const app: core.App<Bindings> = core.createApp<Bindings>([
      core.createModule([{ provide: KEY, useValue: "real" }]),
    ]);
    const test = await testing.createTestApp(app, {
      mockProviders: [{ provide: KEY, useValue: "mocked" }],
    });
    const key: string = test.app.get(KEY);
    expect(key).toBe("mocked");
    await test.request.get("/none").expectStatus(404).execute();
    await test.cleanup();
  });

  it("names what it takes when it gets something else", async () => {
    await expect(
      testing.createTestApp({} as unknown as core.App),
    ).rejects.toMatchObject({ code: "EXP4007" });
  });
});

describe("llms.txt", () => {
  const text = readFileSync(join(root, "llms.txt"), "utf8");

  it("teaches v5 from the package's root, and no v4", () => {
    expect(text).toContain('from "@expressots/core"');
    expect(text).not.toContain('from "@expressots/core/next"');
    expect(text).not.toMatch(/reflect-metadata|await bootstrap\(/);
    expect(text).toContain(ALIAS);
    expect(text).toContain(WITH_NPM);
  });

  it("names the codes of v5 that it explains as the catalogue has them", () => {
    const codes = frameworkErrorCodes as Record<string, FrameworkErrorCodeInfo>;
    const named = text.match(/EXP\d{4}/g) ?? [];
    expect(named).toContain("EXP1012");
    for (const code of named) expect(codes[code]).toBeDefined();
  });

  // A new code belongs in both tables until it is listed here.
  const v4Only: Array<FrameworkErrorCode> = [
    "EXP1013",
    "EXP1014",
    "EXP2001",
    "EXP2004",
    "EXP3001",
    "EXP3002",
    "EXP3004",
    "EXP4004",
    "EXP4005",
    "EXP4009",
    "EXP4010",
    "EXP4011",
    "EXP4012",
    "EXP4013",
    "EXP4014",
    "EXP4015",
    "EXP4017",
    "EXP4018",
    "EXP4019",
    "EXP4021",
    "EXP4023",
  ];
  // Codes of @expressots/auth, which is not on npm: no project meets them
  // yet. With its first release they get their rows.
  const authOnly: Array<FrameworkErrorCode> = ["EXP1011", "EXP2007", "EXP2008"];
  const guide = "../../templates/starter/docs/agents.md";

  it.each(["llms.txt", guide])(
    "%s has a row for each code a v5 project can meet",
    (file) => {
      const table = readFileSync(join(root, file), "utf8");
      const rows = table.matchAll(/^\| (EXP\d{4}) +\| \S.* \| \S.* \|$/gm);
      expect([...rows].map(([, code]) => code)).toEqual(
        Object.keys(frameworkErrorCodes)
          .filter(
            (code) =>
              ![...v4Only, ...authOnly].includes(code as FrameworkErrorCode),
          )
          .sort(),
      );
    },
  );
});
