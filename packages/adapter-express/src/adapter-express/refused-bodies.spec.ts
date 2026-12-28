// What a client gets for a body that the body parser refuses, with
// setErrorHandler(), with problemJson, with exception filters and without an
// error handler: a fixed text. The error itself is in the log.

import * as ts from "typescript";
import {
  compileApplication,
  runApplication,
  type ApplicationResult,
} from "../../test/support/run-application";

const application = `
import { writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { createRequire } from "node:module";
import { AppExpress, body, controller, Post } from "@expressots/adapter-express";
import { AppError, bootstrap, CreateModule } from "@expressots/core";

@controller("/orders")
class OrdersController {
  @Post("/") add(@body() sent: unknown) { return { sent }; }
  @Post("/upstream") upstream() {
    throw Object.assign(new Error("s3cret"), { status: 404 });
  }
  @Post("/of/:id") of() { return {}; }
  @Post("/known") known() { throw new AppError("Closed", 409); }
  @Post("/made") made() { throw createError(409, "Made for the client"); }
}
// Express's own copy of http-errors, the one the body parser uses.
const adapter = createRequire(require.resolve("@expressots/adapter-express"));
const createError = createRequire(adapter.resolve("express"))("http-errors");
class HttpError extends Error { status = 401; expose = true; }
const thrown: Record<string, () => unknown> = {
  plain: () => new Error("key whsec_s3cret"),
  "own type": () => Object.assign(new Error("key whsec_s3cret"), { type: "SignatureError" }),
  "own status": () => Object.assign(new Error("key whsec_s3cret"), { status: 401 }),
  members: () => Object.assign(new Error("key whsec_s3cret"), {
    details: { key: "s3cret" }, errorCode: "S3CRET", validationErrors: [{ property: "s3cret" }],
  }),
  text: () => "key whsec_s3cret",
  "http-errors": () => createError(401, "key whsec_s3cret"),
  "own HttpError": () => new HttpError("key whsec_s3cret\\nsecond line"),
  "AppError": () => new AppError("Sign the body", 401, "webhooks", { errorCode: "UNSIGNED", details: { header: "x-signature" } }),
};
const verify = (req: { headers: Record<string, unknown> }) => {
  const make = thrown[req.headers["x-verify"] as string];
  if (make) throw make();
};
class App extends AppExpress {
  private readonly modules = this.configContainer([CreateModule([OrdersController])]);
  globalConfiguration() {}
  async configureServices() {
    this.Middleware.parse({
      json: { limit: "100b", verify },
      urlencoded: { extended: true, parameterLimit: 2, depth: 1 },
    } as never);
    const handler = {
      plain: {},
      problemJson: { problemJson: true },
      filters: { enableExceptionFilters: true },
      both: { enableExceptionFilters: true, problemJson: true },
    }[process.env.APP_ERRORS!];
    if (handler) this.Middleware.setErrorHandler(handler);
  }
}
bootstrap(App).then(async (server) => {
  const { port } = (await server.getHttpServer()).address() as { port: number };
  const answers: Record<string, unknown> = {};
  const zipped = gzipSync('{"a":1}');
  const form = "application/x-www-form-urlencoded";
  const gzip = { "content-encoding": "gzip" };
  const sent: Array<[string, string, string | Uint8Array, string?, Record<string, string>?]> = [
    ["valid", "", '{"a":1}'],
    ["broken", "", '{"card": c4rdno oops'],
    ["too large", "", JSON.stringify("x".repeat(200))],
    ["charset", "", "{}", "application/json; charset=x-none"],
    ["path", "/of/%zz", "{}"],
    ["upstream", "/upstream", "{}"],
    ["known", "/known", "{}"],
    ["made", "/made", "{}"],
    ["gzip", "", zipped, undefined, gzip],
    ["not gzip", "", '{"a":1}', undefined, gzip],
    ["cut gzip", "", zipped.subarray(0, 15), undefined, gzip],
    ["not deflate", "", '{"a":1}', undefined, { "content-encoding": "deflate" }],
    ["not br", "", "plain text", undefined, { "content-encoding": "br" }],
    ["unknown encoding", "", "{}", undefined, { "content-encoding": "lzw" }],
    ["many parameters", "", "a=1&b=2&c=3", form],
    ["deep parameters", "", "a[b][c][d]=1", form],
    ...Object.keys(thrown).map((name): [string, string, string, undefined, Record<string, string>] => [
      "verify: " + name, "", "{}", undefined, { "x-verify": name },
    ]),
  ];
  for (const [name, path, body, type, headers] of sent) {
    const response = await fetch("http://127.0.0.1:" + port + "/orders" + path, {
      method: "POST",
      headers: { "content-type": type ?? "application/json", ...headers },
      body,
    });
    answers[name] = { status: response.status, body: await response.json() };
  }
  writeFileSync("results.json", JSON.stringify(answers));
  process.exit(0);
});
`;

const files = { "main.cjs": compileApplication(application, ts.ModuleKind.CommonJS) };

const start = (environment: string | undefined, errors: string): ApplicationResult =>
  runApplication({
    files,
    command: ["main.cjs"],
    // A variable without a value is left out of the process's environment.
    env: { PORT: "0", NODE_ENV: environment as string, APP_ERRORS: errors },
  });

const BROKEN =
  "The request body could not be parsed. Send a body that is valid for its Content-Type, such as a JSON object or array for application/json.";
const BROKEN_COMPRESSION =
  "The request body could not be decompressed. Send a complete body that is compressed as its Content-Encoding says, or send it without compression.";
