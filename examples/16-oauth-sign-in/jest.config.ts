import type { JestConfigWithTsJest } from "ts-jest";

const config: JestConfigWithTsJest = {
    testEnvironment: "node",
    roots: ["<rootDir>/test"],
    // The application reads its settings when it is imported.
    setupFiles: ["<rootDir>/test/env.ts"],
    transform: { "^.+\\.ts$": ["ts-jest", { tsconfig: "tsconfig.json" }] },
};

export default config;
