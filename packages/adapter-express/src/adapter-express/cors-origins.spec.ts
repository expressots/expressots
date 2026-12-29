// Which other websites a v4 application answers, over HTTP and with the real
// `cors` package: none until the application names one. What it writes itself
// keeps its meaning.
//
// The applications run in their own process, through bootstrap().

import * as ts from "typescript";
import {
  compileApplication,
  defaultInstalled,
  runApplication,
  type ApplicationResult,
} from "../../test/support/run-application";

// Above the 60 s that runApplication() gives a process.
jest.setTimeout(90_000);

const NAMED = "https://app.example.com";
const OTHER = "https://other.example.net";

/** Each case is the code of configureServices(). */
const cases = {
  "security()": `m.security()`,
  "security() without cors": `m.security({ headers: false })`,
  "security: cors undefined": `m.security({ cors: undefined })`,
  "security: cors {}": `m.security({ cors: {} })`,
  "security: cors without origin": `m.security({ cors: { methods: ["GET"], maxAge: 60 } })`,
  "security: credentials without origin": `m.security({ cors: { credentials: true } })`,
  "security: standard": `m.security("standard")`,
  "security: api": `m.security("api")`,
  "security: minimal": `m.security("minimal")`,
  "security: strict": `m.security("strict")`,
  "security: relaxed": `m.security("relaxed")`,
  "preset api": `m.applyPreset("api")`,
  "preset web": `m.applyPreset("web")`,
  "preset spa": `m.applyPreset("spa")`,
  "preset graphql": `m.applyPreset("graphql")`,
  "preset production": `m.applyPreset("production")`,
  "preset microservice": `m.applyPreset("microservice")`,
  "preset minimal": `m.applyPreset("minimal")`,
  "preset development": `m.applyPreset("development")`,
  "api, override without cors": `m.applyPreset("api", { security: { rateLimit: false } })`,
  "api, override without origin": `m.applyPreset("api", { security: { cors: { methods: ["GET"] } } })`,
  "api, security: true": `m.applyPreset("api", { security: true })`,
  "development, override without cors": `m.applyPreset("development", { security: { headers: "helmet" } })`,
  "own preset without cors": `m.definePreset("own", { security: { headers: false } }); m.applyPreset("own")`,
  "api, override with origin": `m.applyPreset("api", { security: { cors: { origin: [NAMED] } } })`,
  "cors: true": `m.security({ cors: true })`,
  "cors: false": `m.security({ cors: false })`,
  'origin "*"': `m.security({ cors: { origin: "*" } })`,
  "origin true": `m.security({ cors: { origin: true } })`,
  "origin false": `m.security({ cors: { origin: false } })`,
  "origin undefined": `m.security({ cors: { origin: undefined } })`,
  "origin null": `m.security({ cors: { origin: null } })`,
  "origin empty": `m.security({ cors: { origin: "" } })`,
  "origin empty list": `m.security({ cors: { origin: [] } })`,
  "origin of a variable": `m.security({ cors: { origin: process.env.ALLOWED_ORIGIN } })`,
  "api, origin of a variable": `m.applyPreset("api", { security: { cors: { origin: process.env.ALLOWED_ORIGIN } } })`,
  "origin list": `m.security({ cors: { origin: [NAMED] } })`,
  "origin pattern": `m.security({ cors: { origin: /^https:\\/\\/app\\.example\\.com$/ } })`,
  "origin function": `m.security({ cors: { origin: (origin, done) => done(null, origin === NAMED) } })`,
  "origin list, credentials": `m.security({ cors: { origin: [NAMED], credentials: true } })`,
  "cors package of its own": `m.add(require("cors")())`,
};
type Case = keyof typeof cases;

