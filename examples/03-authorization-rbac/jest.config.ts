import { randomBytes } from "node:crypto";
import type { JestConfigWithTsJest } from "ts-jest";

// src/env.ts asks for these when a test imports the application.
process.env.JWT_SECRET ??= randomBytes(48).toString("base64");
process.env.DEMO_PASSWORD ??= randomBytes(16).toString("hex");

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
