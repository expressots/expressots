/**
 * The published ESM files of core, micro and auth: no comments but the marks
 * tools read, and none of the source's marks lost. It is here because auth
 * depends on the other two, so CI has built all three before it runs.
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { commentsOf, isKept } = require("../../micro/scripts/strip-comments.js") as {
  commentsOf: (text: string, fileName: string) => Array<string>;
  isKept: (comment: string) => boolean;
};

const filesIn = (directory: string, extension: RegExp): Array<string> =>
  readdirSync(directory, { recursive: true, encoding: "utf8" }).filter((name) =>
    extension.test(name),
  );

// Counted without the script, so that a mistake in its list of marks shows.
const pureMarks = (text: string): number => text.match(/\/\* ?[@#]__PURE__ ?\*\//g)?.length ?? 0;

describe.each(["core", "micro", "auth"])("lib/esm of %s", (name) => {
  const root = join(__dirname, "../..", name);
  const esm = join(root, "lib/esm");
  const files = filesIn(esm, /\.m?js$/);

  it("has no comments but the marks", () => {
    expect(files.length).toBeGreaterThan(0);
    const left = files.flatMap((file) =>
      commentsOf(readFileSync(join(esm, file), "utf8"), file)
        .filter((comment) => !isKept(comment))
        .map((comment) => `${file}: ${comment}`),
    );
    expect(left).toEqual([]);
  });

  it("has every mark of the source", () => {
    let pure = 0;
    for (const file of files) {
      const source = join(root, "src", file.replace(/\.m?js$/, ".ts"));
      expect(existsSync(source) ? "" : `${source} is gone: build ${name} again`).toBe("");
      const before = readFileSync(source, "utf8");
      const after = readFileSync(join(esm, file), "utf8");
      const marks = (text: string, fileName: string): Array<string> => [
        file,
        ...commentsOf(text, fileName).filter(isKept),
      ];
      expect(marks(after, file)).toEqual(marks(before, source));
      expect([file, pureMarks(after)]).toEqual([file, pureMarks(before)]);
      pure += pureMarks(after);
    }
    expect(pure).toBeGreaterThan(0);
  });

  it("keeps the JSDoc of the declarations", () => {
    const types = join(esm, "types");
    const cjsTypes = join(root, "lib/cjs/types");
    const declarations = filesIn(types, /\.d\.ts$/);
    expect(declarations.sort()).toEqual(filesIn(cjsTypes, /\.d\.ts$/).sort());
    let documented = 0;
    for (const file of declarations) {
      const text = readFileSync(join(types, file), "utf8");
      expect(text).toBe(readFileSync(join(cjsTypes, file), "utf8"));
      if (text.includes("/**")) documented++;
    }
    expect(documented).toBeGreaterThan(0);
  });
});
