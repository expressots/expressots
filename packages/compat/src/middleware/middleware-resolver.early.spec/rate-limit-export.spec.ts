import fs from "fs";
import os from "os";
import path from "path";
import { middlewareResolver } from "../middleware-resolver";

// The shape of express-rate-limit 8.7: a deprecated function with the named
// export on it.
const deprecatedDefault = jest.fn();
const rateLimit = jest.fn(() => "limiter");
jest.mock(
  "express-rate-limit",
  () => Object.assign(deprecatedDefault, { rateLimit }),
  { virtual: true },
);

describe("rateLimit", () => {
  const savedCwd = process.cwd();
  let dir: string;

  beforeAll(() => {
    // The resolver looks for the package in the application's folder.
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-rate-limit-"));
    const pkg = path.join(dir, "node_modules/express-rate-limit");
    fs.mkdirSync(pkg, { recursive: true });
    fs.writeFileSync(path.join(pkg, "index.js"), "");
    process.chdir(dir);
  });

  afterAll(() => {
    process.chdir(savedCwd);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("uses the named export, not the deprecated default", () => {
    expect(middlewareResolver("rateLimit", { limit: 1 })).toBe("limiter");
    expect(rateLimit).toHaveBeenCalledWith({ limit: 1 });
    expect(deprecatedDefault).not.toHaveBeenCalled();
  });
});
