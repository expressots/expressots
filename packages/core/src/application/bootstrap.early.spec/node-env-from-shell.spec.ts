import fs from "fs";
import os from "os";
import path from "path";
import { IWebServer } from "@expressots/shared";
import { AppFactory } from "../application-factory";
import { bootstrap, loadEnvSync } from "../bootstrap";

/** Real files and the real dotenv loader: the order they apply in is the point. */
describe("NODE_ENV of the shell and of the .env files", () => {
  const savedEnv = { ...process.env };
  const savedCwd = process.cwd();
  let dir: string;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-env-"));
    process.chdir(dir);
    delete process.env._EXPRESSOTS_ENV_LOADED;
    fs.writeFileSync(".env", "NODE_ENV=development\nFROM=base\n");
    fs.writeFileSync(".env.production", "FROM=production\n");
  });

  afterEach(() => {
    process.chdir(savedCwd);
    process.env = { ...savedEnv };
    fs.rmSync(dir, { recursive: true, force: true });
    jest.restoreAllMocks();
  });

  it("loadEnvSync keeps the shell's, and still lets files win for the rest", () => {
    process.env.NODE_ENV = "production";
    process.env.FROM = "shell";

    loadEnvSync();

    expect(process.env.NODE_ENV).toBe("production");
    expect(process.env.FROM).toBe("production");
  });

  it("loadEnvSync takes the file's when the shell has none", () => {
    delete process.env.NODE_ENV;

    loadEnvSync();

    expect(process.env.NODE_ENV).toBe("development");
    expect(process.env.FROM).toBe("base");
  });

  it("bootstrap({ envFileConfig }) keeps the shell's", async () => {
    process.env.NODE_ENV = "production";
    jest.spyOn(AppFactory, "create").mockRejectedValue(new Error("stop here"));
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    jest.spyOn(process, "exit").mockImplementation((() => undefined) as never);

    await bootstrap(class {} as unknown as new () => IWebServer, {
      envFileConfig: { validateValues: false },
    }).catch(() => undefined);

    expect(process.env.FROM).toBe("production");
    expect(process.env.NODE_ENV).toBe("production");
  });
});
