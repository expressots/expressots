// Runs on real folders. The parts that need a recorded database need
// `node:sqlite` (Node >= 22.5); on older runtimes they are skipped.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { ensureStudioDirIgnored } from "../access/studio-dir.js";
import { CoverageHistory } from "../coverage/history.js";
import { resolveInstallId } from "../identity/install-id.js";
import {
  loadNodeSqlite,
  RequestRecorder,
} from "../recording/request-recorder.js";
import { OsvCache } from "../security/osv-cache.js";
import { cleanStudioFiles } from "./clean.js";
import { IGNORE_FILE_TEXT } from "./studio-files.js";

const sqlite = await loadNodeSqlite();
const DEFAULT = ".studio/studio.db";

let root: string;
let cwd: string;

beforeEach(() => {
  root = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), "studio-files-")),
  );
  cwd = path.join(root, "project");
  write("project/package.json", "{}");
  write("project/src/main.ts", "export {};");
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});

function write(file: string, text = "x"): void {
  const full = path.join(root, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, text);
}

/** Every path below the test's folder, links not followed. */
function tree(dir = root): string[] {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) => {
      const full = path.join(dir, entry.name);
      const name = path.relative(root, full).split(path.sep).join("/");
      return entry.isDirectory() ? [name, ...tree(full)] : [name];
    })
    .sort();
}

/** Let everything that writes to disk write, as a running agent does. */
async function studioWrites(dbPath: string): Promise<void> {
  const file = path.resolve(cwd, dbPath);
  vi.spyOn(process, "cwd").mockReturnValue(cwd);
  resolveInstallId();
  vi.mocked(process.cwd).mockRestore();

  const recorder = new RequestRecorder(file);
  await recorder.initialize();
  recorder.close();

  const metric = { pct: 50, covered: 1, total: 2 };
  new CoverageHistory(file).append({
    lines: metric,
    branches: metric,
    statements: metric,
    functions: metric,
  } as never);

  const cache = new OsvCache(file);
  cache.put("npm", "left-pad", "1.0.0", []);
  cache.flush();
}

const relative = (files: string[]): string[] =>
  files.map((file) => path.relative(cwd, file).split(path.sep).join("/"));

const clean = (dbPath: string) => cleanStudioFiles({ dbPath, cwd });

