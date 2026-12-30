/**
 * What `serve()` says of a provider whose `bootstrap()` fails or never
 * finishes. Core knows which one it is at and has no byte left in a Worker to
 * tell it, so it is read here, where only Node pays for it.
 */

import { failure } from "../failure.js";
import { log } from "../log.js";

/** As in `createApp()` of core, which micro cannot import. */
const PARTS = Symbol.for("expressots.next.parts");

type Singletons = Map<{ readonly name?: unknown }, unknown>;
type HasParts = { [PARTS]?: () => { container?: { singletons?: unknown } } };

/** What an error of the network says when nothing answers at the address. */
const UNREACHED = ["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ETIMEDOUT", "EHOSTUNREACH"];

export interface BootstrapWatch {
  /** The error of the start, with the provider it comes from where that is known. */
  explain(error: unknown): unknown;
  /** The start has ended, either way. */
  end(): void;
}

/**
 * Watch a start: which provider it is at, and whether the process runs out of
 * work before it has ended. Call it before `start()`.
 *
 * @param stopping - Whether a signal is ending the process: it gives the status then.
 */
export function watchBootstrap(
  app: object | undefined,
  environment: string | undefined,
  stopping: () => boolean,
): BootstrapWatch {
  let current: string | undefined;
  const singletons = (app as HasParts | undefined)?.[PARTS]?.().container?.singletons;
  // `start()` goes through this map, one provider after the other.
  if (singletons instanceof Map) {
    Object.defineProperty(singletons, Symbol.iterator, {
      configurable: true,
      value: function* (this: Singletons) {
        for (const entry of this.entries()) {
          current = `${String(entry[0].name || "(anonymous)")}.bootstrap()`;
          yield entry;
        }
        current = undefined;
      },
    });
  }

  let told = false;
  const { exitCode } = process;
  // Node emits this when nothing is left that could still finish the start.
  // Without it the process would end with 0, and without a word.
  const onIdle = (): void => {
    if (told || stopping()) return;
    told = true;
    process.exitCode = 1;
    const error = failure(
      current ?? "The application's start()",
      "did not finish",
      "it waits for a promise that nothing can settle any more: no timer or connection is left, so the process ends.",
      "Settle that promise: call its resolve() or reject() on every path.",
      "EXP4003",
    );
    log(environment, "error", "The server did not start", { error });
  };
  process.on("beforeExit", onIdle);

  return {
    // With providers and none reached here, `start()` ran before `serve()`: it
    // gives the same promise again, and which provider failed is not known.
    explain: (error): unknown =>
      current !== undefined || singletons instanceof Map ? bootstrapError(current, error) : error,
    end(): void {
      process.off("beforeExit", onIdle);
      // Another listener of "beforeExit" gave it work after all.
      if (told) process.exitCode = exitCode;
      if (singletons instanceof Map) Reflect.deleteProperty(singletons, Symbol.iterator);
    },
  };
}

/** `Db.bootstrap() failed: …`, with the error as its cause. `who` where it is known. */
function bootstrapError(who: string | undefined, cause: unknown): Error {
  const { summary, fix } = read(cause);
  const error = failure(
    who ?? "A provider's bootstrap()",
    `failed${summary && `: ${summary}`}`,
    "the server listens only once every provider's bootstrap() has finished.",
    fix ??
      `Correct what the error says. If the application can run without it, catch it in ${who ?? "that bootstrap()"}.`,
    "EXP4003",
  );
  return Object.defineProperty(error, "cause", {
    value: cause,
    configurable: true,
    writable: true,
  });
}

/** Anything can be thrown: what cannot be read is left out, and of an object only its message is told. */
function read(cause: unknown): { summary: string; fix?: string } {
  try {
    const { message, code, details } = Object(cause) as {
      message?: unknown;
      code?: unknown;
      details?: { fix?: unknown };
    };
    // "localhost" with two addresses fails with an error that has a code and no message.
    const text = Object(cause) === cause ? message || code || "" : cause;
    const summary = String(text).split("\n", 1)[0].replace(/\.$/, "");
    if (/^EXP\d/.test(String(code)) && typeof details?.fix === "string")
      return { summary, fix: details.fix };
    if (UNREACHED.includes(code as string))
      return { summary, fix: "Start the service it connects to, or correct its address." };
    return { summary };
  } catch {
    return { summary: "" };
  }
}