const REFUSED =
  "The request body did not pass the application's check. If it is signed, send exactly the bytes that were signed, with their signature.";

/** Each refused request, with its status and the text of its answer. */
const refused: Record<string, [number, string]> = {
  broken: [400, BROKEN],
  "too large": [
    413,
    "The request body is too large. Send a smaller body, or split it over several requests.",
  ],
  charset: [415, "The charset in the Content-Type is not supported. Send the body in UTF-8."],
  "unknown encoding": [
    415,
    "The Content-Encoding is not supported. Send the body without compression.",
  ],
  path: [400, "The path could not be decoded. Percent-encode its parameters as UTF-8, a % as %25."],
  "not gzip": [400, BROKEN_COMPRESSION],
  "cut gzip": [400, BROKEN_COMPRESSION],
  "not deflate": [400, BROKEN_COMPRESSION],
  "not br": [400, BROKEN_COMPRESSION],
  "many parameters": [
    413,
    "The request body has too many parameters. Send fewer of them, or split them over several requests.",
  ],
  "deep parameters": [
    400,
    "The parameters of the request body are nested too deeply. Send them with fewer levels, or send the body as JSON.",
  ],
  "verify: plain": [403, REFUSED],
  "verify: own type": [403, REFUSED],
  "verify: own status": [401, REFUSED],
  "verify: members": [403, REFUSED],
  "verify: text": [403, REFUSED],
  "verify: http-errors": [401, REFUSED],
  "verify: own HttpError": [401, REFUSED],
};
/** What the application wrote for the client itself. */
const own: Record<string, [number, string]> = {
  known: [409, "Closed"],
  made: [409, "Made for the client"],
  "verify: AppError": [401, "Sign the body"],
};

type Answers = Record<string, { status: number; body: Record<string, unknown> }>;
const saidBy = (answers: Answers, names: object) =>
  Object.fromEntries(
    Object.keys(names).map((name) => {
      const { status, body } = answers[name];
      // The exception filter puts the `details` of an AppError in `detail`.
      const texts = [body.detail, body.error, body.title];
      return [name, [status, texts.find((text) => typeof text === "string")]];
    }),
  );

describe.each([undefined, "development", "production"])("with NODE_ENV %s", (environment) => {
  it.each(["plain", "problemJson", "filters", "both", "none"])(
    "a refused body gets a fixed text and the log has the error (errors: %s)",
    (errors) => {
      const run = start(environment, errors);
      const answers = run.results as Answers;
      const log = run.stdout + run.stderr;

      expect(answers.valid).toEqual({ status: 201, body: { sent: { a: 1 } } });
      expect(answers.gzip).toEqual(answers.valid);
      expect(saidBy(answers, refused)).toEqual(refused);
      expect(saidBy(answers, own)).toEqual(own);
      for (const name of Object.keys(refused)) {
        expect(JSON.stringify(answers[name])).not.toMatch(/c4rdno|s3cret|incorrect header/i);
        for (const member of ["details", "errorCode", "validationErrors", "stack"]) {
          expect(answers[name].body).not.toHaveProperty(member);
        }
      }
      if (errors !== "plain") {
        const { body } = answers["verify: AppError"];
        expect(body.errorCode).toBe("UNSIGNED");
        expect([body.details, body.detail]).toContainEqual({ header: "x-signature" });
      }
      // One line for each, without a stack. The parser's message quotes the
      // body, and stays out in production.
      const lines = log.split("\n").filter((line) => /Refused POST/.test(line));
      expect(lines).toHaveLength(Object.keys(refused).length);
      const reasons = lines.map((line) => {
        const text = line.startsWith("{") ? JSON.parse(line).message : line;
        return text.replace(/^.*Refused POST /, "");
      });
      expect(reasons).toEqual(
        expect.arrayContaining([
          expect.stringMatching(
            environment === "production"
              ? /^\/orders with 400: entity\.parse\.failed$/
              : /^\/orders with 400: entity\.parse\.failed: .*JSON/,
          ),
          "/orders with 413: entity.too.large: request entity too large",
          "/orders with 400: Z_DATA_ERROR: incorrect header check",
          "/orders with 403: entity.verify.failed: key whsec_s3cret",
          "/orders with 403: SignatureError: key whsec_s3cret",
          "/orders with 401: entity.verify.failed: key whsec_s3cret second line",
        ]),
      );
      // Letters, not digits alone: a port, a process id or a time may have those.
      if (environment === "production") expect(log).not.toContain("c4rdno");
      else expect(log).toContain("c4rdno");
      expect(log).not.toMatch(/at (verify|JSON\.parse|createStrictSyntaxError)/);
    },
    90_000,
  );

  it("setErrorHandler() answers with code and error, and names what it refused in the log", () => {
    const run = start(environment, "plain");
    const answers = run.results as Answers;
    expect(answers.broken.body).toEqual({ code: 400, error: BROKEN });
    expect(answers.upstream).toEqual({
      status: 500,
      body: { code: 500, error: "An unexpected error occurred." },
    });
    // Only what is answered with a 5xx is logged as unhandled.
    const log = run.stdout + run.stderr;
    expect(log.match(/Unhandled error in \w+ [\w/]+/g)).toEqual([
      "Unhandled error in POST /orders/upstream",
    ]);
    expect(log.match(/Refused POST \/orders with \d+/g)).toHaveLength(
      Object.keys(refused).length - 1, // the path that cannot be decoded
    );
  }, 90_000);
});
