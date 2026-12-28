import { spawnSync } from "../../../../scripts/test-support/child-process";
import { join } from "node:path";
import { failure } from "../failure";
import { watchBootstrap } from "./bootstrap";

/** What core's createApp() gives, as far as serve() reads it. */
class App {
  readonly singletons: Map<{ name: string }, { bootstrap?(): unknown }>;
  constructor(bootstrap: () => unknown) {
    class Settings {}
    class Db {
      bootstrap = bootstrap;
    }
    this.singletons = new Map<{ name: string }, { bootstrap?(): unknown }>([
      [Settings, new Settings()],
      [Db, new Db()],
    ]);
    Object.assign(this, {
      [Symbol.for("expressots.next.parts")]: () => ({ container: this }),
    });
  }
  async start(): Promise<void> {
    for (const [, one] of this.singletons) await one.bootstrap?.();
  }
}

/** The error of a start whose Db.bootstrap() throws this. */
async function failing(thrown: unknown): Promise<Error & Record<string, any>> {
  const app = new App(() => {
    throw thrown;
  });
  const watch = watchBootstrap(app, "development", () => false);
  try {
    await app.start();
  } catch (error) {
    return watch.explain(error) as Error;
  } finally {
    watch.end();
    expect(Object.getOwnPropertySymbols(app.singletons)).toEqual([]);
  }
  throw new Error("it started");
}

describe("a bootstrap() that fails", () => {
  it("is named, with its error as the cause", async () => {
    const thrown = Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:1"), {
      code: "ECONNREFUSED",
    });
    const error = await failing(thrown);
    expect(error.code).toBe("EXP4003");
    expect(error.message).toContain("Db.bootstrap() failed: connect ECONNREFUSED 127.0.0.1:1");
    expect(error.message).toContain("Start the service it connects to, or correct its address.");
    expect(error.cause).toBe(thrown);
  });

  it("gives the code of an error with no message, as for localhost with two addresses", async () => {
    const error = await failing(Object.assign(new Error(""), { code: "ECONNREFUSED" }));
    expect(error.message).toContain("Db.bootstrap() failed: ECONNREFUSED");
  });

  it("keeps the fix of an error of ExpressoTS", async () => {
    const error = await failing(
      failure("Mail", "has no host", "it is empty.", "Set MAIL_HOST.", "EXP4002"),
    );
    expect(error.message).toContain("Set MAIL_HOST.");
  });

  it.each([["no database"], [undefined], [null], [{ password: "secret" }]])(
    "takes what is no error: %p",
    async (thrown) => {
      const error = await failing(thrown);
      expect(error.message).toContain("Db.bootstrap() failed");
      expect(error.message).not.toContain("secret");
      expect(error.cause).toBe(thrown);
    },
  );

  it("passes on the error of an application that has no providers", () => {
    const thrown = new Error("mine");
    const watch = watchBootstrap({ start() {} }, undefined, () => false);
    expect(watch.explain(thrown)).toBe(thrown);
    watch.end();
  });
});

/** A process that serves an application whose Db.bootstrap() is this. */
function serving(bootstrap: string, env: NodeJS.ProcessEnv = {}, more = "") {
  const script = `
    const { serve } = require(${JSON.stringify(join(__dirname, "../../lib/cjs/node/index.js"))});
    class Db { bootstrap() { ${bootstrap} } }
    const singletons = new Map([[Db, new Db()]]);
    const app = {
      handler: () => new Response("ok"),
      [Symbol.for("expressots.next.parts")]: () => ({ container: { singletons } }),
      async start() { for (const [, one] of singletons) await one.bootstrap(); },
      async stop() {},
    };
    ${more}
    void serve(app, { port: 0, studio: false });`;
  const { status, stdout, stderr } = spawnSync(process.execPath, ["-e", script], {
    encoding: "utf8",
    env: { ...process.env, NODE_ENV: "development", EXPRESSOTS_CHECK: "", ...env },
  });
  return { status, stdout, stderr };
}

describe("a bootstrap() that never finishes", () => {
  it("is named, and the process ends with 1", () => {
    const { status, stderr } = serving("return new Promise(() => {});");
    expect(stderr).toContain("The server did not start");
    expect(stderr).toContain("Db.bootstrap() did not finish");
    expect(status).toBe(1);
  }, 130_000);

  it("is one line of JSON in production", () => {
    const { status, stderr } = serving("return new Promise(() => {});", {
      NODE_ENV: "production",
    });
    const lines = stderr.trim().split("\n");
    expect(lines).toHaveLength(1);
    expect(JSON.stringify(JSON.parse(lines[0]))).toContain("Db.bootstrap() did not finish");
    expect(status).toBe(1);
  }, 130_000);

  it("is no error while a timer can still finish it", () => {
    const { status, stderr } = serving(
      "return new Promise((done) => setTimeout(done, 50));",
      {},
      `setTimeout(() => process.exit(7), 1000);`,
    );
    expect({ status, stderr }).toEqual({ status: 7, stderr: "" });
  }, 130_000);

  it("is not reached in a check run", () => {
    const { status, stderr } = serving("return new Promise(() => {});", { EXPRESSOTS_CHECK: "1" });
    expect(stderr).not.toContain("did not finish");
    expect(status).toBe(0);
  }, 130_000);
});
