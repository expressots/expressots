/** The build step that takes the comments out of the published ESM files. */

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { stripComments, stripDirectory } = require("../scripts/strip-comments.js") as {
  stripComments: (text: string) => string;
  stripDirectory: (directory: string) => void;
};

describe("stripComments", () => {
  it("removes line, block and JSDoc comments with their lines", () => {
    const text = [
      "// top",
      "/** Doc. */",
      "export class A {",
      "    /**",
      "     * A field.",
      "     */",
      "    x = 1; // why",
      "    // last",
      "}",
      "// end",
      "",
    ].join("\n");
    expect(stripComments(text)).toBe("export class A {\n    x = 1;\n}\n");
  });

  it.each([
    "/* @__PURE__ */",
    "/* #__PURE__ */",
    "/*@__PURE__*/",
    "/* @__NO_SIDE_EFFECTS__ */",
    "/* @vite-ignore */",
    "/* webpackIgnore: true */",
    '/* webpackChunkName: "a" */',
    "/* turbopackIgnore: true */",
    "/*! notice */",
    "/** @license MIT */",
    "/**\n * @preserve\n */",
  ])("keeps %s where it is", (mark) => {
    const text = `const a = /* gone */ ${mark} f(${mark} x);\n`;
    expect(stripComments(text)).toBe(`const a = ${mark} f(${mark} x);\n`);
  });

  it("keeps a source map's address, a notice after a removed comment, and a shebang", () => {
    const text =
      "#!/usr/bin/env node\n// gone\n//! notice\nf();\n// gone\n//# sourceMappingURL=a.js.map";
    expect(stripComments(text)).toBe(
      "#!/usr/bin/env node\n//! notice\nf();\n//# sourceMappingURL=a.js.map",
    );
  });

  it("leaves strings, templates and regular expressions alone", () => {
    const text = [
      'const url = "https://a.test/*x*/";',
      "const t = `// ${`/* ${url} */`} // ${1}`;",
      "const r = /[/*]\\/\\/ */g.test(url) / 2;",
      "",
    ].join("\n");
    expect(stripComments(text)).toBe(text);
    expect(stripComments("const t = `// ${/* gone */ 1} /* in */`;")).toBe(
      "const t = `// ${ 1} /* in */`;",
    );
  });

  it("keeps apart what a comment kept apart", () => {
    expect(stripComments("typeof/**/x;")).toBe("typeof x;");
    // The comment's line break ends the `return` and the first statement.
    expect(stripComments("() => { return /*\n*/ 1 };")).toBe("() => { return\n 1 };");
    expect(stripComments("a /*\n*/ b")).toBe("a\n b");
  });

  it("refuses a file that does not parse", () => {
    expect(() => stripComments("const = 1;")).toThrow("does not parse");
  });
});

describe("stripDirectory", () => {
  let directory: string;
  const write = (name: string, text: string): void => writeFileSync(join(directory, name), text);
  const read = (name: string): string => readFileSync(join(directory, name), "utf8");

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "strip-comments-"));
    jest.spyOn(process.stdout, "write").mockReturnValue(true);
  });
  afterEach(() => {
    jest.restoreAllMocks();
    rmSync(directory, { recursive: true });
  });

  it("strips .js and .mjs, not declarations", () => {
    for (const name of ["a.js", "b.mjs", "a.d.ts"]) write(name, "/** Doc. */\nexport {};\n");
    stripDirectory(directory);
    expect([read("a.js"), read("b.mjs"), read("a.d.ts")]).toEqual([
      "export {};\n",
      "export {};\n",
      "/** Doc. */\nexport {};\n",
    ]);
  });

  it("refuses a source map, which would point at the wrong lines", () => {
    write("a.js.map", "{}");
    expect(() => stripDirectory(directory)).toThrow("source map");
    rmSync(join(directory, "a.js.map"));
    write("a.js", "f();\n//# sourceMappingURL=data:application/json;base64,e30=");
    expect(() => stripDirectory(directory)).toThrow("inline source map");
  });
});
