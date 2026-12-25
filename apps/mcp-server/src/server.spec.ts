import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMCPServer } from "./server.js";

let dir: string;
let client: Client;

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-server-"));
  fs.mkdirSync(path.join(dir, "project/src"), { recursive: true });
  fs.writeFileSync(path.join(dir, "project/package.json"), "{}");
  fs.writeFileSync(
    path.join(dir, "project/src/a.ts"),
    "export class Inside {}",
  );
  fs.writeFileSync(path.join(dir, "beside.ts"), "export class Beside {}");

  const [mine, theirs] = InMemoryTransport.createLinkedPair();
  const server = createMCPServer({
    name: "test",
    version: "0",
    projectRoot: path.join(dir, "project"),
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

describe("the server", () => {
  it("names in its README every tool it has, and no other", async () => {
    const { tools } = await client.listTools();
    const readme = fs.readFileSync(
      path.resolve(import.meta.dirname, "../README.md"),
      "utf8",
    );
    const documented = [...readme.matchAll(/^### (.+)$/gm)]
      .flatMap((heading) => heading[1].split(" / "))
      .filter((name) => /^[a-z]+_[a-z_]+$/.test(name));

    expect(documented.sort()).toEqual(tools.map((tool) => tool.name).sort());
  });

  it("answers with the files and the steps that are left", async () => {
    const { text, isError } = await call("generate_crud", {
      entity: "product",
    });

    expect(isError).toBe(false);
    expect(text).toContain(
      "### CREATE: src/useCases/product/product.controller.ts",
    );
    expect(text).toContain("### Next steps");
    expect(fs.existsSync(path.join(dir, "project/src/useCases"))).toBe(false);
  });

  it("answers an argument it cannot use with an error that names it", async () => {
    const { text, isError } = await call("generate_crud", { entity: "../x" });
    expect([isError, text]).toEqual([
      true,
      expect.stringContaining('"../x" cannot name a class'),
    ]);
  });

  it("writes the test of generate_crud for the core of the project", async () => {
    const core = path.join(dir, "project/node_modules/@expressots/core");
    fs.mkdirSync(core, { recursive: true });
    fs.writeFileSync(path.join(core, "package.json"), '{"version":"4.6.0"}');
    const { text } = await call("generate_crud", { entity: "product" });
    fs.rmSync(core, { recursive: true });

    expect(text).toContain("createTestApp(App, { autoCleanup: false })");
  });

  it("reads the target of generate_test from the project", async () => {
    const { text } = await call("generate_test", {
      targetFile: "src/a.ts",
      testType: "unit",
    });
    expect(text).toContain('from "../src/a";');
  });

  it("resolves every path in the project", async () => {
    for (const [name, args] of [
      ["read_file", { path: "../beside.ts" }],
      ["write_file", { path: "../new.ts", content: "" }],
      ["analyze_code", { filePath: "../beside.ts" }],
      ["generate_test", { targetFile: "../beside.ts", testType: "unit" }],
    ] as const) {
      expect((await call(name, args)).isError, name).toBe(true);
    }
    expect((await call("list_files", { pattern: "{src,..}/*.ts" })).text).toBe(
      path.join("src", "a.ts"),
    );

    await expect(
      client.readResource({ uri: "file://../beside.ts" }),
    ).rejects.toThrow();
    const resource = await client.readResource({ uri: "file://package.json" });
    expect(resource.contents[0]).toMatchObject({ text: "{}" });
  });
});
