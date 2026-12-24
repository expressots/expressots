import { AppExpress } from "../application-express";

describe("AppExpress.ensurePortAvailable()", () => {
  let appExpress: AppExpress;
  const nodeEnv = process.env.NODE_ENV;

  /** Say which environment the application runs in. */
  function runningIn(environment: string, nodeEnvironment = environment): void {
    (appExpress as unknown as { environment: string }).environment = environment;
    process.env.NODE_ENV = nodeEnvironment;
  }

  beforeEach(() => {
    appExpress = new AppExpress();
    // Taking a port over is a development behaviour.
    runningIn("development");
  });

  afterEach(() => {
    process.env.NODE_ENV = nodeEnv;
  });

  it.each([
    ["production", "production"],
    ["staging", "staging"],
    ["test", "test"],
    // An application told nothing still obeys NODE_ENV.
    ["", "production"],
    // NODE_ENV=production wins over a name passed by mistake.
    ["development", "production"],
  ])(
    "stops nothing outside development (environment %p, NODE_ENV %p)",
    async (environment, nodeEnvironment) => {
      runningIn(environment, nodeEnvironment);
      jest
        .spyOn(
          appExpress as unknown as { isPortAvailable: (port: number) => Promise<boolean> },
          "isPortAvailable",
        )
        .mockResolvedValue(false);
      const killProcessOnPort = jest
        .spyOn(
          appExpress as unknown as { killProcessOnPort: (port: number) => Promise<boolean> },
          "killProcessOnPort",
        )
        .mockResolvedValue(true);

      await expect(
        (
          appExpress as unknown as { ensurePortAvailable: (port: number) => Promise<boolean> }
        ).ensurePortAvailable(3000),
      ).resolves.toBe(false);

      expect(killProcessOnPort).not.toHaveBeenCalled();
    },
  );

  it("takes the port over in an environment named local", async () => {
    runningIn("local");
    jest
      .spyOn(
        appExpress as unknown as { isPortAvailable: (port: number) => Promise<boolean> },
        "isPortAvailable",
      )
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    const killProcessOnPort = jest
      .spyOn(
        appExpress as unknown as { killProcessOnPort: (port: number) => Promise<boolean> },
        "killProcessOnPort",
      )
      .mockResolvedValue(true);
    jest
      .spyOn(appExpress as unknown as { delay: (ms: number) => Promise<void> }, "delay")
      .mockResolvedValue(undefined);

    await expect(
      (
        appExpress as unknown as { ensurePortAvailable: (port: number) => Promise<boolean> }
      ).ensurePortAvailable(3000),
    ).resolves.toBe(true);

    expect(killProcessOnPort).toHaveBeenCalledWith(3000);
  });

  it("returns true immediately when the port is already free", async () => {
    jest
      .spyOn(
        appExpress as unknown as { isPortAvailable: (port: number) => Promise<boolean> },
        "isPortAvailable",
      )
      .mockResolvedValue(true);

    await expect(
      (
        appExpress as unknown as { ensurePortAvailable: (port: number) => Promise<boolean> }
      ).ensurePortAvailable(3000),
    ).resolves.toBe(true);
  });

  it("retries after killing the process occupying the port", async () => {
    const isPortAvailable = jest
      .spyOn(
        appExpress as unknown as { isPortAvailable: (port: number) => Promise<boolean> },
        "isPortAvailable",
      )
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(true);
    const killProcessOnPort = jest
      .spyOn(
        appExpress as unknown as { killProcessOnPort: (port: number) => Promise<boolean> },
        "killProcessOnPort",
      )
      .mockResolvedValue(true);
    jest
      .spyOn(appExpress as unknown as { delay: (ms: number) => Promise<void> }, "delay")
      .mockResolvedValue(undefined);

    await expect(
      (
        appExpress as unknown as { ensurePortAvailable: (port: number) => Promise<boolean> }
      ).ensurePortAvailable(3000),
    ).resolves.toBe(true);

    expect(killProcessOnPort).toHaveBeenCalledWith(3000);
    expect(isPortAvailable).toHaveBeenCalledTimes(2);
  });

  it("re-kills on the third retry attempt when the port stays busy", async () => {
    (appExpress as unknown as { portRetryAttempts: number }).portRetryAttempts = 3;
    jest
      .spyOn(
        appExpress as unknown as { isPortAvailable: (port: number) => Promise<boolean> },
        "isPortAvailable",
      )
      .mockResolvedValue(false);
    const killProcessOnPort = jest
      .spyOn(
        appExpress as unknown as { killProcessOnPort: (port: number) => Promise<boolean> },
        "killProcessOnPort",
      )
      .mockResolvedValue(true);
    jest
      .spyOn(appExpress as unknown as { delay: (ms: number) => Promise<void> }, "delay")
      .mockResolvedValue(undefined);

    await expect(
      (
        appExpress as unknown as { ensurePortAvailable: (port: number) => Promise<boolean> }
      ).ensurePortAvailable(3000),
    ).resolves.toBe(false);

    expect(killProcessOnPort).toHaveBeenCalledTimes(2);
  });
});

describe("AppExpress.handleSyncOrAsync()", () => {
  it("awaits promise results from lifecycle hooks", async () => {
    const appExpress = new AppExpress();
    let resolved = false;

    await (
      appExpress as unknown as {
        handleSyncOrAsync: (result: void | Promise<void>) => Promise<void>;
      }
    ).handleSyncOrAsync(
      Promise.resolve().then(() => {
        resolved = true;
      }),
    );

    expect(resolved).toBe(true);
  });

  it("awaits a hook's result whose promise is another library's", async () => {
    const appExpress = new AppExpress();
    const failing = {
      then: (_: unknown, reject: (error: Error) => void) => reject(new Error("no database")),
    };

    await expect(
      (
        appExpress as unknown as {
          handleSyncOrAsync: (result: unknown) => Promise<void>;
        }
      ).handleSyncOrAsync(failing),
    ).rejects.toThrow("no database");
  });
});
