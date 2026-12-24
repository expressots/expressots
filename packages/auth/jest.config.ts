import type { JestConfigWithTsJest } from "ts-jest";

const config: JestConfigWithTsJest = {
  testEnvironment: "node",
  // On GitHub a failed test names itself in the job's annotations.
  reporters: process.env.GITHUB_ACTIONS ? ["default", "github-actions"] : ["default"],
  roots: ["<rootDir>/src", "<rootDir>/test"],
  testRegex: ".*\\.spec\\.ts$",
  testPathIgnorePatterns: ["/node_modules/", "/lib/"],
  collectCoverageFrom: ["src/**/*.ts", "!**/*.spec.ts", "!src/**/index.ts"],
  moduleNameMapper: {
    "^@expressots/auth$": "<rootDir>/src/index.ts",
    "^(\\.{1,2}/.*)\\.js$": "$1",
  },
  transform: {
    "^.+\\.ts$": ["ts-jest", { tsconfig: "tsconfig.json", diagnostics: { ignoreCodes: [151002] } }],
  },
};

export default config;
