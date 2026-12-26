import * as fs from "node:fs";
import * as path from "node:path";
import {
  ERROR_TYPE_BASE_URI,
  ERROR_TYPE_BLANK,
  errorTypeUri,
  errorTypeUriForStatus,
} from "./error-type";

describe("problem type URIs", () => {
  it("live on the documentation site, which the project owns", () => {
    expect(ERROR_TYPE_BASE_URI).toBe(
      "https://doc.expresso-ts.com/docs/errors/",
    );
  });

  it("are the base followed by the type's name", () => {
    expect(errorTypeUri("not-found")).toBe(
      "https://doc.expresso-ts.com/docs/errors/not-found",
    );
    expect(errorTypeUri("validation-failed")).toBe(
      "https://doc.expresso-ts.com/docs/errors/validation-failed",
    );
  });

  it.each([
    [400, "bad-request"],
    [401, "unauthorized"],
    [403, "forbidden"],
    [404, "not-found"],
    [409, "conflict"],
    [415, "unsupported-media-type"],
    [422, "validation-failed"],
    [500, "internal-server-error"],
  ])("status %i has the type %s", (status, name) => {
    expect(errorTypeUriForStatus(status)).toBe(`${ERROR_TYPE_BASE_URI}${name}`);
  });

  it.each([402, 418, 429, 503])(
    "status %i has no page, so its type is about:blank",
    (status) => {
      expect(errorTypeUriForStatus(status)).toBe(ERROR_TYPE_BLANK);
      expect(ERROR_TYPE_BLANK).toBe("about:blank");
    },
  );
});

describe("the framework's source", () => {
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

  it("builds every type URI through this module", () => {
    const root = path.resolve(__dirname, "..");
    const own = path.join(root, "error", "error-type.ts");
    // Code, not comments: a string that holds an error page's address.
    const written = /["'`]https?:\/\/[^"'`\s]*\/errors\//;
    const offenders = sources(root)
      .filter((file) => file !== own)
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
