import fs from "fs";
import os from "os";
import path from "path";
import { IWebServer } from "@expressots/shared";
import { FrameworkError } from "@expressots/core-v5/diagnostics";
import { Logger } from "../../provider/logger/logger.provider";
import {
  bootstrap,
  BootstrapConfig,
  BootstrapOptions,
  EnvironmentFileConfig,
} from "../bootstrap";
import { resetCheckReport } from "../check-run";

/** A start that the environment stops: EXP4008, in a check run and without. */
describe("an environment that is not valid (EXP4008)", () => {
  const savedEnv = { ...process.env };
  const savedCwd = process.cwd();
  const listen = jest.fn().mockResolvedValue({});
  const SECRET = "s3cret-value";
  let dir: string;
  let logged: jest.SpyInstance;

  class App {
    listen = listen;
  }

  const start = (
    options: BootstrapOptions | BootstrapConfig,
  ): Promise<unknown> =>
    bootstrap(
      App as unknown as new () => IWebServer,
      options as BootstrapOptions,
    );

  const refused = (promise: Promise<unknown>): Promise<FrameworkError> =>
    promise.then(
      () => {
        throw new Error("it started");
      },
      (error) => error,
    );

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-env-code-"));
    process.chdir(dir);
    for (const name of [
      "CI",
      "GITHUB_ACTIONS",
      "GITLAB_CI",
      "JENKINS_URL",
      "CIRCLECI",
      "TRAVIS",
      "BUILDKITE",
      "DOTENV_KEY",
      "EXPRESSOTS_CHECK",
      "EXPRESSOTS_CHECK_RESULT",
      "FIRST",
      "SECOND",
    ])
      delete process.env[name];
    process.env.NODE_ENV = "production";
    process.env.SET = SECRET;
    listen.mockClear();
    resetCheckReport();
    logged = jest.spyOn(Logger.prototype, "error").mockImplementation();
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    process.chdir(savedCwd);
    process.env = { ...savedEnv };
    fs.rmSync(dir, { recursive: true, force: true });
    jest.restoreAllMocks();
    resetCheckReport();
  });

  const required = ["FIRST", "SET", "SECOND"];
  interface Case {
    name: string;
    config: EnvironmentFileConfig;
    env?: Record<string, string>;
    file?: string;
    summary: string;
    requestedBy: string;
    why: string;
    fix: string;
  }
  const NO_FILE =
    "No file on purpose (container, platform variables)? Set validateFile: false in envFileConfig: `required` is then checked in process.env.";
  const CI_WHY =
    "No .env.{environment} file is read in CI, or with ciMode or skipFileLoading. An empty value counts as missing, and names are case-sensitive.";
  const CI_SUMMARY =
    "CI/CD Environment Validation Failed. Missing values in process.env: FIRST, SECOND";
  const CI_ASKED =
    'bootstrap() (envFileConfig.required, environment "production")';

  const cases: Array<[string, Case]> = [
    [
      "the file is missing",
      {
        name: "EnvFileNotFoundError",
        config: { ciMode: false, required },
        summary: "Missing required environment file: .env.production",
        requestedBy: "bootstrap() (envFileConfig)",
        why: 'The environment is "production", so the start needs .env.production. Required and without a value: FIRST, SECOND.',
        fix: `create .env.production with one line for each of PORT=3000, NODE_ENV=production, FIRST=<value>, SECOND=<value>. ${NO_FILE}`,
      },
    ],
    [
      "the file is missing and nothing else",
      {
        name: "EnvFileNotFoundError",
        config: { ciMode: false, required: ["SET"] },
        summary: "Missing required environment file: .env.production",
        requestedBy: "bootstrap() (envFileConfig)",
        why: 'The environment is "production", so the start needs .env.production.',
        fix: `create .env.production with one line for each of PORT=3000, NODE_ENV=production. ${NO_FILE}`,
      },
    ],
    [
      "the files of several environments are missing",
      {
        name: "EnvFileNotFoundError",
        config: {
          ciMode: false,
          required: ["PORT", "FIRST"],
          files: { development: ".env.dev", production: ".env.prod" },
        },
        env: { PORT: "" },
        summary:
          "Missing required environment files: .env.prod (for production), .env.dev (for development)",
        requestedBy: "bootstrap() (envFileConfig)",
        why: 'The environment is "production", so the start needs .env.prod. Required and without a value: PORT, FIRST.',
        fix: `create .env.prod with one line for each of PORT=3000, NODE_ENV=production, FIRST=<value>, or set autoCreateTemplate: true to write a template of every file. ${NO_FILE}`,
      },
    ],
    [
      "GitHub Actions has no value",
      {
        name: "CIEnvValidationError",
        config: { required },
        env: { GITHUB_ACTIONS: "true" },
        summary: CI_SUMMARY,
        requestedBy: CI_ASKED,
        why: CI_WHY,
        fix: "add FIRST, SECOND under Settings → Secrets and variables → Actions, and pass each to the step in the workflow file: env: FIRST: ${{ secrets.FIRST }}.",
      },
    ],
    [
      "GitLab CI has no value",
      {
        name: "CIEnvValidationError",
        config: { required },
        env: { GITLAB_CI: "true" },
        summary: CI_SUMMARY,
        requestedBy: CI_ASKED,
        why: CI_WHY,
        fix: "add FIRST, SECOND under Settings → CI/CD → Variables ($FIRST in .gitlab-ci.yml).",
      },
    ],
    [
      "Jenkins has no value",
      {
        name: "CIEnvValidationError",
        config: { required },
        env: { JENKINS_URL: "http://ci.test" },
        summary: CI_SUMMARY,
        requestedBy: CI_ASKED,
        why: CI_WHY,
        fix: "add FIRST, SECOND under Manage Jenkins → Credentials (env.FIRST in the pipeline).",
      },
    ],
    [
      "no file is read, outside a known CI",
      {
        name: "CIEnvValidationError",
        config: { ciMode: false, skipFileLoading: true, required },
        summary: CI_SUMMARY,
        requestedBy: CI_ASKED,
        why: CI_WHY,
        fix: "set FIRST, SECOND where the application is started, or in the secrets of the CI/CD platform.",
      },
    ],
    [
      "the file has no value",
      {
        name: "EnvValidationError",
        config: { ciMode: false, required },
        file: `SET=${SECRET}\nFIRST=\n`,
        summary:
          "Environment validation failed. Missing values in .env.production: FIRST, SECOND",
        requestedBy: "bootstrap() (envFileConfig.required)",
        why: "An empty value counts as missing, and a line in .env.production replaces a value set outside it.",
        fix: "add values to .env.production: FIRST=<value>, SECOND=<value>.",
      },
    ],
    [
      "validateValues finds an empty line",
      {
        name: "EnvValidationError",
        config: { ciMode: false, validateValues: true },
        file: `SET=${SECRET}\nFIRST=\n`,
        summary:
          "Environment validation failed. Missing values in .env.production: FIRST",
        requestedBy: "bootstrap() (envFileConfig.validateValues)",
        why: "An empty value counts as missing, and a line in .env.production replaces a value set outside it.",
        fix: "add values to .env.production: FIRST=<value>.",
      },
    ],
    [
      "process.env has no value, without a file on purpose",
      {
        name: "EnvValidationError",
        config: { ciMode: false, validateFile: false, required },
        summary:
          "Environment validation failed. Missing values in process.env (there is no .env.production): FIRST, SECOND",
        requestedBy: "bootstrap() (envFileConfig.required)",
        why: "An empty value counts as missing.",
        fix: "set them where the application is started, or create .env.production with FIRST=<value>, SECOND=<value>.",
      },
    ],
  ];

  function prepare({ env, file }: Case): void {
    Object.assign(process.env, env);
    if (file) fs.writeFileSync(".env.production", file);
  }

  describe.each(cases)("when %s", (_, expected) => {
    const { name, summary, requestedBy, why, fix } = expected;

    // `isCIEnvironment()` keeps its first answer, so each start says `ciMode`.
    const config: EnvironmentFileConfig = {
      ciMode: true,
      ...expected.config,
    };

    it("rejects with the code, who asked, why and the fix, and logs it once", async () => {
      prepare(expected);

      const error = await refused(start({ envFileConfig: config }));

      expect(error).toBeInstanceOf(FrameworkError);
      expect(error.name).toBe(name);
      expect(error.code).toBe("EXP4008");
      expect(error.details).toEqual({ requestedBy, why, fix });
      expect(error.message.split("\n")).toEqual([
        summary,
        `  Requested by: ${requestedBy}`,
        `  Why: ${why}`,
        `  Fix: ${fix}`,
        "  Code: EXP4008",
      ]);
      expect(error.message).not.toContain(SECRET);
      // As every other failure of a start: a caller that only sets the exit
      // code must not end in silence.
      expect(logged).toHaveBeenCalledTimes(1);
      expect(logged.mock.calls[0][0]).toBe(
        `Bootstrap failed: ${error.message}`,
      );
      expect(listen).not.toHaveBeenCalled();
    });

    it("is reported by a check run, once in its output and in its result", async () => {
      prepare(expected);
      const { result, exit } = asCheckRun();

      const error = await refused(start({ envFileConfig: config }));

      expect(error.message).toBe("exit 1");
      expect(exit).toHaveBeenCalledTimes(1);
      expect(result()).toEqual({
        ok: false,
        error: {
          name,
          code: "EXP4008",
          summary,
          message: expect.stringContaining("Code: EXP4008"),
          requestedBy,
          why,
          fix,
        },
      });
      expect(logged).toHaveBeenCalledTimes(1);
      expect(logged.mock.calls[0][0]).toContain(summary);
      expect(logged.mock.calls[0][0]).toContain("Code: EXP4008");
    });
  });

  /** `process.exit()` throws here, as the real one does not return. */
  function asCheckRun(): { result: () => unknown; exit: jest.SpyInstance } {
    const file = path.join(dir, "result.json");
    process.env.EXPRESSOTS_CHECK = "1";
    process.env.EXPRESSOTS_CHECK_RESULT = file;
    const exit = jest.spyOn(process, "exit").mockImplementation((code) => {
      throw new Error(`exit ${code}`);
    });
    return { result: () => JSON.parse(fs.readFileSync(file, "utf8")), exit };
  }

  describe("when reading the configuration throws after the environment", () => {
    const config = (): BootstrapConfig => ({
      app: {
        get name(): string {
          throw new TypeError("no name");
        },
        version: "1.0.0",
        environment: "production",
      },
      server: { port: 0 },
    });

    it("rejects with that error, and logs it once", async () => {
      const error = await refused(start(config()));

      expect(error).toBeInstanceOf(TypeError);
      expect(logged).toHaveBeenCalledTimes(1);
    });

    it("is reported by a check run", async () => {
      const { result } = asCheckRun();

      await refused(start(config()));

      expect(result()).toEqual({
        ok: false,
        error: { name: "TypeError", summary: "no name", message: "no name" },
      });
      expect(logged).toHaveBeenCalledTimes(1);
    });
  });

  it("still logs an error of the start itself, and rejects with it", async () => {
    listen.mockRejectedValueOnce(new Error("listen failed"));

    const error = await refused(start({ port: 0 }));

    expect(error.message).toBe("listen failed");
    expect(logged).toHaveBeenCalledTimes(1);
  });

  it("starts when every variable has a value", async () => {
    fs.writeFileSync(".env.production", "FIRST=1\nSECOND=2\n");

    await start({ port: 0, envFileConfig: { ciMode: false, required } });

    expect(listen).toHaveBeenCalledTimes(1);
  });
});
