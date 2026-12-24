// A schema of `query`, `params` or `headers` that fails, by an error and not
// by an issue, in a route that reads a body: the error is answered whatever
// becomes of the body, and so is the next request.

import { spawn, type ChildProcess } from "node:child_process";
import { connect } from "node:net";
import { join } from "node:path";
import { z } from "zod";
import { GET, POST, controller, createApp, createModule } from "./index";

/** The built package, which the server's process runs. */
const ROOT = join(__dirname, "../..");
const PARTS = ["query", "params", "headers"] as const;

/** `zod` gives a promise for what a transform throws; `later` rejects after 5 ms. */
const SCRIPT = `
  const { createApp, createModule, defineController } = require("./lib/cjs/next");
  const { serve } = require("@expressots/micro/node");
  const { z } = require("zod");
  const schemas = {
    zod: z.object({ to: z.string().transform((value) => new URL(value).href) }),
    later: { "~standard": { version: 1, vendor: "test", validate: () =>
      new Promise((_, reject) => setTimeout(reject, 5, new Error("the cause"))) } },
  };
  const Routes = defineController("/", { name: "Routes", routes: (route) => ({
    next: route.GET("/next", { public: true }, () => "next"),
    ...Object.fromEntries(Object.entries(schemas).flatMap(([kind, schema]) =>
      ${JSON.stringify(PARTS)}.map((part) => [kind + part, route.POST(
        "/" + kind + "/" + part + "/:to",
        { public: true, maxBodySize: 64, [part]: schema },
        () => "ran",
      )]))),
  }) });
  serve(createApp(createModule([Routes], { name: "Root" }), { environment: "production" }),
    { port: 0, hostname: "127.0.0.1", studio: false })
    .then((server) => process.send(server.address().port));`;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

jest.setTimeout(20_000);

describe("over serve(), in a process of its own", () => {
  let server: { child: ChildProcess; port: number } | undefined;

  /** One server for all the tests, started by the first. */
  const running = async () => {
    if (server && server.child.exitCode === null) return server;
    const child = spawn(process.execPath, ["-e", SCRIPT], {
      cwd: ROOT,
      stdio: ["ignore", "ignore", "inherit", "ipc"],
    });
    const port = await new Promise<number>((resolve, reject) => {
      child.once("message", (given) => resolve(given as number));
      child.once("exit", () => reject(new Error("The server did not start.")));
    });
    return (server = { child, port });
  };
  afterAll(() => server?.child.kill("SIGKILL"));

  /** Send pieces 20 ms apart, hang up after them if asked to, and give the answer. */
  const send = (port: number, pieces: Array<string>, hangUp = false) =>
    new Promise<string>((resolve) => {
      const socket = connect(port, "127.0.0.1");
      let answer = "";
      socket.setTimeout(2000, () => socket.destroy());
      socket.on("data", (chunk) => (answer += String(chunk)));
      // Its answer is what counts where the server closes before all is sent.
      socket.on("error", () => undefined);
      socket.on("close", () => resolve(answer));
      socket.on("connect", async () => {
        for (const [index, piece] of pieces.entries()) {
          if (index > 0) await wait(20);
          if (!socket.destroyed) socket.write(piece);
        }
        if (hangUp) setTimeout(() => socket.destroy(), 20);
      });
    });

  const head = (target: string, ...more: Array<string>) =>
    [
      `${target} HTTP/1.1`,
      "Host: a.test",
      "Connection: close",
      "Content-Type: application/json",
      "To: nowhere",
      ...more,
      "\r\n",
    ].join("\r\n");
  const long = JSON.stringify({ text: "x".repeat(100) });

  /** What is sent, as pieces, and the status it is answered with. */
  const bodies: Record<
    string,
    { send(target: string): Array<string>; status?: number }
  > = {
    "in one piece": {
      send: (target) => [head(target, "Content-Length: 7") + '{"a":1}'],
      status: 500,
    },
    "in two pieces": {
      send: (target) => [head(target, "Content-Length: 7") + '{"a"', ":1}"],
      status: 500,
    },
    "that says it is too large": {
      send: (target) => [head(target, `Content-Length: ${long.length}`) + long],
      status: 413,
    },
    "that grows too large": {
      send: (target) => [
        head(target, "Transfer-Encoding: chunked"),
        `${long.length.toString(16)}\r\n${long}\r\n0\r\n\r\n`,
      ],
      status: 413,
    },
    "that is malformed": {
      send: (target) => [head(target, "Content-Length: 7") + '{"a":1,'],
      status: 400,
    },
    "of a client that hangs up": {
      send: (target) => [head(target, "Content-Length: 7") + '{"a"'],
    },
  };

  describe.each(["zod", "later"])("a schema that fails (%s)", (kind) => {
    describe.each(PARTS)("of %s", (part) => {
      it.each(Object.keys(bodies))("with a body %s", async (name) => {
        const { child, port } = await running();
        const { status } = bodies[name];
        const pieces = bodies[name].send(
          `POST /${kind}/${part}/nowhere?to=nowhere`,
        );
        const answer = await send(port, pieces, status === undefined);
        if (status !== undefined) {
          expect(answer).toMatch(new RegExp(`^HTTP/1.1 ${status} `));
          expect(answer).toContain("application/problem+json");
          expect(answer).not.toMatch(/Invalid URL|the cause/);
        }
        await wait(20);
        expect(await send(port, [head("GET /next")])).toMatch(
          /^HTTP\/1.1 200 [^]*next$/,
        );
        expect(child.exitCode).toBeNull();
      });
    });
  });
});

