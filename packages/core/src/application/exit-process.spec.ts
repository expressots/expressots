import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { exitCanHang } from "./exit-process";

const BUILT = join(__dirname, "../../lib/cjs/application/exit-process.js");

describe("exitCanHang", () => {
  it.each([
    ["22.24.0", false],
    ["24.0.0", true],
    ["24.24.0", true],
    ["25.9.0", true],
    ["26.13.0", true],
    ["26.15.0", true],
    ["26.15.1", false],
    ["26.16.0", false],
    ["27.0.0", false],
  ])("is right about Node %s", (node, expected) => {
    expect(exitCanHang({ node })).toBe(expected);
  });

  it("is false on Bun and Deno, which name a version of Node too", () => {
    expect(exitCanHang({ node: "24.3.0", bun: "1.5.0" })).toBe(false);
    expect(exitCanHang({ node: "24.3.0", deno: "2.9.9" })).toBe(false);
  });
});

/** What a process that takes itself for this version of Node does as it exits, in order. */
function exiting(node: string): { did: string[]; status: number | null } {
  const script = `
    Object.defineProperty(process.versions, "node", { value: "${node}" });
    const did = [];
    require("node:v8").setFlagsFromString = (flag) => did.push(flag);
    // Node itself calls this too, to resolve a path on Windows.
    const vm = require("node:vm");
    const { runInNewContext } = vm;
    vm.runInNewContext = (code, ...rest) =>
      code === "gc" ? () => did.push(code) : runInNewContext(code, ...rest);
    const { exitProcess } = require(${JSON.stringify(BUILT)});
    if (did.length) throw new Error("set on import: a server that runs needs these compiles");
    process.on("exit", () => console.log(JSON.stringify(did)));
    exitProcess(3);`;
  const { stdout, stderr, status } = spawnSync(
    process.execPath,
    ["-e", script],
    {
      encoding: "utf8",
    },
  );
  expect(stderr).toBe("");
  return { did: JSON.parse(stdout), status };
}

// The hang needs luck, so this proves what prevents it: of 100 runs that exit
// during such compiles, 7 to 35 hang on Node 24.24 and 26.13 without it.
describe("exitProcess", () => {
  it("stops the compiles and collects before it exits, on a Node that can hang", () => {
    expect(exiting("24.24.0")).toEqual({
      did: ["--no-concurrent-sparkplug", "--no-maglev", "--expose-gc", "gc"],
      status: 3,
    });
  });

  it("only exits on a Node with the repair", () => {
    expect(exiting("26.15.1")).toEqual({ did: [], status: 3 });
  });

  it("finds a collection to run on this Node", () => {
    const script = `
      Object.defineProperty(process.versions, "node", { value: "24.24.0" });
      require(${JSON.stringify(BUILT)}).exitProcess(4);`;
    const { stderr, status } = spawnSync(process.execPath, ["-e", script], {
      encoding: "utf8",
    });
    expect({ stderr, status }).toEqual({ stderr: "", status: 4 });
  });
});

it("ends a check run that failed the same way", () => {
  const script = `
    Object.defineProperty(process.versions, "node", { value: "24.24.0" });
    const did = [];
    require("node:v8").setFlagsFromString = (flag) => did.push(flag);
    const vm = require("node:vm");
    const { runInNewContext } = vm;
    vm.runInNewContext = (code, ...rest) =>
      code === "gc" ? () => did.push(code) : runInNewContext(code, ...rest);
    const { bootstrap } = require(${JSON.stringify(join(__dirname, "../../lib/cjs/index.js"))});
    process.on("exit", () => console.error("did=" + did.length));
    bootstrap(class { constructor() { throw new Error("no start"); } });`;
  const { stderr, status } = spawnSync(process.execPath, ["-e", script], {
    encoding: "utf8",
    env: { ...process.env, EXPRESSOTS_CHECK: "1" },
  });
  expect(stderr).toContain("did=4");
  expect(status).toBe(1);
});
