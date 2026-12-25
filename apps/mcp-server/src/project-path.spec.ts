import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isInside } from "./project-path.js";
import { createMCPServer } from "./server.js";

let dir: string;
let client: Client;

/** A "junction" needs no rights on Windows; elsewhere the type is ignored. */
const linkFolder = (target: string, at: string) =>
  fs.symlinkSync(path.join(dir, target), path.join(dir, at), "junction");

beforeAll(async () => {
  dir = fs.realpathSync.native(
    fs.mkdtempSync(path.join(os.tmpdir(), "mcp-project-path-")),
  );
  fs.mkdirSync(path.join(dir, "project/src"), { recursive: true });
  fs.mkdirSync(path.join(dir, "beside"));
  fs.writeFileSync(
    path.join(dir, "project/src/a.ts"),
    "export class Inside {}",
  );
  fs.writeFileSync(path.join(dir, "beside/b.ts"), "export class Beside {}");
  linkFolder("beside", "project/out");
  linkFolder("beside/later", "project/later");
  linkFolder("project/src", "project/in");
  linkFolder("project/made", "project/to-make");
  // The project is opened by a link to it.
  linkFolder("project", "opened");

  const [mine, theirs] = InMemoryTransport.createLinkedPair();
  const server = createMCPServer({
    name: "test",
    version: "0",
    projectRoot: path.join(dir, "opened"),
  });
  client = new Client({ name: "test", version: "0" });
  await Promise.all([server.connect(theirs), client.connect(mine)]);
});
afterAll(async () => {
  await client.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

const call = async (name: string, args: Record<string, unknown>) => {
  const result = await client.callTool({ name, arguments: args });
  return {
    text: (result.content as Array<{ text: string }>)[0].text,
    isError: result.isError === true,
  };
};

describe("a link in the project", () => {
  it.each([
    ["read_file", { path: "out/b.ts" }],
    ["write_file", { path: "out/b.ts", content: "" }],
    ["write_file", { path: "out/new/c.ts", content: "" }],
    ["write_file", { path: "later/c.ts", content: "" }],
    ["analyze_code", { filePath: "out/b.ts" }],
    ["generate_test", { targetFile: "out/b.ts", testType: "unit" }],
  ])("that leads outside is refused by %s: %j", async (name, args) => {
    expect(await call(name, args)).toEqual({
      isError: true,
      text: expect.stringContaining("outside the project root"),
    });
    expect(fs.readdirSync(path.join(dir, "beside"))).toEqual(["b.ts"]);
    expect(fs.readFileSync(path.join(dir, "beside/b.ts"), "utf8")).toBe(
      "export class Beside {}",
    );
  });

  it("that leads outside is refused as a resource, and not listed", async () => {
    await expect(
      client.readResource({ uri: "file://out/b.ts" }),
    ).rejects.toThrow("outside the project root");
    expect((await call("list_files", { pattern: "{src,out}/*.ts" })).text).toBe(
      path.join("src", "a.ts"),
    );
  });

  it("that stays inside is followed", async () => {
    expect(await call("read_file", { path: "in/a.ts" })).toEqual({
      isError: false,
      text: "export class Inside {}",
    });
    for (const file of ["in/new/c.ts", "to-make/d.ts"]) {
      expect(await call("write_file", { path: file, content: "new" })).toEqual({
        isError: false,
        text: `File written: ${file}`,
      });
    }
    expect(
      fs.readFileSync(path.join(dir, "project/src/new/c.ts"), "utf8"),
    ).toBe("new");
    expect(fs.readFileSync(path.join(dir, "project/made/d.ts"), "utf8")).toBe(
      "new",
    );
  });
});

describe("a project opened by a link", () => {
  it("takes absolute paths by the link and by the real folder", async () => {
    for (const root of ["opened", "project"]) {
      const file = path.join(dir, root, "src/a.ts");
      expect((await call("read_file", { path: file })).isError, root).toBe(
        false,
      );
    }
  });

  it("takes a new file in folders that do not exist yet", async () => {
    const file = "src/one/two/new.ts";
    expect(
      (await call("write_file", { path: file, content: "" })).isError,
    ).toBe(false);
    expect(fs.existsSync(path.join(dir, "project", file))).toBe(true);
  });
});

describe("isInside()", () => {
  it.each([
    ["C:\\app", "C:\\app", true],
    ["C:\\app", "C:\\app\\src\\a.ts", true],
    ["C:\\app", "c:\\APP\\src\\a.ts", true],
    ["C:\\app", "C:\\app\\..a.ts", true],
    ["C:\\app", "C:\\app2\\a.ts", false],
    ["C:\\app", "C:\\a.ts", false],
    ["C:\\app", "D:\\app\\a.ts", false],
    ["C:\\app", "\\\\server\\share\\a.ts", false],
  ])("on Windows, of %s and %s: %s", (folder, file, expected) => {
    expect(isInside(folder, file, path.win32)).toBe(expected);
  });
});
