/**
 * Removes the files Studio wrote, and nothing else.
 *
 * `dbPath` may point anywhere, a project root included, so files go by name,
 * one at a time. Only a folder named `.studio` is Studio's own, and it is
 * removed only once it is empty.
 */

// The default import, so that a test can stand in for a locked file.
import fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { STUDIO_DIR_NAME } from "../access/studio-dir.js";
import { loadNodeSqlite } from "../recording/request-recorder.js";
import {
  COVERAGE_SETTINGS_FILE,
  DATABASE_SIDECARS,
  DATABASE_TABLES,
  DEFAULT_DB_NAME,
  FILES_BESIDE_DATABASE,
  FILES_IN_STUDIO_DIR,
  IGNORE_FILE,
  IGNORE_FILE_TEXT,
} from "./studio-files.js";

/** A path `cleanStudioFiles` did not remove, and the reason. */
export interface KeptPath {
  path: string;
  why: string;
}

/** What `cleanStudioFiles` did. All paths are absolute. */
export interface CleanResult {
  removed: string[];
  /** Left on purpose. */
  left: KeptPath[];
  /** Should have been removed and could not be. */
  failed: KeptPath[];
}

/** Options of {@link cleanStudioFiles}. */
export interface CleanOptions {
  /** The database path Studio was started with, relative to `cwd`. */
  dbPath: string;
  /** The directory Studio was started in. Default: `process.cwd()`. */
  cwd?: string;
}

const WHY_LINK = "a symbolic link, and Studio writes none";
const WHY_SETTINGS = "your coverage settings, which Studio only reads";

function errorCode(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException | undefined)?.code;
}

/** `lstat`, so a link is seen as a link. `null` when nothing is there. */
function look(file: string): fs.Stats | null {
  try {
    return fs.lstatSync(file);
  } catch (error) {
    const code = errorCode(error);
    if (code === "ENOENT" || code === "ENOTDIR") return null;
    throw error;
  }
}

function isSqliteFile(file: string): boolean {
  const magic = "SQLite format 3\0";
  const head = Buffer.alloc(magic.length);
  const fd = fs.openSync(file, "r");
  try {
    fs.readSync(fd, head, 0, head.length, 0);
  } finally {
    fs.closeSync(fd);
  }
  return head.toString("latin1") === magic;
}

/**
 * Why the database at `file` must stay, or `null` when Studio wrote it and
 * nobody else added a table. Reads a copy: opening the file itself would
 * create files beside a database that may not be Studio's.
 */