describe("over app.handler", () => {
  const link = z.object({
    to: z.string().transform((value) => new URL(value).href),
  });

  @controller("/")
  class Routes {
    @GET("/query/:to", { public: true, query: link })
    readQuery() {
      return "ran";
    }
    @GET("/params/:to", { public: true, params: link })
    readParams() {
      return "ran";
    }
    @GET("/headers/:to", { public: true, headers: link })
    readHeaders() {
      return "ran";
    }
    @POST("/query/:to", { public: true, query: link, maxBodySize: 64 })
    query() {
      return "ran";
    }
    @POST("/params/:to", { public: true, params: link, maxBodySize: 64 })
    params() {
      return "ran";
    }
    @POST("/headers/:to", { public: true, headers: link, maxBodySize: 64 })
    headers() {
      return "ran";
    }
  }
  const app = createApp([createModule([Routes])], {
    environment: "production",
  });

  const ask = async (part: string, body?: string) => {
    const response = await app.handler(
      new Request(`http://a.test/${part}/nowhere?to=nowhere`, {
        method: body === undefined ? "GET" : "POST",
        headers: { to: "nowhere", "content-type": "application/json" },
        body,
      }),
    );
    return { status: response.status, body: await response.json() };
  };

  let unhandled: jest.Mock;
  let logged: jest.SpyInstance;
  beforeEach(() => {
    unhandled = jest.fn();
    process.on("unhandledRejection", unhandled);
    logged = jest.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterEach(() => {
    process.off("unhandledRejection", unhandled);
    logged.mockRestore();
  });

  it.each(PARTS)(
    "a failure of %s is answered as without a body",
    async (part) => {
      const answer = await ask(part, '{"a":1}');
      expect(answer).toEqual(await ask(part));
      expect(answer.status).toBe(500);
      expect(answer.body).toMatchObject({
        title: "Internal Server Error",
        detail: "An unexpected error occurred.",
        errorCode: "EXP2002",
      });
      expect(JSON.stringify(answer.body)).not.toContain("Invalid URL");
      await wait(5);
      expect(unhandled).not.toHaveBeenCalled();
    },
  );

  it.each(PARTS)(
    "a body refused first is what is answered (%s)",
    async (part) => {
      expect((await ask(part, "{")).status).toBe(400);
      expect((await ask(part, `"${"x".repeat(100)}"`)).status).toBe(413);
      await wait(5);
      expect(unhandled).not.toHaveBeenCalled();
    },
  );
});
