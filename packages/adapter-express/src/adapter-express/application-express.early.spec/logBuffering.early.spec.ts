import { AppExpress } from "../application-express";

describe("AppExpress log buffering static API", () => {
  const originalStdout = process.stdout.write.bind(process.stdout);
  const originalStderr = process.stderr.write.bind(process.stderr);
  const originalConsole = {
    log: console.log,
    info: console.info,
    warn: console.warn,
    error: console.error,
    debug: console.debug,
  };

  afterEach(() => {
    AppExpress.disableBuffering();
    process.stdout.write = originalStdout;
    process.stderr.write = originalStderr;
    Object.assign(console, originalConsole);
  });

  it("buffers console and stdout output until disabled", () => {
    AppExpress.startLogBuffering();
    console.log("buffered-log");
    process.stdout.write("buffered-write\n");

    AppExpress.disableBuffering();

    expect(() => console.log("after-disable")).not.toThrow();
  });

  it("swallows output while buffering and restores it afterwards", () => {
    // Install the capture *before* buffering starts so it becomes the
    // "original" stream the buffer restores to. Asserting through the public
    // API rather than reaching into private state keeps this test honest
    // about what callers can actually observe.
    const writes: Array<string> = [];
    process.stdout.write = ((chunk: string | Uint8Array) => {
      writes.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString());
      return true;
    }) as typeof process.stdout.write;

    AppExpress.startLogBuffering();
    process.stdout.write("queued-write\n");
    expect(writes.join("")).not.toContain("queued-write");

    AppExpress.disableBuffering();
    process.stdout.write("released-write\n");

    expect(writes.join("")).toContain("released-write");
  });

  it("flushes buffered logs to the original stream", () => {
    const writes: Array<string> = [];
    process.stdout.write = ((chunk: string | Uint8Array) => {
      writes.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString());
      return true;
    }) as typeof process.stdout.write;

    AppExpress.startLogBuffering();
    process.stdout.write("queued-log\n");

    // flushBufferedLogs is private; the banner flow reaches it internally.
    // Exercise it the same way AppExpress does.
    (AppExpress as unknown as { flushBufferedLogs: () => void }).flushBufferedLogs();

    expect(writes.join("")).toContain("queued-log");
  });

  it("restores console methods that survive circular objects", () => {
    AppExpress.startLogBuffering();
    AppExpress.disableBuffering();

    const circular: { self?: unknown } = {};
    circular.self = circular;

    // After disabling, console.warn is the restored method; a circular
    // object must print rather than throw.
    expect(() => console.warn(circular)).not.toThrow();
  });
});

describe("console output once log buffering has run", () => {
  // The restored console methods write with fs.writeSync. Spy on the module
  // object itself so the buffer's own import sees the spy.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const nodeFs = require("node:fs") as typeof import("node:fs");
  const originalConsole = {
    log: console.log,
    info: console.info,
    warn: console.warn,
    error: console.error,
    debug: console.debug,
  };
  const originalStdout = process.stdout.write.bind(process.stdout);
  let written: Array<{ fd: number; text: string }>;
  let spy: jest.SpyInstance;

  beforeEach(() => {
    written = [];
    spy = jest.spyOn(nodeFs, "writeSync").mockImplementation(((fd: number, text: unknown) => {
      written.push({ fd, text: String(text) });
      return 0;
    }) as unknown as typeof nodeFs.writeSync);
  });

  afterEach(() => {
    AppExpress.disableBuffering();
    spy.mockRestore();
    process.stdout.write = originalStdout;
    Object.assign(console, originalConsole);
  });

  const output = (fd: number): string =>
    written
      .filter((entry) => entry.fd === fd)
      .map((entry) => entry.text)
      .join("");

  it("prints an Error with its message and stack, not {}", () => {
    AppExpress.startLogBuffering();
    AppExpress.disableBuffering();

    console.error(new Error("boom"));

    expect(output(2)).toContain("Error: boom");
    expect(output(2)).toMatch(/\n\s+at /);
    expect(output(2)).not.toMatch(/^\{\}/);
  });

  it("formats placeholders and objects as Node's console does", () => {
    AppExpress.startLogBuffering();
    AppExpress.disableBuffering();

    console.log("%s items for %d users", "three", 2, { user: 1 });

    expect(output(1)).toBe("three items for 2 users { user: 1 }\n");
  });

  it("keeps an Error's message when it is logged during startup", () => {
    const writes: Array<string> = [];
    process.stdout.write = ((chunk: string | Uint8Array) => {
      writes.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString());
      return true;
    }) as typeof process.stdout.write;

    AppExpress.startLogBuffering();
    console.error(new Error("during startup"));
    (AppExpress as unknown as { flushBufferedLogs: () => void }).flushBufferedLogs();

    expect(writes.join("")).toContain("Error: during startup");
  });
});
