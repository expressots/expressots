import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { generateCrud } from "./generate-crud.js";
import { generateTest } from "./generate-test.js";

let root: string;

const write = (file: string, content: string): void => {
  const at = path.join(root, file);
  fs.mkdirSync(path.dirname(at), { recursive: true });
  fs.writeFileSync(at, content);
};

const installCore = (version: string): void =>
  write(
    "node_modules/@expressots/core/package.json",
    JSON.stringify({ version }),
  );

/** The options in every generated test that starts the application. */
const options = (project = root): string[] => {
  const targetFile = path.join(root, "src/app.controller.ts");
  const service = path.join(root, "src/app.service.ts");
  return [
    generateCrud({ entity: "note" }, project).files.at(-1)!,
    ...generateTest({ targetFile, testType: "e2e" }, project).files,
    ...generateTest({ targetFile: service, testType: "integration" }, project)
      .files,
  ].map(({ content }) =>
    /createTestApp\(App, (\{[^}]*\})\)/
      .exec(content)![1]
      .replace(/,?\s+/g, " "),
  );
};

const OLD = Array(3).fill("{ autoCleanup: false }");
const NEW = Array(3).fill("{ autoCleanup: false shutdown: true }");

describe("the options of createTestApp() in generated tests", () => {
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-test-options-"));
    write(
      "src/app.controller.ts",
      '@controller("/")\nexport class AppController {}\n',
    );
    write("src/app.service.ts", "export class AppService {}\n");
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it.each(["4.6.1", "4.6.2", "4.10.0", "5.0.0-beta.1"])(
    "have shutdown with core %s",
    (version) => {
      installCore(version);
      expect(options()).toEqual(NEW);
    },
  );

  // Its type has no `shutdown`, so ts-jest would refuse the test.
  it.each(["3.0.0", "4.5.2", "4.6.0"])(
    "leave shutdown out with core %s",
    (version) => {
      installCore(version);
      expect(options()).toEqual(OLD);
    },
  );

  it("follow the core of the workspace that holds the project", () => {
    installCore("4.6.0");
    expect(options(path.join(root, "packages/api"))).toEqual(OLD);
  });

  it("have shutdown when no core is installed yet", () => {
    expect(options()).toEqual(NEW);
  });
});
