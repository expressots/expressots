import type { JestConfigWithTsJest } from "ts-jest";

const config: JestConfigWithTsJest = {
    testEnvironment: "node",
    roots: ["<rootDir>/test"],
    // The application reads its settings when it is imported.
    setupFiles: ["<rootDir>/test/env.ts"],
    transform: {
        "^.+\\.ts$": [
            "ts-jest",
            {
                tsconfig: "tsconfig.json",
                // TS151002 asks for isolatedModules, which would stop type
                // checking the tests. Every other diagnostic stays on.
                diagnostics: { ignoreCodes: [151002] },
            },
        ],
    },
};

export default config;