async function whyNotStudioDatabase(file: string): Promise<string | null> {
  if (!isSqliteFile(file)) return "not a database that Studio wrote";

  const sqlite = await loadNodeSqlite();
  if (!sqlite) {
    return "this version of Node cannot read it to see whether Studio wrote it; run `clean` with Node 22.13 or later, or delete it yourself";
  }

  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "studio-clean-"));
  try {
    const copy = path.join(temp, "copy.db");
    fs.copyFileSync(file, copy);
    // The tables can still be in the write-ahead log alone.
    if (look(`${file}-wal`)?.isFile()) {
      fs.copyFileSync(`${file}-wal`, `${copy}-wal`);
    }
    const db = new sqlite.DatabaseSync(copy);
    try {
      const tables = db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\'",
        )
        .all()
        .map((row) => (row as { name: string }).name);
      const ours: readonly string[] = DATABASE_TABLES;
      if (!ours.every((name) => tables.includes(name))) {
        return "not a database that Studio wrote";
      }
      return tables.every((name) => ours.includes(name))
        ? null
        : "a database that holds tables of your own beside Studio's";
    } finally {
      db.close();
    }
  } catch {
    return "it could not be read to see whether Studio wrote it; stop the application and run `clean` again, or delete it yourself";
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

function hasContent(
  file: string,
  isOurs: (content: unknown) => boolean,
): boolean {
  try {
    return isOurs(JSON.parse(fs.readFileSync(file, "utf-8")));
  } catch {
    return false;
  }
}

/**
 * Remove what Studio wrote for `dbPath`: the database with its `-wal`,
 * `-shm` and `-journal` files, the files beside it, and the files in
 * `.studio`. A folder is removed only when it is named `.studio` and empty.
 *
 * Throws when `dbPath` is a folder. A file that cannot be removed does not
 * stop the others; it is reported in `failed`.
 *
 * @internal Used by `expressots-studio clean`.
 */
export async function cleanStudioFiles(
  options: CleanOptions,
): Promise<CleanResult> {
  const cwd = path.resolve(options.cwd ?? process.cwd());
  const dbFile = path.resolve(cwd, options.dbPath);
  const dbDir = path.dirname(dbFile);
  const inStudioDir = path.basename(dbDir) === STUDIO_DIR_NAME;

  if (look(dbFile)?.isDirectory()) {
    throw new Error(
      `--db-path names a folder: ${dbFile}. Name the database file in it, for example ${path.join(options.dbPath, DEFAULT_DB_NAME)}.`,
    );
  }

  const removed: string[] = [];
  const left = new Map<string, string>();
  const failed = new Map<string, string>();

  const fail = (file: string, error: unknown): void => {
    failed.set(
      file,
      `${errorCode(error) ?? String(error)}: stop the application and Studio, which may have it open, make sure that you may write to its folder, and run \`clean\` again`,
    );
  };

  /** Whether `file` is gone afterwards. */
  const remove = (file: string): boolean => {
    try {
      fs.unlinkSync(file);
      removed.push(file);
      return true;
    } catch (error) {
      if (errorCode(error) === "ENOENT") return true;
      fail(file, error);
      return false;
    }
  };

  /** Whether a regular file is there; anything else of that name stays. */
  const isPlainFile = (file: string): boolean => {
    const stat = look(file);
    if (!stat) return false;
    if (stat.isFile()) return true;
    left.set(file, stat.isSymbolicLink() ? WHY_LINK : "not a file");
    return false;
  };

  /** Whether `.studio` itself can be entered. */
  const canEnter = (dir: string, dbName: string): boolean => {
    const stat = look(dir);
    if (!stat) return false;
    if (stat.isDirectory()) return true;
    if (!stat.isSymbolicLink()) {
      left.set(dir, "a file, and Studio writes a folder of that name");
      return false;
    }
    let target: string | null = null;
    try {
      target = fs.realpathSync(dir);
    } catch {
      // The link leads nowhere.
    }
    left.set(
      dir,
      target
        ? `a symbolic link, which \`clean\` does not follow; to clean there, run it with --db-path ${path.join(target, dbName)}`
        : "a symbolic link that leads nowhere",
    );
    return false;
  };

  const cleanDatabase = async (): Promise<void> => {
    const sidecars = DATABASE_SIDECARS.map((suffix) => dbFile + suffix);
    const there = look(dbFile) !== null;

    if (there) {
      if (!isPlainFile(dbFile)) return;
      const isDefault =
        inStudioDir && path.basename(dbFile) === DEFAULT_DB_NAME;
      const why = isDefault ? null : await whyNotStudioDatabase(dbFile);
      if (why) {
        left.set(dbFile, why);
        return;
      }
      // First, and alone: a database that stays, because Windows does not
      // delete an open file, still needs the files beside it.
      if (!remove(dbFile)) return;
    }

    for (const sidecar of sidecars) {
      if (!isPlainFile(sidecar)) continue;
      if (there || inStudioDir) remove(sidecar);
      else {
        left.set(
          sidecar,
          "its database is gone, so nothing shows whether Studio wrote it; delete it yourself if it is not needed",
        );
      }
    }
  };

  const cleanBesideDatabase = (): void => {
    for (const { name, isOurs } of FILES_BESIDE_DATABASE) {
      const file = path.join(dbDir, name);
      if (left.has(file) || !isPlainFile(file)) continue;
      if (inStudioDir || hasContent(file, isOurs)) remove(file);
      else left.set(file, "its content is not what Studio writes");
    }
    const settings = path.join(dbDir, COVERAGE_SETTINGS_FILE);
    if (look(settings) && !left.has(settings)) left.set(settings, WHY_SETTINGS);
  };

  /** Files that are Studio's only in `.studio`, then the folder itself. */
  const cleanStudioDir = (dir: string): void => {
    for (const name of FILES_IN_STUDIO_DIR) {
      const file = path.join(dir, name);
      if (!left.has(file) && isPlainFile(file)) remove(file);
    }

    const ignoreFile = path.join(dir, IGNORE_FILE);
    const ignoreIsOurs =
      look(ignoreFile)?.isFile() === true &&
      fs.readFileSync(ignoreFile, "utf-8") === IGNORE_FILE_TEXT;
    const others = fs
      .readdirSync(dir)
      .filter((name) => !(ignoreIsOurs && name === IGNORE_FILE));

    if (others.length === 0) {
      if (ignoreIsOurs && !remove(ignoreFile)) return;
      try {
        fs.rmdirSync(dir);
        removed.push(dir);
      } catch (error) {
        fail(dir, error);
      }
      return;
    }

    for (const name of others) {
      const file = path.join(dir, name);
      if (left.has(file) || failed.has(file)) continue;
      left.set(file, whyInStudioDir(dir, name));
    }
    // It hides the files that stay, recorded requests among them, from git.
    if (ignoreIsOurs)
      left.set(ignoreFile, "keeps the files left here out of git");
  };

  const whyInStudioDir = (dir: string, name: string): string => {
    if (look(path.join(dir, name))?.isSymbolicLink()) return WHY_LINK;
    if (name === COVERAGE_SETTINGS_FILE) return WHY_SETTINGS;
    const ofDefaultDatabase = [
      DEFAULT_DB_NAME,
      ...DATABASE_SIDECARS.map((suffix) => DEFAULT_DB_NAME + suffix),
      ...FILES_BESIDE_DATABASE.map((file) => file.name),
    ];
    return ofDefaultDatabase.includes(name)
      ? `belongs to another database; run \`clean\` with --db-path ${path.join(dir, DEFAULT_DB_NAME)}`
      : "not a file that Studio writes for this database";
  };

  if (!inStudioDir || canEnter(dbDir, path.basename(dbFile))) {
    await cleanDatabase();
    cleanBesideDatabase();
    if (inStudioDir) cleanStudioDir(dbDir);
  }

  // Studio keeps its install id in `.studio` of the directory it starts in,
  // also when the database is elsewhere.
  if (!inStudioDir) {
    const home = path.join(cwd, STUDIO_DIR_NAME);
    if (dbFile !== home && canEnter(home, DEFAULT_DB_NAME)) {
      cleanStudioDir(home);
    }
  }

  const kept = (entries: Map<string, string>): KeptPath[] =>
    [...entries].map(([file, why]) => ({ path: file, why }));
  return { removed, left: kept(left), failed: kept(failed) };
}
