// A signal while the application starts: serve() from @expressots/micro/node
// with a real createApp(), whose stop() lets the running bootstrap() end.

import { serve } from "@expressots/micro/node";
import { createApp, createModule, token } from "./index";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Raise a SIGTERM while First starts: the steps, the errors logged and the
 * statuses process.exit() was called with, as they come, and the first of these.
 */
async function signalDuring(bootstrap: () => unknown, timeout?: number) {
  const steps: Array<string> = [];
  let hasBegun: () => void;
  const begun = new Promise<void>((resolve) => (hasBegun = resolve));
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
    createModule([
      life("Zero"),
      life("First", () => (hasBegun(), bootstrap())),
      life("Second"),
    ]),
  ]);
  const logged: Array<string> = [];
  jest.spyOn(console, "info").mockImplementation();
  jest.spyOn(console, "log").mockImplementation();
  jest
    .spyOn(console, "error")
    .mockImplementation(
      (...args) => void logged.push(args.map(String).join(" ")),
    );
  const exits: Array<unknown> = [];
  const exited = new Promise<unknown>((resolve) =>
    jest.spyOn(process, "exit").mockImplementation(((status: unknown) => {
      exits.push(status);
      resolve(status);
    }) as never),
  );
  void serve(app, { port: 0, studio: false, shutdown: { timeout } });
  await begun;
  process.emit("SIGTERM", "SIGTERM");
  return { steps, logged, exits, exited };
}

/** The same, once the process would have ended. */
async function stopDuring(bootstrap: () => unknown) {
  const { steps, logged, exited } = await signalDuring(bootstrap);
  const status = await exited;
  return { status, errors: logged.join("\n"), steps };
}

describe("a signal during a bootstrap()", () => {
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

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

  // Last: its start() never ends, and a serve() that starts keeps its signal
  // handling, so another one in this process would hear no signal.
  it("ends one timeout later when one hangs, names start(), with status 1", async () => {
    // The time is the test's own, so a busy machine cannot stretch it.
    jest.useFakeTimers({
      doNotFake: ["nextTick", "queueMicrotask", "setImmediate"],
    });
    const { logged, exits } = await signalDuring(
      () => new Promise(() => {}),
      400,
    );
    await jest.advanceTimersByTimeAsync(399);
    expect(exits).toEqual([]);
    await jest.advanceTimersByTimeAsync(1);
    expect(exits).toEqual([1]);
    expect(logged.join("\n")).toContain(
      "The application's start() took longer than 400 ms.",
    );
  });
});
