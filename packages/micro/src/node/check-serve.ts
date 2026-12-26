import { failure } from "../failure.js";

const HANDLER_OPTIONS = ["env", "lightweight", "fallback", "trustProxy"];
/** What only `serve()` does: listen, start and stop. */
const SERVE_OPTIONS = ["port", "hostname", "studio", "shutdown"];

/** Names people know from other servers, and what they are called here. */
const MEANT: Record<string, string> = {
  host: "hostname",
  address: "hostname",
  proxy: "trustProxy",
};

/** What was given where an application belongs, never its content. */
function kindOf(app: unknown): string {
  if (app === undefined || app === null) return "an application that is not there";
  if (typeof (app as Partial<Promise<unknown>>).then === "function") return "a promise";
  if (Array.isArray((app as { controllers?: unknown }).controllers)) return "a module";
  return "something that is no application";
}

/**
 * Refuse, before anything starts, a call of `serve()` or `toNodeHandler()`
 * that could not do what it says.
 */
export function checkServe(who: string, app: unknown, options: unknown): void {
  const serves = who === "serve()";
  if (typeof app !== "function" && typeof (app as { handler?: unknown })?.handler !== "function") {
    const kind = kindOf(app);
    throw failure(
      who,
      `was given ${kind}`,
      "it has no handler to answer requests with.",
      kind === "a promise"
        ? "Await it first."
        : `Give it what createApp(AppModule) or micro() returns, as in ${who.replace("()", "(app)")}.`,
    );
  }
  if (typeof options !== "object" || options === null || Array.isArray(options)) {
    throw failure(
      who,
      `was given ${typeof options === "number" ? options : "something else"} in place of its options`,
      "its second argument is an object.",
      `Write ${who.replace("()", `(app, { ${serves ? "port: 3000" : "trustProxy: 1"} })`)}.`,
    );
  }
  const known = serves ? [...HANDLER_OPTIONS, ...SERVE_OPTIONS] : HANDLER_OPTIONS;
  for (const name of Object.keys(options)) {
    if (known.includes(name)) continue;
    const meant = Object.hasOwn(MEANT, name) ? MEANT[name] : name;
    let hint = "";
    if (!serves && SERVE_OPTIONS.includes(meant)) hint = `Use serve(app, { ${meant} }). `;
    else if (meant !== name) hint = `Did you mean ${meant}? `;
    throw failure(
      who,
      `has no option "${name}"`,
      "it would do nothing.",
      `${hint}The options are ${known.join(", ")}.`,
    );
  }
  const { port, fallback } = options as { port?: unknown; fallback?: unknown };
  const number = typeof port === "string" && port.trim() !== "" ? Number(port) : port;
  if (
    port !== undefined &&
    port !== "" &&
    !(Number.isInteger(number) && (number as number) >= 0 && (number as number) < 65536)
  ) {
    throw failure(
      `${who.replace("()", "({ port })")}`,
      "was given no port number",
      "a server listens on a number from 0 to 65535.",
      "Give a number, such as 3000, or 0 for any free port.",
    );
  }
  if (fallback !== undefined && typeof fallback !== "function") {
    throw failure(
      `${who.replace("()", "({ fallback })")}`,
      "was given something that cannot answer a request",
      "a fallback is a function of the request and the response.",
      "Give an Express application, or await v4.getRequestListener().",
    );
  }
}