describe("the list of files", () => {
  it("covers everything that is written, so that nothing is left", async () => {
    const before = tree();
    await studioWrites(DEFAULT);
    expect(tree()).toContain("project/.studio/config.json");
    expect(tree()).toContain("project/.studio/coverage-history.json");
    expect(tree()).toContain("project/.studio/security-cache.json");

    const result = await clean(DEFAULT);

    expect(result.left).toEqual([]);
    expect(result.failed).toEqual([]);
    expect(tree()).toEqual(before);
  });

  it("knows the text of the .gitignore the agent writes", () => {
    const dir = path.join(cwd, ".studio");
    fs.mkdirSync(dir);
    ensureStudioDirIgnored(dir);
    expect(fs.readFileSync(path.join(dir, ".gitignore"), "utf-8")).toBe(
      IGNORE_FILE_TEXT,
    );
  });

  it("knows every source file that writes to disk", () => {
    const src = path.resolve(import.meta.dirname, "..");
    const writes =
      /\b(?:writeFile|appendFile|createWriteStream|copyFile|rename|mkdtemp|symlink)(?:Sync)?\(|\.DatabaseSync\(/;
    const writers = (
      fs.readdirSync(src, { recursive: true, encoding: "utf-8" }) as string[]
    )
      .filter((file) => file.endsWith(".ts") && !file.endsWith(".spec.ts"))
      .filter((file) =>
        writes.test(fs.readFileSync(path.join(src, file), "utf-8")),
      )
      .map((file) => file.split(path.sep).join("/"))
      .sort();

    expect(
      writers,
      "A source file started or stopped writing to disk. If it writes a file that stays, add the name to files/studio-files.ts, so that `expressots-studio clean` removes it, and let studioWrites() above write it. Then correct this list.",
    ).toEqual([
      "access/studio-dir.ts",
      "coverage/history.ts",
      "files/clean.ts", // a copy in the temporary folder, removed at once
      "identity/install-id.ts",
      "recording/request-recorder.ts",
      "run-command.ts", // in the temporary folder, removed at once
      "security/osv-cache.ts",
    ]);
  });
});

describe("cleanStudioFiles in .studio", () => {
  it("removes the database with the files SQLite keeps beside it", async () => {
    const before = tree();
    for (const suffix of ["", "-wal", "-shm", "-journal"]) {
      write(`project/.studio/studio.db${suffix}`);
    }
    const result = await clean(DEFAULT);
    expect(relative(result.removed)).toEqual([
      ".studio/studio.db",
      ".studio/studio.db-wal",
      ".studio/studio.db-shm",
      ".studio/studio.db-journal",
      ".studio",
    ]);
    expect(tree()).toEqual(before);
  });

  it("leaves foreign files, the folder, and the .gitignore that hides them", async () => {
    write("project/.studio/studio.db");
    write("project/.studio/.gitignore", IGNORE_FILE_TEXT);
    write("project/.studio/notes.md");
    write("project/.studio/sub/deep.txt");

    const result = await clean(DEFAULT);

    expect(relative(result.removed)).toEqual([".studio/studio.db"]);
    expect(relative(result.left.map((entry) => entry.path)).sort()).toEqual([
      ".studio/.gitignore",
      ".studio/notes.md",
      ".studio/sub",
    ]);
    expect(tree()).toContain("project/.studio/sub/deep.txt");
    expect(tree()).toContain("project/.studio/notes.md");
  });

  it("leaves the coverage settings a person wrote", async () => {
    write("project/.studio/studio.db");
    write("project/.studio/coverage.json", '{"runner":"jest"}');
    const result = await clean(DEFAULT);
    expect(result.left).toEqual([
      {
        path: path.join(cwd, ".studio", "coverage.json"),
        why: "your coverage settings, which Studio only reads",
      },
    ]);
    expect(tree()).toContain("project/.studio/coverage.json");
  });

  it("leaves a .gitignore somebody changed", async () => {
    write("project/.studio/studio.db");
    write("project/.studio/.gitignore", "studio.db\n");
    const result = await clean(DEFAULT);
    expect(relative(result.removed)).toEqual([".studio/studio.db"]);
    expect(tree()).toContain("project/.studio/.gitignore");
  });

  it("finds nothing when there is nothing", async () => {
    const before = tree();
    expect(await clean(DEFAULT)).toEqual({ removed: [], left: [], failed: [] });
    expect(tree()).toEqual(before);
  });
});

describe("cleanStudioFiles with a database elsewhere", () => {
  it.each(["x.db", "../data/x.db"])(
    "%s: removes Studio's files and no others",
    async (dbPath) => {
      write("data/customers.csv");
      write("project/config.json", "{}");
      write("project/.gitignore", "node_modules\n");
      write("data/config.json", "{}");
      const before = tree();
      await studioWrites(dbPath);

      const result = await clean(dbPath);

      expect(result.left).toEqual([]);
      expect(result.failed).toEqual([]);
      expect(tree()).toEqual(before);
    },
  );

  it("leaves files that only share a name with Studio's", async () => {
    write("project/coverage-history.json", '{"mine":true}');
    write("project/security-cache.json", "not JSON");
    write("project/coverage.json", "{}");
    write("project/x.db-wal");
    const before = tree();
    const result = await clean("x.db");
    expect(result.removed).toEqual([]);
    expect(result.left).toHaveLength(4);
    expect(tree()).toEqual(before);
  });

  it("leaves a file that is no database", async () => {
    const before = tree();
    const result = await clean("package.json");
    expect(result.left[0].why).toBe("not a database that Studio wrote");
    expect(tree()).toEqual(before);
  });

  it.runIf(sqlite)("leaves a database with other tables in it", async () => {
    await studioWrites("x.db");
    const db = new sqlite!.DatabaseSync(path.join(cwd, "x.db"));
    db.exec("CREATE TABLE customers (id INTEGER)");
    db.close();

    const result = await clean("x.db");

    expect(result.left[0].why).toContain("tables of your own");
    expect(tree()).toContain("project/x.db");
    expect(tree()).not.toContain("project/x.db-wal");
  });

  it.runIf(sqlite)(
    "knows a database whose tables are only in the log",
    async () => {
      const recorder = new RequestRecorder(path.join(cwd, "live.db"));
      await recorder.initialize();
      // What a crash leaves behind: the files of an open database.
      for (const suffix of ["", "-wal"]) {
        fs.copyFileSync(
          path.join(cwd, `live.db${suffix}`),
          path.join(cwd, `x.db${suffix}`),
        );
      }
      recorder.close();

      const result = await clean("x.db");
      expect(relative(result.removed)).toEqual(["x.db", "x.db-wal"]);
    },
  );

  it.skipIf(sqlite)(
    "says when this Node cannot read the database",
    async () => {
      write("project/x.db", "SQLite format 3\0 and more");
      const result = await clean("x.db");
      expect(result.left[0].why).toContain("Node 22.13");
      expect(tree()).toContain("project/x.db");
    },
  );

  it("leaves the default database when another one is named", async () => {
    write("project/.studio/studio.db");
    write("project/.studio/config.json");
    write("project/.studio/.gitignore", IGNORE_FILE_TEXT);
    const result = await clean("x.db");
    expect(relative(result.removed)).toEqual([".studio/config.json"]);
    expect(result.left[0].why).toContain("belongs to another database");
    expect(tree()).toContain("project/.studio/studio.db");
    expect(tree()).toContain("project/.studio/.gitignore");
  });

  it.each([".", ".studio", "src"])(
    "refuses the folder %s and names the fix",
    async (dbPath) => {
      write("project/.studio/studio.db");
      const before = tree();
      await expect(clean(dbPath)).rejects.toThrow(
        `for example ${path.join(dbPath, "studio.db")}`,
      );
      expect(tree()).toEqual(before);
    },
  );
});

describe("cleanStudioFiles and symbolic links", () => {
  // Windows allows a junction to a folder without special rights.
  const linkDir = (target: string, link: string): void =>
    fs.symlinkSync(path.join(root, target), path.join(root, link), "junction");

  it("does not follow .studio, and says how to clean its target", async () => {
    write("elsewhere/studio.db");
    write("elsewhere/family.jpg");
    linkDir("elsewhere", "project/.studio");
    const before = tree();
    const result = await clean(DEFAULT);
    expect(result.removed).toEqual([]);
    expect(result.left[0].why).toContain(
      `--db-path ${path.join(root, "elsewhere", "studio.db")}`,
    );
    expect(tree()).toEqual(before);
  });

  it("does not follow a link inside .studio", async () => {
    write("elsewhere/family.jpg");
    write("project/.studio/studio.db");
    linkDir("elsewhere", "project/.studio/more");
    const result = await clean(DEFAULT);
    expect(result.left).toEqual([
      {
        path: path.join(cwd, ".studio", "more"),
        why: "a symbolic link, and Studio writes none",
      },
    ]);
    expect(tree()).toContain("elsewhere/family.jpg");
    expect(tree()).toContain("project/.studio/more");
  });

  it.skipIf(process.platform === "win32")(
    "leaves a link in the place of the database",
    async () => {
      write("elsewhere/real.db");
      fs.mkdirSync(path.join(cwd, ".studio"));
      fs.symlinkSync(
        path.join(root, "elsewhere/real.db"),
        path.join(cwd, ".studio/studio.db"),
      );
      const before = tree();
      expect((await clean(DEFAULT)).removed).toEqual([]);
      expect(tree()).toEqual(before);
    },
  );
});

describe("cleanStudioFiles with the database in use", () => {
  // Windows does not delete an open file. Elsewhere the refusal is played.
  it("keeps the database whole, removes the rest and names the fix", async () => {
    for (const name of ["studio.db", "studio.db-wal", "studio.db-shm"]) {
      write(`project/.studio/${name}`);
    }
    write("project/.studio/security-cache.json");
    const unlink = fs.unlinkSync;
    vi.spyOn(fs, "unlinkSync").mockImplementation((file) => {
      if (String(file).endsWith("studio.db")) {
        throw Object.assign(new Error("busy"), { code: "EBUSY" });
      }
      unlink(file);
    });

    const result = await clean(DEFAULT);

    expect(relative(result.removed)).toEqual([".studio/security-cache.json"]);
    expect(result.failed).toHaveLength(1);
    expect(result.failed[0].why).toContain("EBUSY: stop the application");
    expect(tree()).toContain("project/.studio/studio.db-wal");
    expect(tree()).toContain("project/.studio/studio.db-shm");
  });
});
