// A signal while the application starts: serve() from @expressots/micro/node
// with a real createApp(), whose stop() lets the running bootstrap() end.

import { serve } from "@expressots/micro/node";
import { createApp, createModule, token } from "./index";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Raise a SIGTERM while First starts: the exit status, the errors logged, the steps and the time. */
async function stopDuring(
  bootstrap: () => unknown,
  timeout?: number,
): Promise<{ status: unknown; errors: string; steps: string[]; ms: number }> {
  const steps: Array<string> = [];
  const life = (name: string, start?: () => unknown) => ({
    provide: token<object>(name),
    useValue: {
      async bootstrap() {
        steps.push(`${name} starts`);
        await start?.();
        steps.push(`${name} started`);
      },
      shutdown: () => void steps.push(`${name} stopped`),
    },
  });
  const app = createApp([
    createModule([life("Zero"), life("First", bootstrap), life("Second")]),
  ]);
  const logged: Array<string> = [];
  jest.spyOn(console, "info").mockImplementation();
  jest.spyOn(console, "log").mockImplementation();
  jest
    .spyOn(console, "error")
    .mockImplementation(
      (...args) => void logged.push(args.map(String).join(" ")),
    );
  const exited = new Promise<unknown>((resolve) =>
    jest.spyOn(process, "exit").mockImplementation(((status: unknown) => {
      resolve(status);
    }) as never),
  );
  void serve(app, { port: 0, studio: false, shutdown: { timeout } });
  while (!steps.includes("First starts")) await wait(1);
  const since = Date.now();
  process.emit("SIGTERM", "SIGTERM");
  const status = await exited;
  return { status, errors: logged.join("\n"), steps, ms: Date.now() - since };
}

describe("a signal during a bootstrap()", () => {
  afterEach(() => jest.restoreAllMocks());

  it("lets one that is only slow end, calls no other, stops what started, and is no error", async () => {
    const { status, errors, steps } = await stopDuring(() => wait(100));
    expect(steps).toEqual([
      ...["Zero starts", "Zero started", "First starts", "First started"],
      ...["First stopped", "Zero stopped"],
    ]);
    expect(errors).toBe("");
    expect(status).toBeUndefined(); // process.exit() with nothing to report: 0
  });

  it("says why one failed, with status 1", async () => {
    const { status, errors, steps } = await stopDuring(async () => {
      await wait(20);
      throw new Error("no database");
    });
    expect(errors).toContain("The server did not start");
    expect(errors).toContain("no database");
    expect(steps.slice(-1)).toEqual(["Zero stopped"]);
    expect(status).toBe(1);
  });

  // Last: its server goes on starting, as no process ends here.
  it("ends one timeout later when one hangs, names start(), with status 1", async () => {
    const { status, errors, ms } = await stopDuring(
      () => new Promise(() => {}),
      400,
    );
    expect(errors).toContain(
      "The application's start() took longer than 400 ms.",
    );
    expect(status).toBe(1);
    expect(ms).toBeGreaterThanOrEqual(390);
    expect(ms).toBeLessThan(790);
  });
});
