import type { JestConfigWithTsJest } from "ts-jest";

const config: JestConfigWithTsJest = {
  testEnvironment: "node",
  roots: ["<rootDir>/src", "<rootDir>/test"],
  testRegex: ".*\\.spec\\.ts$",
  // test/workerd runs test/behaviour.spec.ts again, inside workerd, with
  // its own install of Vitest and Wrangler.
  testPathIgnorePatterns: ["/node_modules/", "/lib/", "/test/workerd/"],
  collectCoverageFrom: ["src/**/*.ts", "!**/*.spec.ts", "!src/**/index.ts"],
  moduleNameMapper: {
    "^@expressots/micro$": "<rootDir>/src/index.ts",
    "^@expressots/micro/middleware$": "<rootDir>/src/middleware/index.ts",
    "^(\\.{1,2}/.*)\\.js$": "$1",
  },
  transform: {
    "^.+\\.ts$": ["ts-jest", { tsconfig: "tsconfig.json" }],
  },
};

export default config;
