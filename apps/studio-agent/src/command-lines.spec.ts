// What the agent starts as a command: only values that npm allows, on every
// system. Nothing is run, `spawn` is replaced.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { CoverageEngine } from "./coverage/coverage-engine.js";
import {
  buildFixArgs,
  runFix,
  runNpmAudit,
  SecurityEngine,
} from "./security/index.js";

vi.mock("node:child_process", async (original) => ({
  ...(await original<typeof import("node:child_process")>()),
  spawn: vi.fn(),
}));

/** What `npm audit --json` prints. */
let auditAnswer = "";
let dir = "";

const systemPlatform = process.platform;
const setPlatform = (value: string): void => {
  Object.defineProperty(process, "platform", { value, configurable: true });
};

beforeEach(() => {
  auditAnswer = JSON.stringify({ vulnerabilities: {} });
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "studio-commands-"));
  // OSV answers that it knows nothing.
  vi.stubGlobal("fetch", async () => Response.json({ results: [] }));
  vi.mocked(spawn).mockImplementation(((_cmd: string, args: string[]) => {
    const child = Object.assign(new EventEmitter(), {
      stdout: new EventEmitter(),
      stderr: new EventEmitter(),
      kill: () => true,
    });
    setImmediate(() => {
      if (args.includes("--json")) {
        child.stdout.emit("data", Buffer.from(auditAnswer));
      }
      child.emit("close", 0);
    });
    return child;
  }) as unknown as typeof spawn);
});

afterEach(() => {
  setPlatform(systemPlatform);
  vi.unstubAllGlobals();
  vi.mocked(spawn).mockReset();
  fs.rmSync(dir, { recursive: true, force: true });
});

/** The commands started, each with whether it goes through a shell. */
const started = (): Array<[string, unknown]> =>
  vi
    .mocked(spawn)
    .mock.calls.map(([cmd, args, options]) => [
      [cmd, ...args].join(" "),
      options.shell,
    ]);

const install = (name: unknown, version: unknown) => ({
  cwd: dir,
  kind: "install" as const,
  package: name as string,
  version: version as string,
  targetId: "t",
});

const ALLOWED: Array<[string, string]> = [
  ["lodash", "4.17.21"],
  ["@scope/some.package_name", "1.0.0-beta.1"],
  ["JSONStream", "1.3.5+build.7"],
  ["7zip-min", "0.0.1-0"],
];

const NAMES: unknown[] = [
  "",
  undefined,
  7,
  "two words",
  "a&b",
  "a|b",
  "a%b%",
  "a\nb",
  "../a",
  "a/b",
  "@scope",
  "@scope/",
  "@scope/.a",
  "-g",
  ".a",
  "_a",
  "ä",
  "a".repeat(215),
];

const VERSIONS: unknown[] = [
  "",
  undefined,
  1,
  "1.2",
  "latest",
  "^1.2.3",
  ">=1.0.0 <2.0.0",
  "1.2.3 b",
  "1.2.3&b",
  "1.2.3\n",
  "1.2.3@2",
  "file:../a",
  "https://example.com/a.tgz",
  `1.2.3-${"a".repeat(256)}`,
];

describe.each(["win32", "linux"])("the fix runner on %s", (platform) => {
  beforeEach(() => setPlatform(platform));

  it.each(ALLOWED)("installs %s@%s", async (name, version) => {
    const result = await runFix(install(name, version), () => undefined);

    expect(result.state).toBe("success");
    expect(started()).toEqual([
      [`npm install ${name}@${version}`, platform === "win32"],
    ]);
  });

  it.each(NAMES)("refuses the name %j", async (name) => {
    const result = await runFix(install(name, "1.2.3"), () => undefined);

    expect(result.state).toBe("error");
    expect(result.stderrTail).toContain("is not a package name");
    expect(result.stderrTail).toContain('Allowed is "name" or "@scope/name"');
    expect(result.stderrTail).toContain(
      JSON.stringify(String(name)).slice(0, 80),
    );
    expect(buildFixArgs(install(name, "1.2.3"))).toBeNull();
    expect(started()).toEqual([]);
  });

  it.each(VERSIONS)("refuses the version %j", async (version) => {
    const result = await runFix(install("lodash", version), () => undefined);

    expect(result.state).toBe("error");
    expect(result.stderrTail).toContain("is not a version of lodash");
    expect(result.stderrTail).toContain("Allowed is one exact version");
    expect(result.stderrTail).toContain(
      JSON.stringify(String(version)).slice(0, 80),
    );
    expect(started()).toEqual([]);
  });

  it("runs the audit with fixed arguments", async () => {
    fs.writeFileSync(path.join(dir, "package-lock.json"), "{}");

    expect((await runNpmAudit(dir)).state).toBe("ok");

    expect(started()).toEqual([["npm audit --json", platform === "win32"]]);
  });
});