const application = `
import { AppExpress, controller, Get, Post } from "@expressots/adapter-express";
import { bootstrap, CreateModule } from "@expressots/core";

const NAMED = "${NAMED}";
const OTHER = "${OTHER}";

@controller("/")
class HomeController {
  @Get("/") home() { return { ok: true }; }
  @Post("/") save() { return { saved: true }; }
}

const cases: Record<string, (m: any) => void> = {
${Object.entries(cases)
  .map(([name, code]) => `  ${JSON.stringify(name)}: (m) => { ${code}; },`)
  .join("\n")}
};

async function ask(port: number, method: string, headers: Record<string, string>) {
  const response = await fetch("http://127.0.0.1:" + port + "/", { method, headers });
  const body = await response.text();
  const get = (name: string) => response.headers.get("access-control-allow-" + name);
  return { status: response.status, body, origin: get("origin"), credentials: get("credentials"), methods: get("methods") };
}

async function run() {
  const results: Record<string, unknown> = {};
  const wanted = process.env.APP_CASE;
  for (const name of wanted ? [wanted] : Object.keys(cases)) {
    class App extends AppExpress {
      private readonly container = this.configContainer([CreateModule([HomeController])]);
      globalConfiguration() {}
      async configureServices() { cases[name](this.Middleware); }
      async postServerInitialization() {}
      async serverShutdown() {}
    }
    const server = await bootstrap(App);
    const { port } = (await server.getHttpServer()).address() as { port: number };
    const preflight = { "access-control-request-method": "POST" };
    results[name] = {
      other: await ask(port, "GET", { origin: OTHER }),
      otherPreflight: await ask(port, "OPTIONS", { origin: OTHER, ...preflight }),
      named: await ask(port, "GET", { origin: NAMED }),
      namedPreflight: await ask(port, "OPTIONS", { origin: NAMED, ...preflight }),
      post: await ask(port, "POST", { origin: OTHER }),
      none: await ask(port, "GET", {}),
      nonePreflight: await ask(port, "OPTIONS", preflight),
    };
  }
  require("node:fs").writeFileSync("results.json", JSON.stringify(results));
  process.exit(0);
}
run().catch((error) => { console.error(error); process.exit(1); });
`;

const files = { "main.cjs": compileApplication(application, ts.ModuleKind.CommonJS) };

function start(env: Record<string, string>, installed = ["cors"]): ApplicationResult {
  return runApplication({
    files,
    command: ["main.cjs"],
    installed: [...defaultInstalled, ...installed],
    collect: ["check.json"],
    env: {
      PORT: "0",
      NO_COLOR: "1",
      // pnpm points this at every package in the repository.
      NODE_PATH: "",
      NODE_ENV: "production",
      ...env,
    },
  });
}

interface Answer {
  status: number;
  body: string;
  origin: string | null;
  credentials: string | null;
  methods: string | null;
}
type Answers = Record<
  "other" | "otherPreflight" | "named" | "namedPreflight" | "post" | "none" | "nonePreflight",
  Answer
>;

const output = (run: ApplicationResult): string => run.stdout + run.stderr;
const lines = (run: ApplicationResult): number => output(run).split("Code: EXP4021").length - 1;

