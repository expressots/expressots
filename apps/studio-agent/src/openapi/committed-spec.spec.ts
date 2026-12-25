import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { isInside, readCommittedSpec } from "./committed-spec.js";

let root: string;
let project: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "studio-spec-"));
  project = path.join(root, "app");
  fs.mkdirSync(path.join(project, "docs"), { recursive: true });
  fs.mkdirSync(path.join(root, "app-two"));
  for (const file of ["app/docs/a.json", "app/..a.json", "app-two/a.json"]) {
    fs.writeFileSync(path.join(root, file), `{"file":"${file}"}`);
  }
  fs.writeFileSync(path.join(root, "secret.txt"), "s3cret");
  fs.writeFileSync(path.join(project, "notes.txt"), "s3cret");
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const read = (asked: string): unknown => readCommittedSpec(asked, project);

/** What a client is told. */
function refusal(asked: string): string {
  try {
    read(asked);
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error(`${asked} was read`);
}

describe("readCommittedSpec", () => {
  it("reads a file inside the project folder", () => {
    expect(read("docs/a.json")).toEqual({ file: "app/docs/a.json" });
    expect(read("./docs/../docs/a.json")).toEqual({ file: "app/docs/a.json" });
    expect(read("..a.json")).toEqual({ file: "app/..a.json" });
    expect(read(path.join(project, "docs/a.json"))).toEqual({
      file: "app/docs/a.json",
    });
  });

  it("names the rule for a path outside it, whether there is a file or not", () => {
    for (const asked of [
      "..",
      "../secret.txt",
      "../app-two/a.json",
      "../missing.json",
      "docs/../../secret.txt",
      path.join(root, "secret.txt"),
    ]) {
      expect(refusal(asked)).toBe(
        `${JSON.stringify(asked)} is outside the project folder. Only a file inside it is read.`,
      );
    }
  });

  it("follows a link only to a file inside the project folder", (ctx) => {
    try {
      fs.symlinkSync(root, path.join(project, "up"), "junction");
      fs.symlinkSync(
        path.join(project, "docs"),
        path.join(project, "in"),
        "junction",
      );
    } catch {
      return ctx.skip(); // Not everybody may make links on Windows.
    }

    expect(read("in/a.json")).toEqual({ file: "app/docs/a.json" });
    expect(refusal("up/app-two/a.json")).toBe(
      '"up/app-two/a.json" is outside the project folder. Only a file inside it is read.',
    );
  });

  it("says whether a file cannot be read or is not JSON, and quotes nothing of it", () => {
    expect(refusal("missing.json")).toBe('"missing.json" cannot be read.');
    expect(refusal("docs")).toBe('"docs" cannot be read.');
    expect(refusal("a\0b")).toBe('"a\\u0000b" cannot be read.');
    expect(refusal("notes.txt")).toBe('"notes.txt" is not JSON.');
  });
});

describe("isInside", () => {
  it.each([
    ["openapi.json", true],
    ["docs\\a.json", true],
    ["C:\\app\\a.json", true],
    ["..\\a.json", false],
    ["C:\\app-two\\a.json", false],
    ["D:\\app\\a.json", false],
    ["D:a.json", false],
    ["\\\\server\\share\\a.json", false],
  ])("knows the drives of Windows: %s", (file, inside) => {
    expect(isInside("C:\\app", file, path.win32)).toBe(inside);
  });
});
