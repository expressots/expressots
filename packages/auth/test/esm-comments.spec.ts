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

  // Parsing is what takes the time, so each built file is parsed once, by the
  // first test that asks. One that does not parse fails every test that reads it.
  const parsed = new Map<string, { text: string; comments: Array<string> }>();
  const built = (file: string): { text: string; comments: Array<string> } => {
    let result = parsed.get(file);
    if (!result) {
      const text = readFileSync(join(esm, file), "utf8");
      result = { text, comments: commentsOf(text, file) };
      parsed.set(file, result);
    }
    return result;
  };

  it("has no comments but the marks", () => {
    expect(files.length).toBeGreaterThan(0);
    const left = files.flatMap((file) =>
      built(file)
        .comments.filter((comment) => !isKept(comment))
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
      const { text: after, comments } = built(file);
      const marks = (all: Array<string>): Array<string> => [file, ...all.filter(isKept)];
      expect(marks(comments)).toEqual(marks(commentsOf(before, source)));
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
