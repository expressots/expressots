import * as fs from "node:fs";
import * as path from "node:path";
import { ERROR_TYPE_BASE_URI } from "@expressots/core-v5/diagnostics";

describe("this package's source", () => {
  /** Every TypeScript source file under `dir`, tests left out. */
  function sources(dir: string): Array<string> {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return sources(full);
      return /\.ts$/.test(entry.name) && !/\.spec\.ts$/.test(entry.name)
        ? [full]
        : [];
    });
  }

  // A type URI written out where it is used is how thirty-one of them came
  // to point at two domains the project does not own. An example in a
  // comment may show the real address; nothing may name another one.
  it("names no error page outside the documentation site", () => {
    const root = path.resolve(__dirname, "..");
    const offenders = sources(root)
      .filter((file) =>
        (
          fs
            .readFileSync(file, "utf8")
            .match(/https?:\/\/[^"'`\s]*\/errors\/[^"'`\s]*/g) ?? []
        ).some((uri) => !uri.startsWith(ERROR_TYPE_BASE_URI)),
      )
      .map((file) => path.relative(root, file));

    expect(offenders).toEqual([]);
  });

  it("builds every type URI through core's error-type", () => {
    const root = path.resolve(__dirname, "..");
    // Code, not comments: a string that holds an error page's address.
    const written = /["'`]https?:\/\/[^"'`\s]*\/errors\//;
    const offenders = sources(root)
      .filter((file) =>
        fs
          .readFileSync(file, "utf8")
          .split("\n")
          .some((line) => written.test(line) && !/^\s*(\*|\/\/)/.test(line)),
      )
      .map((file) => path.relative(root, file));

    expect(offenders).toEqual([]);
  });
});
