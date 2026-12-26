import type { Middleware } from "../micro.js";
import { checkOptions, optionError } from "./option-error.js";
import { headerWriter, type HeaderWriter } from "./response-headers.js";

/**
 * Options of {@link cors}, named as in the `cors` package.
 * @public API
 */
export interface CorsOptions {
  /**
   * Who may read the answers from a browser: one origin, a list, a function
   * that returns `true` for an origin it allows, or `"*"` for any site. An
   * origin is a scheme and a host, with no path: `"https://app.example.com"`.
   */
  origin: string | ReadonlyArray<string> | ((origin: string) => boolean);
  /** Let the browser send cookies. Needs `origin` to say who: never with `"*"`. */
  credentials?: boolean;
  /** Methods a page may use. Defaults to GET, HEAD, POST, PUT, PATCH and DELETE. */
  methods?: ReadonlyArray<string>;
  /** Request headers a page may send. Defaults to Content-Type, Authorization and X-Requested-With. */
  allowedHeaders?: ReadonlyArray<string>;
  /** Response headers a page may read, besides those it always can. */
  exposedHeaders?: ReadonlyArray<string>;
  /** Seconds a browser keeps a preflight's answer. Defaults to 600; `0` keeps none. */
  maxAge?: number;
}

const NAMES = ["origin", "credentials", "methods", "allowedHeaders", "exposedHeaders", "maxAge"];
const ALLOW_ORIGIN = "access-control-allow-origin";
const EXAMPLE = '"https://app.example.com"';
const METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"];
const ALLOWED_HEADERS = ["Content-Type", "Authorization", "X-Requested-With"];

/** The origin as a browser sends it, or `undefined` when no browser would send this. */
function originOf(value: unknown): string | undefined {
  try {
    const { protocol, host } = new URL(value as string);
    if (host && !host.includes("*")) return `${protocol}//${host}`;
  } catch {
    // Not a URL.
  }
  return undefined;
}

/**
 * Let pages of other origins call the application from a browser, and answer
 * the browser's preflight requests. List it in `createApp(..., { middleware })`,
 * not on a route: a preflight matches no route.
 *
 * `origin` is required: `"*"` lets any site read the answers, without cookies.
 * To let the browser send cookies, name the origins.
 *
 * @example
 * ```typescript
 * createApp([AppModule], {
 *   middleware: [cors({ origin: "https://app.example.com", credentials: true })],
 * });
 * ```
 * @throws FrameworkError EXP4006 when an option is not valid.
 * @public API
 */
export function cors(options: CorsOptions): Middleware {
  // `cors()`, in code that is not type-checked: the check of `origin` answers it.
  options ??= {} as CorsOptions;
  checkOptions("cors", options, NAMES);
  const { origin, credentials = false, maxAge = 600 } = options;
  const any = origin === "*";
  const origins = typeof origin === "string" ? [origin] : origin;

  // Not given, or from an environment variable that is not set: never "*".
  if (typeof origins !== "function" && !(Array.isArray(origins) && origins.length > 0)) {
    throw optionError(
      "cors",
      "origin",
      origin,
      `Name the origins, e.g. origin: ${EXAMPLE}, or "*" for any site, without credentials.`,
    );
  }
  for (const [index, item] of any || typeof origins === "function" ? [] : origins.entries()) {
    const meant = originOf(item);
    if (meant !== item) {
      throw optionError(
        "cors",
        "origin",
        item,
        meant
          ? `Write "${meant}", as browsers send it.`
          : `Write a scheme and a host, e.g. ${EXAMPLE}. For a pattern, pass a function.`,
        undefined,
        Array.isArray(origin) ? index : undefined,
      );
    }
  }
  if (typeof credentials !== "boolean" || (credentials && any)) {
    throw optionError(
      "cors",
      "credentials",
      credentials,
      `Use true or false, and with true name the origins: origin: ${EXAMPLE}.`,
      "with any origin allowed, every site could act as the signed-in user.",
    );
  }
  if (!Number.isInteger(maxAge) || maxAge < 0) {
    throw optionError("cors", "maxAge", maxAge, "Give whole seconds, 0 or more.");
  }
  const list = (
    name: "methods" | "allowedHeaders" | "exposedHeaders",
    standard: ReadonlyArray<string>,
  ): string => {
    const items = options[name] ?? standard;
    // Browsers take "*" for a name when credentials are sent.
    if (
      !Array.isArray(items) ||
      items.some((item) => !/^[\w!#$%&'*+.^`|~-]+$/.test(item) || (credentials && item === "*"))
    ) {
      const fix = `Give an array of names${credentials ? ', without "*"' : ""}.`;
      throw optionError("cors", name, items, fix);
    }
    return items.join(", ");
  };

  const vary = any ? undefined : "Origin";
  const shared: Record<string, string> = credentials
    ? { "access-control-allow-credentials": "true" }
    : {};
  const preflight: Record<string, string> = {
    ...shared,
    "access-control-allow-methods": list("methods", METHODS).toUpperCase(),
    "access-control-allow-headers": list("allowedHeaders", ALLOWED_HEADERS),
    "access-control-max-age": `${maxAge}`,
    ...(vary && { vary }),
  };
  const exposed = list("exposedHeaders", []);
  if (exposed) shared["access-control-expose-headers"] = exposed;
  const writerFor = (allowed: string): HeaderWriter =>
    headerWriter({ [ALLOW_ORIGIN]: allowed, ...shared }, vary, ALLOW_ORIGIN);

  // One origin gets the same headers whoever asks, so the request's own
  // origin is not even read: the browser compares the two.
  const only = typeof origins !== "function" && origins.length === 1 ? origins[0] : undefined;
  const writers = new Map(
    typeof origins === "function" ? [] : origins.map((item) => [item, writerFor(item)]),
  );
  const refused = headerWriter({}, vary);

  return function cors(request, _ctx, next) {
    const asked = only ?? request.headers.get("origin");
    const allowed =
      asked !== null &&
      (typeof origins === "function" ? origins(asked) === true : writers.has(asked));
    if (request.method === "OPTIONS" && request.headers.has("access-control-request-method")) {
      return new Response(null, {
        status: 204,
        headers: allowed ? { [ALLOW_ORIGIN]: asked, ...preflight } : { vary: "Origin" },
      });
    }
    return next().then(allowed ? (writers.get(asked) ?? writerFor(asked)) : refused);
  };
}
