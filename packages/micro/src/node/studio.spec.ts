import type { FetchHandler } from "../micro";
import { loadStudioAgent, startStudio } from "./studio";

/** A stand-in for @expressots/studio-agent's class, recording what it is given. */
function fakeAgent() {
  const made: Array<{ options: Record<string, unknown>; started: boolean; stopped: boolean }> = [];
  class StudioAgent {
    entry: (typeof made)[number];
    constructor(options: Record<string, unknown>) {
      this.entry = { options, started: false, stopped: false };
      made.push(this.entry);
    }
    async start(): Promise<void> {
      this.entry.started = true;
    }
    async stop(): Promise<void> {
      this.entry.stopped = true;
    }
    wrapFetch<TEnv>(handler: FetchHandler<TEnv>): FetchHandler<TEnv> {
      return handler;
    }
  }
  return { made, load: async () => StudioAgent };
}

describe("Studio for a micro application", () => {
  const environment = { ...process.env };
  let info: jest.SpyInstance;

  beforeEach(() => {
    info = jest.spyOn(console, "info").mockImplementation(() => undefined);
  });
  afterEach(() => {
    process.env = { ...environment };
    info.mockRestore();
  });

  it("starts in development, with the application's routes", async () => {
    process.env.NODE_ENV = "development";
    const agent = fakeAgent();
    const routes = () => [{ method: "GET", path: "/api/users" }];
    const session = await startStudio(routes, undefined, agent.load);
    expect(session).toBeDefined();
    expect(agent.made).toHaveLength(1);
    expect(agent.made[0].started).toBe(true);
    expect(agent.made[0].options).toMatchObject({
      port: 3334,
      enableRecording: true,
      appRoutes: routes,
    });
    await session?.stop();
    expect(agent.made[0].stopped).toBe(true);
  });

  it("gives the agent the application's description when it has one", async () => {
    process.env.NODE_ENV = "development";
    const agent = fakeAgent();
    const describe = () => ({ version: 1 });
    await startStudio(undefined, undefined, agent.load, describe);
    expect(agent.made[0].options).toMatchObject({ appDescription: describe });
  });

  it("starts where NODE_ENV is not set, as adapter-express does", async () => {
    delete process.env.NODE_ENV;
    const agent = fakeAgent();
    expect(await startStudio(undefined, undefined, agent.load)).toBeDefined();
  });

  it("stays off in another environment unless asked for", async () => {
    process.env.NODE_ENV = "production";
    const agent = fakeAgent();
    expect(await startStudio(undefined, undefined, agent.load)).toBeUndefined();
    expect(agent.made).toHaveLength(0);
    const asked = await startStudio(undefined, { port: 4555, serviceName: "orders" }, agent.load);
    expect(asked).toBeDefined();
    expect(agent.made[0].options).toMatchObject({ port: 4555, serviceName: "orders" });
  });

  it("stays off when turned off, by option or by EXPRESSOTS_STUDIO=false", async () => {
    process.env.NODE_ENV = "development";
    const agent = fakeAgent();
    expect(await startStudio(undefined, false, agent.load)).toBeUndefined();
    process.env.EXPRESSOTS_STUDIO = "false";
    expect(await startStudio(undefined, true, agent.load)).toBeUndefined();
    expect(agent.made).toHaveLength(0);
  });

  it.each<[string, string | undefined, Record<string, string>, boolean]>([
    ["production given", "production", {}, false],
    ["another one given", "staging", {}, false],
    ["production given, development in NODE_ENV", "production", { NODE_ENV: "development" }, false],
    [
      "a platform that is production by itself",
      undefined,
      { AWS_LAMBDA_FUNCTION_NAME: "f" },
      false,
    ],
    ["production in NODE_ENV", undefined, { NODE_ENV: "production" }, false],
    ["nothing said", undefined, {}, true],
    ["development given", "development", {}, true],
    ["development given, production in NODE_ENV", "development", { NODE_ENV: "production" }, true],
  ])("goes by the application's environment: %s", async (_, given, variables, starts) => {
    delete process.env.NODE_ENV;
    Object.assign(process.env, variables);
    const agent = fakeAgent();
    await startStudio(undefined, undefined, agent.load, undefined, given);
    expect(agent.made).toHaveLength(starts ? 1 : 0);
    // Who asks for Studio gets it in any of them.
    await startStudio(undefined, true, agent.load, undefined, given);
    expect(agent.made).toHaveLength(starts ? 2 : 1);
  });

  it("does nothing when the agent is not installed", async () => {
    process.env.NODE_ENV = "development";
    expect(await startStudio(undefined, undefined, async () => undefined)).toBeUndefined();
  });

  it("goes on without Studio when the agent fails to start", async () => {
    process.env.NODE_ENV = "development";
    const warn = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    class Failing {
      async start(): Promise<void> {
        throw new Error("port in use");
      }
      async stop(): Promise<void> {}
      wrapFetch<TEnv>(handler: FetchHandler<TEnv>): FetchHandler<TEnv> {
        return handler;
      }
    }
    expect(await startStudio(undefined, undefined, async () => Failing)).toBeUndefined();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("is quiet only when the agent itself is missing, not when something it needs is", async () => {
    const missing = (name: string) =>
      Object.assign(new Error(`Cannot find package '${name}' imported from /app/x.mjs`), {
        code: "ERR_MODULE_NOT_FOUND",
      });
    await expect(
      loadStudioAgent(async () => {
        throw missing("@expressots/studio-agent");
      }),
    ).resolves.toBeUndefined();
    await expect(
      loadStudioAgent(async () => {
        throw missing("@opentelemetry/instrumentation");
      }),
    ).rejects.toThrow("@opentelemetry/instrumentation");
    class StudioAgent {}
    await expect(loadStudioAgent(async () => ({ StudioAgent }))).resolves.toBe(StudioAgent);
  });
});
