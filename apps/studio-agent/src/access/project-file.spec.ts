import { describe, expect, it } from "vitest";
import * as path from "node:path";
import { isInside } from "./project-file.js";

describe("isInside", () => {
  it.each([
    ["openapi.json", true],
    ["docs\\a.json", true],
    ["C:\\app\\a.json", true],
    ["..\\a.json", false],
    ["C:\\app-two\\a.json", false],
    ["D:\\app\\a.json", false],
    ["D:a.json", false],
    ["\\\\server\\share\\a.json", false],
  ])("knows the drives of Windows: %s", (file, inside) => {
    expect(isInside("C:\\app", file, path.win32)).toBe(inside);
  });
});
