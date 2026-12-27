import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { JestConfigWithTsJest } from "ts-jest";

// The tests store their images outside the project.
process.env.UPLOAD_DIR = mkdtempSync(join(tmpdir(), "uploads-"));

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
