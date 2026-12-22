import crypto from "crypto";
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
    delete process.env.DOTENV_KEY;
    delete process.env.FROM;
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

  // `ciMode` is always given: without it, bootstrap() asks the machine running
  // the tests whether it is a CI, and a CI reads no .env files.
  describe("bootstrap({ envFileConfig }) keeps the shell's", () => {
    async function start(ciMode: boolean): Promise<void> {
      const stop = new Error("stop here");
      const create = jest.spyOn(AppFactory, "create").mockRejectedValue(stop);
      jest.spyOn(console, "error").mockImplementation(() => undefined);
      jest
        .spyOn(process, "exit")
        .mockImplementation((() => undefined) as never);

      await bootstrap(class {} as unknown as new () => IWebServer, {
        envFileConfig: { ciMode, validateValues: false },
      }).catch(() => undefined);

      // The environment was loaded without an error of its own.
      expect(create).toHaveBeenCalled();
    }

    beforeEach(() => {
      process.env.NODE_ENV = "production";
    });

    it("when it loads the files", async () => {
      await start(false);

      expect(process.env.FROM).toBe("production");
      expect(process.env.NODE_ENV).toBe("production");
    });

    it("in CI, where it reads no .env files", async () => {
      await start(true);

      expect(process.env.FROM).toBeUndefined();
      expect(process.env.NODE_ENV).toBe("production");
    });

    it("in CI, where it reads an encrypted .env.vault", async () => {
      const key = crypto.randomBytes(32);
      const nonce = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv("aes-256-gcm", key, nonce);
      const vault = Buffer.concat([
        nonce,
        cipher.update("NODE_ENV=development\nFROM=vault\n"),
        cipher.final(),
        cipher.getAuthTag(),
      ]).toString("base64");
      fs.writeFileSync(".env.vault", `DOTENV_VAULT_PRODUCTION="${vault}"\n`);
      process.env.DOTENV_KEY = `dotenv://:key_${key.toString("hex")}@dotenvx.com/vault/.env.vault?environment=production`;

      await start(true);

      expect(process.env.FROM).toBe("vault");
      expect(process.env.NODE_ENV).toBe("production");
    });
  });
});
