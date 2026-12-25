import fs from "fs";
import os from "os";
import path from "path";
import { IWebServer } from "@expressots/shared";
import { bootstrap, EnvironmentFileConfig } from "../bootstrap";

/** Real files and the real dotenv loader: whether the file is there is the point. */
describe("`required` without a .env file", () => {
  const savedEnv = { ...process.env };
  const savedCwd = process.cwd();
  const listen = jest.fn().mockResolvedValue({});
  let dir: string;

  class App {
    listen = listen;
  }

  // `ciMode` is always given: without it, bootstrap() asks the machine running
  // the tests whether it is a CI, and a CI reads no .env files.
  function start(envFileConfig: EnvironmentFileConfig): Promise<unknown> {
    return bootstrap(App as unknown as new () => IWebServer, {
      port: 0,
      envFileConfig: { ciMode: false, ...envFileConfig },
    });
  }

  async function refusal(config: EnvironmentFileConfig): Promise<Error> {
    const error = await start(config).then(
      () => undefined,
      (reason: Error) => reason,
    );
    expect(listen).not.toHaveBeenCalled();
    return error as Error;
  }

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-env-"));
    process.chdir(dir);
    process.env.NODE_ENV = "production";
    delete process.env.FIRST;
    delete process.env.SECOND;
    listen.mockClear();
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    process.chdir(savedCwd);
    process.env = { ...savedEnv };
    fs.rmSync(dir, { recursive: true, force: true });
    jest.restoreAllMocks();
  });

  describe("with validateFile: false", () => {
    it.each(["development", "test", "staging", "production"])(
      "starts in %s when process.env has every value",
      async (environment) => {
        process.env.NODE_ENV = environment;
        process.env.FIRST = "from the platform";

        await start({ required: ["FIRST"], validateFile: false });

        expect(listen).toHaveBeenCalledTimes(1);
        expect(process.env.FIRST).toBe("from the platform");
        expect(fs.readdirSync(dir)).toEqual([]);
      },
    );

    it("starts when nothing is required and validateValues is on", async () => {
      await start({ validateFile: false, validateValues: true });

      expect(listen).toHaveBeenCalledTimes(1);
    });

    it("takes a value from .env when only the environment's file is missing", async () => {
      fs.writeFileSync(".env", "FIRST=base\n");

      await start({ required: ["FIRST"], validateFile: false });

      expect(listen).toHaveBeenCalledTimes(1);
    });

    it.each([undefined, "", "  "])(
      "refuses the value %p, and names only the variable without one",
      async (value) => {
        process.env.FIRST = "set";
        if (value !== undefined) process.env.SECOND = value;

        const error = await refusal({
          required: ["FIRST", "SECOND"],
          validateFile: false,
        });

        expect(error.name).toBe("EnvValidationError");
        expect(error.message).toContain("SECOND");
        expect(error.message).not.toContain("FIRST");
        expect(error.message).toContain(
          "process.env (there is no .env.production)",
        );
      },
    );

    it("still names the file when it is there and has an empty value", async () => {
      process.env.FIRST = "set";
      fs.writeFileSync(".env.production", "FIRST=\n");

      const error = await refusal({ required: ["FIRST"], validateFile: false });

      expect(error.message).toContain(
        "Missing values in .env.production: FIRST\n",
      );
      expect(error.message).toContain(
        "add values to .env.production: FIRST=<value>.",
      );
    });
  });

  describe("without validateFile: false", () => {
    it.each([undefined, true])(
      "refuses with validateFile: %p, and names the file and the way out",
      async (validateFile) => {
        process.env.FIRST = "set";

        const error = await refusal({ required: ["FIRST"], validateFile });

        expect(error.name).toBe("EnvFileNotFoundError");
        expect(error.message).toContain(".env.production");
        expect(error.message).toContain("validateFile: false");
      },
    );

    it("names the way out when several mapped files are missing", async () => {
      const error = await refusal({
        files: { development: ".env.dev", production: ".env.prod" },
      });

      expect(error.message).toContain(".env.prod (for production)");
      expect(error.message).toContain("validateFile: false");
    });
  });
});