describe("other websites", () => {
  let all: Record<Case, Answers>;
  let log: string;

  beforeAll(() => {
    const run = start({});
    if (run.status !== 0) throw new Error(output(run));
    all = run.results as Record<Case, Answers>;
    log = output(run);
  });

  const origins = (name: Case): Array<string | null> => {
    const { other, otherPreflight, named, namedPreflight } = all[name];
    return [other, otherPreflight, named, namedPreflight].map(({ origin }) => origin);
  };

  const unnamed: Array<[Case, number]> = [
    ["security()", 6],
    ["security() without cors", 6],
    ["security: cors undefined", 6],
    ["security: cors {}", 6],
    ["security: cors without origin", 1],
    ["security: credentials without origin", 6],
    ["security: standard", 6],
    ["security: api", 6],
    ["security: minimal", 6],
    ["preset api", 6],
    ["preset web", 6],
    ["preset spa", 6],
    ["preset graphql", 3],
    ["api, override without cors", 6],
    ["api, override without origin", 1],
    ["api, security: true", 6],
    ["own preset without cors", 6],
  ];

  it.each(unnamed)("are refused by %s, which still answers preflights", (name, methods) => {
    expect(origins(name)).toEqual([null, null, null, null]);
    const { otherPreflight, nonePreflight } = all[name];
    for (const preflight of [otherPreflight, nonePreflight]) {
      expect(preflight.status).toBe(204);
      expect(preflight.credentials).toBeNull();
      expect(preflight.methods?.split(",")).toHaveLength(methods);
    }
  });

  it.each<[Case, Array<string | null>]>([
    ["security: relaxed", [OTHER, OTHER, NAMED, NAMED]],
    ["preset development", [OTHER, OTHER, NAMED, NAMED]],
    ["development, override without cors", [OTHER, OTHER, NAMED, NAMED]],
    ["cors: true", [OTHER, OTHER, NAMED, NAMED]],
    ["origin true", [OTHER, OTHER, NAMED, NAMED]],
    ['origin "*"', ["*", "*", "*", "*"]],
    ["cors package of its own", ["*", "*", "*", "*"]],
    ["api, override with origin", [null, null, NAMED, NAMED]],
    ["origin list", [null, null, NAMED, NAMED]],
    ["origin pattern", [null, null, NAMED, NAMED]],
    ["origin function", [null, null, NAMED, NAMED]],
    ["origin list, credentials", [null, null, NAMED, NAMED]],
    ["security: strict", [null, null, null, null]],
    ["preset production", [null, null, null, null]],
    ["preset microservice", [null, null, null, null]],
    ["preset minimal", [null, null, null, null]],
    ["cors: false", [null, null, null, null]],
    ["origin false", [null, null, null, null]],
    ["origin undefined", [null, null, null, null]],
    ["origin null", [null, null, null, null]],
    ["origin empty", [null, null, null, null]],
    ["origin empty list", [null, null, null, null]],
    ["origin of a variable", [null, null, null, null]],
    ["api, origin of a variable", [null, null, null, null]],
  ])("get from %s what the application asks for", (name, expected) => {
    expect(origins(name)).toEqual(expected);
  });

  it("get credentials only with a list that names them", () => {
    expect(all["origin list, credentials"].named.credentials).toBe("true");
    for (const [name] of unnamed) expect(all[name].named.credentials).toBeNull();
  });

  it("are the only ones refused: every request is still answered", () => {
    for (const { other, named, none, post } of Object.values(all)) {
      for (const answer of [other, named, none]) {
        expect(answer).toMatchObject({ status: 200, body: '{"ok":true}' });
      }
      expect(post).toMatchObject({ status: 201, body: '{"saved":true}' });
    }
  });

  it("are named in one line for the whole process", () => {
    expect(log.split("Code: EXP4021")).toHaveLength(2);
  });
});

describe("the line at the start", () => {
  it.each<Record<string, string>>([
    { NODE_ENV: "production" },
    { NODE_ENV: "development", EXPRESSOTS_DEV_WARNINGS: "off" },
    { NODE_ENV: "test" },
  ])("is there with %j, with the settings to write", (env) => {
    const run = start({ ...env, APP_CASE: "preset api" });

    expect(lines(run)).toBe(1);
    const text = output(run).replace(/\\"/g, '"');
    expect(text).toContain(`this.Middleware.security({ cors: { origin: ["${NAMED}"] } })`);
    expect(text).toContain(
      `this.Middleware.applyPreset("api", { security: { cors: { origin: ["${NAMED}"] } } })`,
    );
  });

  const UNSET =
    "cors.origin that is undefined, for example because an environment variable is not set";

  it.each<[Case, Record<string, string>, string]>([
    ["origin of a variable", {}, UNSET],
    ["api, origin of a variable", {}, UNSET],
    ["origin of a variable", { ALLOWED_ORIGIN: "" }, "cors.origin that is an empty string"],
    ["origin null", {}, "cors.origin that is null"],
  ])("says why with %s and %j", (name, env, why) => {
    const run = start({ ...env, APP_CASE: name });

    expect(lines(run)).toBe(1);
    expect(output(run)).toContain(why);
  });

  it.each<[Case, Record<string, string>]>([
    ["origin of a variable", { ALLOWED_ORIGIN: NAMED }],
    ["origin false", {}],
    ["origin empty list", {}],
  ])("is not there with %s and %j", (name, env) => {
    expect(lines(start({ ...env, APP_CASE: name }))).toBe(0);
  });

  it("is not there when the cors package is missing: EXP4011 says that", () => {
    const run = start({ APP_CASE: "preset api" }, []);

    expect(lines(run)).toBe(0);
    expect(output(run)).toContain("Code: EXP4011");
  });
});
