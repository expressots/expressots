import type { JestConfigWithTsJest } from "ts-jest";

// src/api.ts listens when a test imports it: on any free port.
process.env.PORT = "0";

const config: JestConfigWithTsJest = {
    testEnvironment: "node",
    roots: ["<rootDir>/test"],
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
