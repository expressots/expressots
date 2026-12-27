/**
 * Console/stdout log buffering for the banner-first startup display.
 *
 * This lives in its own module rather than as static state on `AppExpress`
 * because `micro()` needs exactly one function from it — `disableBuffering()`
 * — and importing `AppExpress` to get it dragged the entire full-framework
 * stack (inversify-express-server, the DI container, middleware-service) into
 * every micro build. On a Cloudflare Worker that measured at 716 KiB raw /
 * 141 KiB gzip, roughly a quarter of the bundle, for a single static call.
 *
 * `AppExpress` re-exposes these as static methods, so the public API is
 * unchanged.
 *
 * Importing this module does NOT touch stdio. Nothing here runs until
 * `startLogBuffering()` is called explicitly.
 */
import * as fs from "node:fs";
import { formatWithOptions } from "node:util";

type ConsoleMethods = {
  log: (...args: Array<unknown>) => void;
  info: (...args: Array<unknown>) => void;
  warn: (...args: Array<unknown>) => void;
  error: (...args: Array<unknown>) => void;
  debug: (...args: Array<unknown>) => void;
};

let originalStdoutWrite: typeof process.stdout.write | null = null;
let originalStderrWrite: typeof process.stderr.write | null = null;
let logBuffer: Array<string> = [];
let buffering = false;
/** The start failed: the next output lets go of what is held, and follows it. */
let endsAtNextOutput = false;
let originalGlobalConsole: ConsoleMethods | null = null;

/**
 * Format console arguments the way Node's own `console` does: an `Error`
 * with its message and stack, objects inspected (circular ones included),
 * and printf-style placeholders such as `%s` and `%d` filled in.
 * `JSON.stringify` was used before, and it prints an `Error` as `{}`
 * because its `message` and `stack` are not enumerable.
 */
function formatArgs(args: Array<unknown>): string {
  return formatWithOptions({ colors: false }, ...args) + "\n";
}

/**
 * Whether output is currently being captured.
 */
export function isBuffering(): boolean {
  return buffering;
}

/**
 * Start buffering all console output for the banner-first display flow.
 * Captures both `console.*` and direct `process.stdout.write` /
 * `process.stderr.write` calls so they can be flushed in the correct order
 * after the banner displays.
 *
 * Idempotent: calling this multiple times is safe.
 *
 * Whoever calls this lets the output go on every way out, with
 * `releaseBuffer()` or `disableBuffering()`. When the process ends before
 * that, by itself or with `process.exit()`, the output is printed then.
 */
export function startLogBuffering(): void {
  endsAtNextOutput = false;
  if (buffering) return;

  // Store original streams
  const stdoutWrite = (originalStdoutWrite = process.stdout.write.bind(process.stdout));
  const stderrWrite = (originalStderrWrite = process.stderr.write.bind(process.stderr));

  // Create wrapper functions that use fs.writeSync directly (always works
  // in both CJS and ESM scope - hence the static `node:fs` import above).
  const createOriginalConsoleMethod =
    (useStderr: boolean = false) =>
    (...args: Array<unknown>): void => {
      // Use fs.writeSync directly - this always works
      fs.writeSync(useStderr ? 2 : 1, formatArgs(args));
    };

  const originalConsole: ConsoleMethods = (originalGlobalConsole = {
    log: createOriginalConsoleMethod(false),
    info: createOriginalConsoleMethod(false),
    warn: createOriginalConsoleMethod(true),
    error: createOriginalConsoleMethod(true),
    debug: createOriginalConsoleMethod(false),
  });

  logBuffer = [];
  buffering = true;
  // First, so that what other exit handlers print comes after it.
  process.prependOnceListener("exit", releaseBuffer);

  // Somebody may save one of the functions below and put it back after the
  // output was let go. It then prints with the original of its own start:
  // `console` and the streams could lead back to the function itself.

  // Create buffering functions for console methods
  const bufferConsoleMethod =
    (method: keyof ConsoleMethods) =>
    (...args: Array<unknown>): void => {
      if (endsAtNextOutput) releaseBuffer();
      if (buffering) logBuffer.push(formatArgs(args));
      else originalConsole[method](...args);
    };

  // Override console methods directly (not replacing the console object)
  // This ensures even cached references to console.log will use the buffered version
  console.log = bufferConsoleMethod("log");
  console.info = bufferConsoleMethod("info");
  console.warn = bufferConsoleMethod("warn");
  console.error = bufferConsoleMethod("error");
  console.debug = bufferConsoleMethod("debug");

  // Also override process.stdout.write for direct writes (like our Logger)
  const bufferWrite =
    (original: typeof process.stdout.write) =>
    (chunk: string | Uint8Array, ...rest: Array<unknown>): boolean => {
      if (endsAtNextOutput) releaseBuffer();
      if (!buffering) return (original as (...args: Array<unknown>) => boolean)(chunk, ...rest);
      logBuffer.push(typeof chunk === "string" ? chunk : Buffer.from(chunk).toString());
      // Code that ends the process once its line is written waits for this.
      const written = rest.find((arg) => typeof arg === "function");
      if (written) process.nextTick(written as () => void);
      return true;
    };

  // Use direct assignment for overriding
  (process.stdout as unknown as { write: unknown }).write = bufferWrite(stdoutWrite);
  (process.stderr as unknown as { write: unknown }).write = bufferWrite(stderrWrite);
}

/**
 * Stop buffering but keep the buffered logs for later flushing.
 * This restores normal console/stdout output.
 */
export function stopBuffering(): void {
  if (!buffering) return;

  // Restore original console methods using our wrapper functions
  if (originalGlobalConsole) {
    console.log = originalGlobalConsole.log;
    console.info = originalGlobalConsole.info;
    console.warn = originalGlobalConsole.warn;
    console.error = originalGlobalConsole.error;
    console.debug = originalGlobalConsole.debug;
  }

  // Restore original stdout/stderr by direct assignment
  // (Object.defineProperty may not work correctly for stream.write)
  if (originalStdoutWrite) {
    (process.stdout as unknown as { write: typeof process.stdout.write }).write =
      originalStdoutWrite;
  }
  if (originalStderrWrite) {
    (process.stderr as unknown as { write: typeof process.stderr.write }).write =
      originalStderrWrite;
  }

  buffering = false;
  endsAtNextOutput = false;
  process.off("exit", releaseBuffer);
}

/**
 * Flush all buffered logs to stdout.
 * Should be called after stopBuffering() and after displaying the banner.
 */
export function flushBufferedLogs(): void {
  const logs = logBuffer;
  logBuffer = [];

  for (const log of logs) {
    if (originalStdoutWrite) {
      originalStdoutWrite.call(process.stdout, log);
    } else {
      process.stdout.write(log);
    }
  }
}

/**
 * Stop buffering and print what was held back.
 */
export function releaseBuffer(): void {
  stopBuffering();
  flushBufferedLogs();
}

/**
 * Let the output go with the next line that is printed, or when the process
 * ends: for a start that failed where nobody else may let it go.
 */
export function releaseAtNextOutput(): void {
  endsAtNextOutput = true;
}

/**
 * End log buffering, and print what was captured so far: whoever asks for this
 * has no banner to wait for, or a start that failed, and what the application
 * said until then is often the reason. Called by `micro()` and, when the
 * application does not start, by `createTestApp()`.
 */
export function disableBuffering(): void {
  releaseBuffer();
}
