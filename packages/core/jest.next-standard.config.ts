import type { JestConfigWithTsJest } from "ts-jest";

// The v5 API's specs again, compiled with standard decorators and run
// without reflect-metadata: the mode v5 teaches. jest.config.ts runs the
// same files with legacy decorators, as v4 projects have them.
const config: JestConfigWithTsJest = {
  testEnvironment: "node",
  // On GitHub a failed test names itself in the job's annotations.
  reporters: process.env.GITHUB_ACTIONS
    ? ["default", "github-actions"]
    : ["default"],
  roots: ["<rootDir>/src/next"],
  testRegex: "\\.spec\\.ts$",
  testPathIgnorePatterns: ["/node_modules/", "/lib/"],
  moduleNameMapper: {
    "^(\\.{1,2}/.*)\\.js$": "$1",
  },
  transform: {
    "^.+\\.ts$": ["ts-jest", { tsconfig: "tsconfig.next-standard.json" }],
  },
};

export default config;
