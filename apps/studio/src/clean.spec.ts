// The command itself, on real folders.

import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const start = process.cwd();
const argv = process.argv;
let root: string;

// Loads all that the command needs before the tests, with a limit of its own,
// so that they time the command and not Vitest. On Windows, Vitest once took
// over a minute to hand out clean.ts, which cli.ts imports only when it runs.
// `vi.resetModules()` runs our own files anew for each test, but Vitest keeps
// what it made of them, and Node keeps the packages.
beforeAll(async () => {
  await import("./studio.js");
  await import("./clean.js");

  // cli.ts runs its command when it is imported. `--version` prints and ends
  // the process before the import returns, so nothing runs on after this. The
  // folder is empty, in case that ever changes.
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), "clean-load-"));
  const exit = vi.spyOn(process, "exit").mockImplementation((code) => {
    throw new Error(`exit ${code}`);
  });
  const print = vi.spyOn(process.stdout, "write").mockReturnValue(true);
  try {
    process.chdir(empty);
    process.argv = ["node", "expressots-studio", "--version"];
    await expect(import("./cli.js")).rejects.toThrow("exit 0");
  } finally {
    print.mockRestore();
    exit.mockRestore();
    process.argv = argv;
    process.exitCode = undefined;
    process.chdir(start);
    fs.rmdirSync(empty);
  }
}, 180_000);

beforeEach(() => {
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "clean-")));
  write("project/package.json", "{}");
  write("project/src/main.ts");
  process.chdir(path.join(root, "project"));
});

afterEach(() => {
  vi.restoreAllMocks();
  process.chdir(start);
  process.argv = argv;
  process.exitCode = undefined;
  fs.rmSync(root, { recursive: true, force: true });
});

function write(file: string, text = "x"): void {
  const full = path.join(root, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, text);
}

const exists = (file: string): boolean => fs.existsSync(path.join(root, file));

/** Runs `expressots-studio clean <args>` and returns what it printed. */
async function clean(...args: string[]): Promise<string> {
  const lines: string[] = [];
  const print = (...parts: unknown[]): void => void lines.push(parts.join(" "));
  vi.spyOn(console, "log").mockImplementation(print);
  vi.spyOn(console, "error").mockImplementation(print);
  process.argv = ["node", "expressots-studio", "clean", ...args];
  vi.resetModules();
  await import("./cli.js");
  await vi.waitFor(() => expect(lines).not.toEqual([]), { timeout: 20_000 });
  // The command prints everything in one go, after its work.
  return lines.join("\n");
}

describe("expressots-studio clean", { timeout: 30_000 }, () => {
  it("removes .studio at the default path and says what went", async () => {
    write("project/.studio/studio.db");
    write("project/.studio/config.json");
    const output = await clean();
    expect(exists("project/.studio")).toBe(false);
    expect(exists("project/src/main.ts")).toBe(true);
    expect(output).toContain(path.join(".studio", "studio.db"));
    expect(output).toContain(path.join(".studio", "config.json"));
  });

  it("does not remove the project with --db-path x.db", async () => {
    write("project/coverage-history.json", '{"mine":true}');
    const output = await clean("--db-path", "x.db");
    expect(exists("project/package.json")).toBe(true);
    expect(exists("project/src/main.ts")).toBe(true);
    expect(output).toContain("No Studio data found");
    expect(output).toContain(
      "coverage-history.json: its content is not what Studio writes",
    );
  });

  it("does not remove another folder", async () => {
    write("data/customers.csv");
    await clean("--db-path", "../data/x.db");
    expect(exists("data/customers.csv")).toBe(true);
  });

  it("leaves a foreign file in .studio and says so", async () => {
    write("project/.studio/studio.db");
    write("project/.studio/notes.md");
    const output = await clean();
    expect(exists("project/.studio/studio.db")).toBe(false);
    expect(exists("project/.studio/notes.md")).toBe(true);
    expect(output).toContain(`${path.join(".studio", "notes.md")}: not a file`);
  });

  it("does not empty the folder a link leads to", async () => {
    write("elsewhere/family.jpg");
    fs.symlinkSync(
      path.join(root, "elsewhere"),
      path.join(root, "project", ".studio"),
      "junction",
    );
    const output = await clean();
    expect(exists("elsewhere/family.jpg")).toBe(true);
    expect(output).toContain("a symbolic link");
    expect(fs.lstatSync(path.join(root, "project", ".studio"))).toBeDefined();
  });

  it("says so when there is nothing", async () => {
    expect(await clean()).toContain("No Studio data found");
  });

  it("refuses a folder, names the fix and fails", async () => {
    write("project/.studio/studio.db");
    const output = await clean("--db-path", ".studio");
    expect(exists("project/.studio/studio.db")).toBe(true);
    expect(output).toContain(path.join(".studio", "studio.db"));
    await vi.waitFor(() => expect(process.exitCode).toBe(1));
  });

  it("fails when a file cannot be removed", async () => {
    write("project/.studio/studio.db");
    vi.spyOn(fs, "unlinkSync").mockImplementation(() => {
      throw Object.assign(new Error("busy"), { code: "EBUSY" });
    });
    const output = await clean();
    expect(output).toContain("stop the application");
    await vi.waitFor(() => expect(process.exitCode).toBe(1));
  });
});
