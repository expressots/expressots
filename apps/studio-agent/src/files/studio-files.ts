/**
 * Every file Studio writes, in one place.
 *
 * The code that writes a file takes its name from here, and
 * `expressots-studio clean` removes what is listed here and nothing else.
 * `files.spec.ts` fails when a source file starts to write to disk without
 * being known there.
 */

/** Database used when no `dbPath` is given; its folder is Studio's own. */
export const DEFAULT_DB_NAME = "studio.db";

/** What SQLite keeps beside a database, as suffixes of its path. */
export const DATABASE_SIDECARS = ["-wal", "-shm", "-journal"] as const;

/** The tables of the request recorder. A database with others is not ours. */
export const DATABASE_TABLES = ["requests", "responses", "traces"] as const;

export const COVERAGE_HISTORY_FILE = "coverage-history.json";
export const SECURITY_CACHE_FILE = "security-cache.json";
export const INSTALL_CONFIG_FILE = "config.json";

/** Settings a person writes. Studio reads them and never writes them. */
export const COVERAGE_SETTINGS_FILE = "coverage.json";

/** Written by `ensureStudioDirIgnored` into a folder named `.studio`. */
export const IGNORE_FILE = ".gitignore";
export const IGNORE_FILE_TEXT =
  "# Local Studio state; may contain recorded requests.\n*\n";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Files Studio writes into the folder of the database, whatever that folder
 * is. Outside `.studio` a file of the same name can be somebody else's, so
 * each entry says how its parsed content is recognised.
 */
export const FILES_BESIDE_DATABASE: ReadonlyArray<{
  name: string;
  isOurs: (content: unknown) => boolean;
}> = [
  {
    name: COVERAGE_HISTORY_FILE,
    isOurs: (content) =>
      Array.isArray(content) &&
      content.length > 0 &&
      content.every(
        (point) =>
          isRecord(point) &&
          ["at", "lines", "branches", "statements", "functions"].every(
            (key) => typeof point[key] === "number",
          ),
      ),
  },
  {
    name: SECURITY_CACHE_FILE,
    isOurs: (content) =>
      isRecord(content) &&
      typeof content.version === "number" &&
      isRecord(content.entries),
  },
];

/**
 * Files Studio writes into `.studio` of the working directory, wherever the
 * database is. Their names are common ones, so they are Studio's only there.
 */
export const FILES_IN_STUDIO_DIR: ReadonlyArray<string> = [INSTALL_CONFIG_FILE];
