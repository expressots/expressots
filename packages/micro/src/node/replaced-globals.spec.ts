/**
 * Libraries replace `globalThis.Response` and `globalThis.Promise`, some after
 * this package was loaded: light Node servers, test tools, tracers. What the
 * runtime makes itself, such as an async function's promise, is then no
 * instance of the global class, and has to be answered all the same.
 */

import { createServer, get, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { HttpError } from "../problem";
import { micro, type FetchHandler, type MicroApp } from "../micro";
import { toNodeHandler, type NodeHandlerOptions } from "./index";

const NativeResponse = globalThis.Response;
const NativePromise = globalThis.Promise;
const native = (): Response =>
  new NativeResponse("native", { status: 201, headers: { "x-a": "1" } });

const application = (): MicroApp =>
  micro({ environment: "production" })
    .get("/value", () => ({ plain: true }))
    .get("/later", async () => ({ later: true }))
    .get("/own", () => new Response("own", { status: 202 }))
    .get("/native", native)
    .get("/throws", () => {
      throw new HttpError(409, "taken");
    })
    .get("/rejects", async () => {
      throw new HttpError(409, "taken");
    });

describe("with a global class replaced after the import", () => {
  let servers: Array<Server> = [];
  let logged: jest.SpyInstance;

  beforeEach(() => {
    logged = jest.spyOn(console, "error").mockImplementation(() => undefined);
  });
  afterEach(async () => {
    globalThis.Response = NativeResponse;
    globalThis.Promise = NativePromise;
    logged.mockRestore();
    await Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))));
    servers = [];
  });

  /** Ask a server for each path in turn: one that ends its process answers none after it. */
  async function ask(
    app: MicroApp | FetchHandler,
    paths: Array<string>,
    options?: NodeHandlerOptions,
  ): Promise<Array<string>> {
    const server = createServer(toNodeHandler(app, options));
    servers.push(server);
    await new NativePromise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    const answers: Array<string> = [];
    for (const path of paths) {
      answers.push(
        await new NativePromise<string>((resolve) => {
          const request = get({ host: "127.0.0.1", port, path, agent: false }, (response) => {
            let body = "";
            response.setEncoding("utf8");
            response.on("data", (chunk: string) => (body += chunk));
            response.on("end", () => resolve(`${response.statusCode} ${body}`));
          });
          request.setTimeout(1000, () => request.destroy(new Error("no answer")));
          request.on("error", (error) => resolve(error.message));
        }),
      );
    }
    return answers;
  }

  const replaceResponse = (): void => {
    globalThis.Response = class Response extends NativeResponse {};
  };
  const replacePromise = (): void => {
    globalThis.Promise = class Promise<T> extends NativePromise<T> {} as PromiseConstructor;
  };

  it("answers values, responses and errors with another Response", async () => {
    replaceResponse();
    const app = application();
    const answers = await ask(app, ["/value", "/later", "/own", "/throws", "/rejects", "/value"]);
    expect(answers.slice(0, 3)).toEqual(['200 {"plain":true}', '200 {"later":true}', "202 own"]);
    expect(answers[3]).toMatch(/^409 .*taken/);
    expect(answers[4]).toMatch(/^409 .*taken/);
    expect(answers[5]).toBe(answers[0]);
    // Over the adapter's own path, and as the handler's promise has it.
    for (const served of [app, ((...args) => app.handler(...args)) as FetchHandler]) {
      expect(await ask(served, ["/native", "/value"])).toEqual([
        "201 native",
        '200 {"plain":true}',
      ]);
    }
    const response = await app.handler(new Request("http://a.test/native"));
    expect([response.status, response.headers.get("x-a")]).toEqual([201, "1"]);
  });

  it("answers what middleware passes on with another Response", async () => {
    replaceResponse();
    const app = micro({ environment: "production" })
      .use((_request, _ctx, next) => next())
      .get("/value", () => ({ plain: true }))
      .get("/native", native)
      .get("/own", () => new Response("own", { status: 202 }));
    expect(await ask(app, ["/value", "/native", "/own"])).toEqual([
      '200 {"plain":true}',
      "201 native",
      "202 own",
    ]);
  });

  it("answers a native Response from a fetch function with another Response", async () => {
    replaceResponse();
    expect(await ask(async () => native(), ["/", "/"])).toEqual(["201 native", "201 native"]);
  });

  it("keeps an error's status with another Promise", async () => {
    replacePromise();
    const answers = await ask(application(), ["/rejects", "/throws", "/later", "/value"]);
    expect(answers[0]).toMatch(/^409 .*taken/);
    expect(answers[1]).toMatch(/^409 .*taken/);
    expect(answers.slice(2)).toEqual(['200 {"later":true}', '200 {"plain":true}']);
  });

  it.each([true, false])(
    "answers a fetch function that gives no promise, or nothing (lightweight: %s)",
    async (lightweight) => {
      const given: Record<string, () => unknown> = {
        "/undefined": () => undefined,
        "/null": () => null,
        "/number": () => 5,
        "/then": () => ({ then: 1 }),
        "/later": async () => undefined,
        "/throws": () => {
          throw new Error("no");
        },
        "/then-throws": () => ({
          then: () => {
            throw new Error("no");
          },
        }),
        "/native": native,
      };
      const app = ((request: Request) =>
        given[new URL(request.url).pathname]()) as unknown as FetchHandler;
      const answers = await ask(app, Object.keys(given), { lightweight });
      expect(answers).toEqual([...Array<string>(7).fill("500 "), "201 native"]);
      expect(logged).toHaveBeenCalledTimes(7);
    },
  );
});
