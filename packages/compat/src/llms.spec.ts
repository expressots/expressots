import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  frameworkErrorCodes,
  type FrameworkErrorCode,
} from "@expressots/core-v5/diagnostics";

/**
 * Met only in v5 code, and in the tables of v5's guides. A new code belongs in
 * v4's tables too until it is listed here.
 */
const v5Only: Array<FrameworkErrorCode> = [
  "EXP1003",
  "EXP1004",
  "EXP1005",
  "EXP1006",
  "EXP1007",
  "EXP1008",
  "EXP1009",
  "EXP1010",
  "EXP1011",
  "EXP1012",
  "EXP1015",
  "EXP1016",
  "EXP2005",
  "EXP2006",
  "EXP2007",
  "EXP2008",
  "EXP4003",
  "EXP4007",
  "EXP4016",
  "EXP4022",
];
const v4Codes = Object.keys(frameworkErrorCodes).filter(
  (code) => !v5Only.includes(code as FrameworkErrorCode),
);

// The package.json `files` list names llms.txt, and npm silently skips a
// listed file that does not exist: 4.2.1 shipped without it because the file
// lived at the repository root. Keep it here, at the package root.
describe("llms.txt", () => {
  const packageRoot = join(__dirname, "..");
  const llmsPath = join(packageRoot, "llms.txt");

  it("ships at the package root", () => {
    expect(existsSync(llmsPath)).toBe(true);
    const files = JSON.parse(
      readFileSync(join(packageRoot, "package.json"), "utf8"),
    ).files;
    expect(files).toContain("llms.txt");
  });

  it("teaches the v4 entry point and names the removed v3 APIs", () => {
    const text = readFileSync(llmsPath, "utf8");
    expect(text).toMatch(/await bootstrap\(App\)/);
    expect(text).toMatch(/## Do not use/);
    for (const removed of [
      "AppFactory",
      "InMemoryDataProvider",
      "LazyServiceIdentifer",
    ]) {
      expect(text).toContain(removed);
    }
  });

  // A code is only useful if its fix can be looked up. The table in
  // llms.txt is what a tool reads when it has no access to the docs, so
  // a code added to the catalogue has to be added there too.
  it("lists every framework error code with what to do about it", () => {
    const text = readFileSync(llmsPath, "utf8");
    for (const code of v4Codes) {
      expect(text).toMatch(new RegExp(`^\\| ${code} \\| .+ \\| .+ \\|$`, "m"));
    }
  });

  it("says that EXP1002 can be the argument of another parameter", () => {
    const row = /^\| EXP1002 .+$/m.exec(readFileSync(llmsPath, "utf8"))?.[0];
    expect(row).toContain("another one's argument");
    expect(frameworkErrorCodes.EXP1002.summary).toContain(
      "the argument of another one",
    );
  });

  it("names the commands and switches that check and inspect a project", () => {
    const text = readFileSync(llmsPath, "utf8");
    for (const name of [
      "expressots check",
      "expressots inspect --json",
      "EXPRESSOTS_LOG=json",
      "EXPRESSOTS_DEV_WARNINGS=off",
    ]) {
      expect(text).toContain(name);
    }
  });
});

// Scaffolded projects carry the same table in their AGENTS.md. The
// templates live in this repository, outside the package, so this part
// runs only where they are present.
describe("AGENTS.md in the application templates", () => {
  const templates = join(__dirname, "..", "..", "..", "templates");
  const withContainer = ["application", "application-with-events"];
  const present = existsSync(templates);

  (present ? it.each(withContainer) : it.skip.each(withContainer))(
    "%s lists every framework error code and the check command",
    (template) => {
      const text = readFileSync(join(templates, template, "AGENTS.md"), "utf8");
      for (const code of v4Codes) {
        expect(text).toMatch(
          new RegExp(`^\\| ${code} +\\| .+ \\| .+ \\|$`, "m"),
        );
      }
      expect(text).toMatch(/^\| EXP1002 .*another's argument/m);
      expect(text).toContain("npx expressots check");
      expect(text).toContain("npx expressots inspect --json");
    },
  );
});
