import { afterEach, describe, expect, it } from "@jest/globals";
import { ChildProcess, spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { AddressInfo, createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const API = resolve(__dirname, "../src/api.ts");

describe("src/api.ts", () => {
    const cwd = mkdtempSync(join(tmpdir(), "micro-api-"));
    let service: ChildProcess | undefined;

    afterEach(() => {
        service?.kill();
        rmSync(cwd, { recursive: true, force: true });
    });

    it("listens on the PORT of .env", async () => {
        const port = await freePort();
        writeFileSync(join(cwd, ".env"), `PORT=${port}\n`);

        const { PORT: _port, ...env } = process.env;
        service = spawn(
            process.execPath,
            ["--import", `file://${require.resolve("tsx")}`, API],
            { cwd, env: { ...env, NODE_ENV: "test" }, stdio: "pipe" },
        );
        let output = "";
        service.stdout?.on("data", (chunk) => (output += chunk));
        service.stderr?.on("data", (chunk) => (output += chunk));

        await expect(
            answer(`http://localhost:${port}/health`, () => output),
        ).resolves.toMatchObject({ status: "ok" });
    }, 30_000);
});

/** The body of the first answer; fails with what the service printed. */
async function answer(url: string, output: () => string): Promise<unknown> {
    const end = Date.now() + 20_000;
    while (Date.now() < end) {
        try {
            return await (await fetch(url)).json();
        } catch {
            await new Promise((done) => setTimeout(done, 100));
        }
    }
    throw new Error(`No answer from ${url}. The service printed:\n${output()}`);
}

function freePort(): Promise<number> {
    return new Promise((done) => {
        const server = createServer().listen(0, () => {
            const { port } = server.address() as AddressInfo;
            server.close(() => done(port));
        });
    });
}