describe.each(["win32", "linux"])('"Apply fix" on %s', (platform) => {
  beforeEach(() => setPlatform(platform));

  /** Scan a project with one finding, then apply its fix. */
  async function applyFixFor(
    name: string,
    version: string,
    targetKind: "finding" | "fix-group",
  ) {
    fs.writeFileSync(
      path.join(dir, "package-lock.json"),
      JSON.stringify({
        lockfileVersion: 3,
        packages: {
          "": { name: "app", dependencies: { [name]: "1.0.0" } },
          [`node_modules/${name}`]: { version: "1.0.0" },
        },
      }),
    );
    auditAnswer = JSON.stringify({
      vulnerabilities: {
        [name]: {
          name,
          severity: "high",
          via: [{ source: 1, title: "A finding", severity: "high" }],
          fixAvailable: { name, version, isSemVerMajor: false },
        },
      },
    });
    const engine = new SecurityEngine({
      cwd: dir,
      dbPath: path.join(dir, ".studio", "studio.db"),
      getRoutes: () => [],
      getStructure: () => null,
      getExchanges: () => [],
      getLogs: () => [],
    });
    await engine.runFullScan();
    const report = engine.getReport();
    const [target] =
      targetKind === "finding" ? report.dependencies : report.fixGroups!;
    expect(target.fix?.kind).toBe("install");
    vi.mocked(spawn).mockClear();
    const result = await engine.applyFix(
      { targetKind, targetId: target.id },
      () => undefined,
    );
    engine.stop();
    return result;
  }

  it.each(["finding", "fix-group"] as const)(
    "installs the version that fixes a %s, then scans again",
    async (targetKind) => {
      const result = await applyFixFor("@scope/a", "1.2.3", targetKind);

      expect(result).toMatchObject({
        success: true,
        command: "npm install @scope/a@1.2.3",
      });
      expect(started()).toEqual([
        ["npm install @scope/a@1.2.3", platform === "win32"],
        ["npm audit --json", platform === "win32"],
      ]);
    },
  );

  it.each([
    ["a&b", "1.2.3", '"a&b" is not a package name'],
    ["a b", "1.2.3", '"a b" is not a package name'],
    ["a", "1.2.3&b", '"1.2.3&b" is not a version of a,'],
    ["a", "1.2.3@b", '"1.2.3@b" is not a version of a,'],
    ["a", "1.2.3\nb", '"1.2.3\\nb" is not a version of a,'],
    ["a", "it's \\ <1", `"it's \\\\ <1" is not a version of a,`],
  ])("refuses %j at %j by name", async (name, version, reason) => {
    for (const targetKind of ["finding", "fix-group"] as const) {
      const result = await applyFixFor(name, version, targetKind);

      expect(result).toMatchObject({ success: false, command: "" });
      expect(result.summary).toContain(reason);
      expect(result.summary).toContain("Allowed is");
      expect(started()).toEqual([]);
    }
  });
});

describe("a coverage run on Windows", () => {
  beforeEach(() => setPlatform("win32"));

  it("starts a known runner with fixed arguments, and no other", async () => {
    const engine = new CoverageEngine({
      cwd: dir,
      dbPath: path.join(dir, ".studio", "studio.db"),
    });

    const refused = await engine.runCoverage("jest & b", () => undefined);
    expect(refused).toMatchObject({
      success: false,
      summary: 'Unsupported test runner "jest & b".',
    });
    expect(started()).toEqual([]);

    await engine.runCoverage("mocha", () => undefined);
    expect(started()[0]).toEqual([
      "npx c8 --reporter=json --reporter=text mocha",
      true,
    ]);
  });
});
