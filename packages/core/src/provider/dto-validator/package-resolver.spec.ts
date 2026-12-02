// What `packageResolver` returns and says, with real packages on disk.
//
// The resolver decides whether optional features run at all (validation,
// render engines, uploads), and it reports through a warning, so both the
// result and the wording are checked: a package that is installed must
// never be reported as "not installed".

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { Logger } from "../logger/logger.provider";
import { importResolvedFile, packageResolver } from "./package-resolver";

describe("packageResolver", () => {
  let appDir: string;
  let warnings: Array<string>;

  /** Put a package with the given entry file in the application. */
  function install(name: string, source: string): void {
    const dir = path.join(appDir, "node_modules", name);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({ name, version: "1.0.0", main: "index.js" }),
    );
    fs.writeFileSync(path.join(dir, "index.js"), source);
  }

  beforeEach(() => {
    appDir = fs.realpathSync(
      fs.mkdtempSync(path.join(os.tmpdir(), "package-resolver-")),
    );
    warnings = [];
    jest.spyOn(process, "cwd").mockReturnValue(appDir);
    jest
      .spyOn(Logger.prototype, "warn")
      .mockImplementation((message: string) => {
        warnings.push(message);
      });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    fs.rmSync(appDir, { recursive: true, force: true });
  });

  it("returns a package that exports an object", async () => {
    install("exports-object", "module.exports = { answer: 42 };");

    const loaded = await packageResolver("exports-object");

    expect(loaded.answer).toBe(42);
    expect(warnings).toEqual([]);
  });

  it("calls a package that exports a function, with the options", async () => {
    install(
      "exports-factory",
      "module.exports = (first, second) => ({ made: [first, second] });",
    );

    const loaded = await packageResolver("exports-factory", "a", "b");

    expect(loaded).toEqual({ made: ["a", "b"] });
    expect(warnings).toEqual([]);
  });

  it("resolves from the application's working directory", async () => {
    install("only-in-this-app", "module.exports = { here: true };");

    expect((await packageResolver("only-in-this-app")).here).toBe(true);

    jest.spyOn(process, "cwd").mockReturnValue(os.tmpdir());

    expect(await packageResolver("only-in-this-app")).toBeUndefined();
  });

  it("says a missing package is not installed", async () => {
    const loaded = await packageResolver("expressots-package-not-there");

    expect(loaded).toBeUndefined();
    expect(warnings).toEqual([
      "Package [expressots-package-not-there] not installed. Please install it using your package manager.",
    ]);
  });

  it("does not call an installed package that fails to load 'not installed'", async () => {
    install("throws-on-load", "throw new Error('native binding missing');");

    const loaded = await packageResolver("throws-on-load");

    expect(loaded).toBeUndefined();
    expect(warnings).toEqual([
      "Package [throws-on-load] is installed but could not be loaded: native binding missing",
    ]);
  });
});

describe("importResolvedFile", () => {
  /** An absolute path in the form the current platform uses. */
  const file = path.join(os.tmpdir(), "some-package", "index.js");

  it("imports the path as given when that works", async () => {
    const seen: Array<string> = [];

    const loaded = await importResolvedFile(file, async (specifier) => {
      seen.push(specifier);
      return { loaded: true };
    });

    expect(loaded).toEqual({ loaded: true });
    expect(seen).toEqual([file]);
  });

  it("tries a file URL when the path is not a valid specifier", async () => {
    // What Node answers on Windows, where `C:\...` reads as a URL whose
    // scheme is `c:`.
    const seen: Array<string> = [];

    const loaded = await importResolvedFile(file, async (specifier) => {
      seen.push(specifier);
      if (!specifier.startsWith("file://")) {
        throw Object.assign(new Error("unsupported scheme"), {
          code: "ERR_UNSUPPORTED_ESM_URL_SCHEME",
        });
      }
      return { loaded: true };
    });

    expect(loaded).toEqual({ loaded: true });
    expect(seen).toHaveLength(2);
    expect(seen[1]).toMatch(/^file:\/\/.*some-package\/index\.js$/);
  });

  it("uses require where the runtime refuses import()", async () => {
    // What Node answers inside Jest, for code Jest did not compile itself.
    const required: Array<string> = [];

    const loaded = await importResolvedFile(
      file,
      async () => {
        throw Object.assign(new TypeError("dynamic import refused"), {
          code: "ERR_VM_DYNAMIC_IMPORT_CALLBACK_MISSING_FLAG",
        });
      },
      (target) => {
        required.push(target);
        return { required: true };
      },
    );

    expect(loaded).toEqual({ required: true });
    expect(required).toEqual([file]);
  });

  it("passes any other failure on", async () => {
    await expect(
      importResolvedFile(file, async () => {
        throw new Error("syntax error in the package");
      }),
    ).rejects.toThrow("syntax error in the package");
  });
});
