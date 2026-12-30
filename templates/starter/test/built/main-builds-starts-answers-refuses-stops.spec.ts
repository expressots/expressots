import { fork, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

// Change these when the demo goes: a public GET, and one that needs a caller.
// With public routes only, delete CLOSED and what uses it.
const OPEN = "/api/health";
const CLOSED = "/api/users";

// Builds into a folder of its own, beside dist/, and runs src/main.ts from it as
// production does: with the variables of jest.config.ts, without .env, and with
// all the application needs to start, such as its database.
const out = mkdtempSync("dist-test-");
afterAll(() => rmSync(out, { recursive: true, force: true }));

// Runs in the application: it ends with this test, however that ends, and
// takes its signal as a message on Windows, which has none.
const link = `data:text/javascript,
process.on("disconnect", () => process.kill(process.pid, "SIGKILL"));
process.on("message", (signal) => process.emit(signal, signal));
process.channel.unref();`;

// The message alone: a stack of this file would only hide it.
function fail(what: string, said: string): never {
    const error = new Error();
    error.stack = `${what}\n${said.replaceAll("\\n", "\n")}`;
    throw error;
}

async function freePort(): Promise<number> {
    const server = createServer().listen(0);
    await new Promise((done) => server.once("listening", done));
    const { port } = server.address() as AddressInfo;
    await new Promise((done) => server.close(done));
    return port;
}

it("builds, starts, answers, refuses a call without a token, and stops", async () => {
    const tsc = require.resolve("typescript/bin/tsc");
    const args = [tsc, "-p", "tsconfig.build.json", "--outDir", out];
    const build = spawnSync(process.execPath, args, { encoding: "utf8" });
    if (build.status !== 0) fail("The build fails:", build.stdout);

    const port = await freePort();
    const app = fork(resolve(join(out, "main.js")), {
        env: { ...process.env, NODE_ENV: "production", PORT: `${port}` },
        execArgv: ["--enable-source-maps", "--import", link],
        silent: true,
    });
    let said = "";
    app.stdout?.on("data", (text) => (said += text));
    app.stderr?.on("data", (text) => (said += text));
    let ended = false;
    const end = new Promise<number | null>((done) =>
        app.once("close", (code) => {
            ended = true;
            done(code);
        }),
    );

    try {
        const get = (path: string) =>
            fetch(`http://localhost:${port}${path}`, {
                signal: AbortSignal.timeout(10_000),
            });
        const late = Date.now() + 20_000;
        let open: Response | undefined;
        while (!(open = await get(OPEN).catch(() => undefined))) {
            if (ended) fail("src/main.ts does not start:", said);
            if (Date.now() > late)
                fail("src/main.ts does not listen on env.PORT:", said);
            await wait(25);
        }
        const closed = await get(CLOSED);
        if (!open.ok || closed.status !== 401)
            fail(
                `GET ${OPEN} answers ${open.status}, not 200, or GET ${CLOSED} without a token ${closed.status}, not 401. Name routes of yours at the top of ${__filename}`,
                said,
            );

        if (process.platform === "win32") app.send("SIGTERM");
        else app.kill("SIGTERM");
        const code = await Promise.race([
            end,
            wait(15_000, "nothing", { ref: false }),
        ]);
        if (code !== 0) fail(`SIGTERM ends it with ${code}, not 0:`, said);
    } finally {
        app.kill("SIGKILL");
    }
}, 90_000);
