import type { JestConfigWithTsJest } from "ts-jest";

// createTestApp() with a v5 application again, whose spec and whose v5 API are
// compiled with standard decorators: the mode v5 teaches. jest.config.ts runs
// the same file with legacy decorators, which the v4 code here always has.
const config: JestConfigWithTsJest = {
  testEnvironment: "node",
  // On GitHub a failed test names itself in the job's annotations.
  reporters: process.env.GITHUB_ACTIONS
    ? ["default", "github-actions"]
    : ["default"],
  roots: ["<rootDir>/src/testing"],
  testRegex: "/v5-test-app\\.spec\\.ts$",
  testPathIgnorePatterns: ["/node_modules/", "/lib/"],
  moduleNameMapper: {
    "^@expressots/compat/v5-shared$": "<rootDir>/src/v5-shared",
    "^(\\.{1,2}/.*)\\.js$": "$1",
  },
  transform: {
    "/core/src/next/.+\\.ts$|\\.spec\\.ts$": [
      "ts-jest",
      { tsconfig: "tsconfig.next-standard.json" },
    ],
    "^.+\\.ts$": "<rootDir>/test/legacy-transform.js",
  },
};

export default config;
