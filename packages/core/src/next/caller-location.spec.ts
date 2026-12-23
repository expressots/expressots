// callerLocation(): the file and line `describe()` shows, from the stack lines
// each runtime writes.

import { callerLocation } from "./registry";

/** What callerLocation() makes of a stack, in a working directory. */
function locate(
  lines: Array<string>,
  cwd = "/app",
): ReturnType<typeof callerLocation> {
  const original = Error.prepareStackTrace;
  const spy = jest.spyOn(process, "cwd").mockReturnValue(cwd);
  Error.prepareStackTrace = () =>
    ["Error", ...lines.map((line) => `    at ${line}`)].join("\n");
  try {
    return callerLocation();
  } finally {
    Error.prepareStackTrace = original;
    spy.mockRestore();
  }
}

const POSIX = "/app/src/user.ts";
const RELATIVE = "src/user.ts";

describe("callerLocation", () => {
  it.each([
    // Node, CommonJS.
    [`Object.<anonymous> (${POSIX}:7:3)`, RELATIVE],
    [`${POSIX}:7:3`, RELATIVE],
    [`async ${POSIX}:7:3`, RELATIVE],
    [`async Promise.make (${POSIX}:7:3)`, RELATIVE],
    [`new Users (${POSIX}:7:3)`, RELATIVE],
    [`Users.find [as handler] (${POSIX}:7:3)`, RELATIVE],
    // Node, ES module.
    [`file://${POSIX}:7:3`, RELATIVE],
    [`async file://${POSIX}:7:3`, RELATIVE],
    [`make (file://${POSIX}:7:3)`, RELATIVE],
    // Bun.
    [`<anonymous> (${POSIX}:7:3)`, RELATIVE],
    [`module code (${POSIX}:7:3)`, RELATIVE],
    // workerd, which has no working directory of the project.
    ["worker.js:7:3", "worker.js"],
    ["file:///worker.js:7:3", "/worker.js"],
    ["Object.fetch (file:///worker.js:7:3)", "/worker.js"],
    ["null.<anonymous> (index.js:7:3)", "index.js"],
    // esbuild names a wrapped module's function after its file.
    ["src/user.ts (/app/dist/bundle.js:7:3)", "dist/bundle.js"],
    // Folders with a space or parentheses.
    ["/app/my (admin)/user.ts:7:3", "my (admin)/user.ts"],
    ["make (/app/(admin)/user.ts:7:3)", "(admin)/user.ts"],
    // Outside the working directory, also where its name begins the same.
    ["/other/user.ts:7:3", "/other/user.ts"],
    ["/application/user.ts:7:3", "/application/user.ts"],
  ])("reads the frame: at %s", (line, file) => {
    expect(locate([line])).toEqual({ file, line: 7 });
  });

  it.each([
    "make (C:\\app\\src\\user.ts:7:3)",
    "C:\\app\\src\\user.ts:7:3",
    "file:///C:/app/src/user.ts:7:3",
    "make (file:///C:/app/src/user.ts:7:3)",
  ])("reads the frame on Windows: at %s", (line) => {
    expect(locate([line], "C:\\app")).toEqual({ file: RELATIVE, line: 7 });
  });

  it("keeps a Windows path outside the working directory whole", () => {
    expect(locate(["C:\\Program Files (x86)\\user.ts:7:3"], "C:\\app")).toEqual(
      { file: "C:/Program Files (x86)/user.ts", line: 7 },
    );
  });

  it("keeps a file whole when the working directory is the root", () => {
    expect(locate([`${POSIX}:7:3`], "/")).toEqual({ file: POSIX, line: 7 });
  });

  it.each(["src", "lib/cjs", "lib/esm"])(
    "skips this package's own frames in %s, and the runtime's",
    (folder) => {
      expect(
        locate([
          `callerLocation (/app/packages/core/${folder}/next/registry.js:1:2)`,
          `file:///app/packages/core/${folder}/next/controller.js:1:2`,
          "Module._compile (node:internal/modules/cjs/loader:1941:14)",
          "node:internal/main/run_main_module:36:49",
          "Array.map (<anonymous>)",
          "native",
          `${POSIX}:7:3`,
        ]),
      ).toEqual({ file: RELATIVE, line: 7 });
    },
  );

  it("does not skip a spec beside the package's own files", () => {
    expect(callerLocation()?.file).toMatch(/caller-location\.spec\.ts$/);
  });

  it("gives nothing where no frame names a file", () => {
    expect(locate(["Array.map (<anonymous>)"])).toBeUndefined();
    expect(locate([])).toBeUndefined();
  });
});
