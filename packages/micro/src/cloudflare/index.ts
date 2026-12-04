/**
 * Typed Cloudflare bindings for a micro application.
 *
 * A Worker receives its bindings (KV namespaces, D1 databases, R2 buckets,
 * Queue producers) on the `env` passed to every request, which handlers get
 * as `ctx.env`. Binding tokens decouple a route from the binding's name and
 * keep its type:
 *
 * ```ts
 * interface Env { SETTINGS: KVNamespace }
 *
 * const bindings = cloudflareBindings<Env>();
 * const Settings = bindings.kv("SETTINGS");
 *
 * const app = micro<Env>();
 * app.get("/theme", async (request, ctx) => ({
 *   theme: await servicesOf(ctx.env).get(Settings).get("theme"),
 * }));
 *
 * export default { fetch: app.handler };
 * ```
 *
 * Tokens hold only a binding's name and kind, so they are safe at module
 * scope. Values are resolved from the env of the request being answered and
 * never cached, since module-scope state on Workers outlives a request.
 *
 * The same API as `cloudflareBindings()` and `req.services` in
 * `@expressots/adapter-express`, for applications built on this runtime.
 */

export type CloudflareBindingKind = "kv" | "d1" | "r2" | "queue";

const TOKEN_BRAND: unique symbol = Symbol.for("@expressots/micro/cloudflare-binding-token");

/**
 * Methods that identify each binding kind, taken from Cloudflare's runtime
 * interfaces. A value counts as a KV namespace because it has
 * `getWithMetadata`, not because of its declared type. A value matching more
 * than one kind matches none, so an explicit `Env` gives exact key checking.
 */
interface KindSignatures {
  kv: "getWithMetadata";
  d1: "prepare" | "batch" | "exec";
  r2: "head" | "createMultipartUpload";
  queue: "send" | "sendBatch";
}

type HasMethods<T, M extends PropertyKey> = [M] extends [keyof T]
  ? T[M] extends (...args: Array<never>) => unknown
    ? true
    : false
  : false;

type KindsOf<T> = {
  [K in CloudflareBindingKind]: HasMethods<T, KindSignatures[K]> extends true ? K : never;
}[CloudflareBindingKind];

// The kind is read without `undefined`, so an optional binding
// (`CACHE?: KVNamespace`) is accepted under strictNullChecks; its token's
// value type keeps the `undefined`.
type KeysOfKind<TEnv, K extends CloudflareBindingKind> = {
  [P in keyof TEnv]-?: [KindsOf<NonNullable<TEnv[P]>>] extends [K]
    ? [K] extends [KindsOf<NonNullable<TEnv[P]>>]
      ? P
      : never
    : never;
}[keyof TEnv] &
  string;

/**
 * Binding names accepted for a kind: with an explicit `Env`, the keys whose
 * value is of that kind; with a string-keyed env, any name.
 * @public API
 */
export type CloudflareBindingName<TEnv, K extends CloudflareBindingKind> = string extends keyof TEnv
  ? string
  : KeysOfKind<TEnv, K>;

type ValueOf<TEnv, Name extends string> = Name extends keyof TEnv ? TEnv[Name] : unknown;

/**
 * A reference to one Worker binding, carrying its value type.
 * @public API
 */
export interface CloudflareBindingToken<T> {
  readonly [TOKEN_BRAND]: true;
  readonly kind: CloudflareBindingKind;
  readonly name: string;
  /** Carries the type only; never assigned. */
  readonly __value?: T;
}

/**
 * Binding values of one request's env. Create with {@link servicesOf}.
 * @public API
 */
export interface CloudflareServices {
  /** The binding's value. Throws {@link CloudflareBindingNotFoundError} when the env has none. */
  get<T>(token: CloudflareBindingToken<T>): T;
  /** Whether the env carries the binding. */
  has(token: CloudflareBindingToken<unknown>): boolean;
}

/**
 * Token factories for one `Env` shape. Create with {@link cloudflareBindings}.
 * @public API
 */
export interface CloudflareBindings<TEnv extends object> {
  kv<Name extends CloudflareBindingName<TEnv, "kv">>(
    name: Name,
  ): CloudflareBindingToken<ValueOf<TEnv, Name>>;
  d1<Name extends CloudflareBindingName<TEnv, "d1">>(
    name: Name,
  ): CloudflareBindingToken<ValueOf<TEnv, Name>>;
  r2<Name extends CloudflareBindingName<TEnv, "r2">>(
    name: Name,
  ): CloudflareBindingToken<ValueOf<TEnv, Name>>;
  queue<Name extends CloudflareBindingName<TEnv, "queue">>(
    name: Name,
  ): CloudflareBindingToken<ValueOf<TEnv, Name>>;
}

/**
 * Thrown when the env has no binding under a token's name: usually a
 * binding renamed in `wrangler.toml`, or not declared for this environment.
 * @public API
 */
export class CloudflareBindingNotFoundError extends Error {
  readonly code = "EXPRESSOTS_CLOUDFLARE_BINDING_NOT_FOUND";
  readonly bindingName: string;
  readonly bindingKind: CloudflareBindingKind;

  constructor(token: CloudflareBindingToken<unknown>) {
    super(
      `Cloudflare ${token.kind} binding "${token.name}" is not present in this Worker's environment. ` +
        `Declare it in wrangler.toml under the matching section.`,
    );
    this.name = "CloudflareBindingNotFoundError";
    this.bindingName = token.name;
    this.bindingKind = token.kind;
  }
}

// One cache per kind: a name can be a KV namespace in one application and a
// queue in another, and tokens compare by identity.
const tokenCache: Record<CloudflareBindingKind, Map<string, CloudflareBindingToken<unknown>>> = {
  kv: new Map(),
  d1: new Map(),
  r2: new Map(),
  queue: new Map(),
};

function token<T>(kind: CloudflareBindingKind, name: string): CloudflareBindingToken<T> {
  if (typeof name !== "string" || name.length === 0) {
    throw new TypeError(`Cloudflare ${kind} binding name must be a non-empty string`);
  }
  const cache = tokenCache[kind];
  const existing = cache.get(name);
  if (existing) return existing as CloudflareBindingToken<T>;
  const created: CloudflareBindingToken<T> = Object.freeze({
    [TOKEN_BRAND]: true as const,
    kind,
    name,
  });
  cache.set(name, created);
  return created;
}

/**
 * Only the instance `cloudflareBindings()` minted for a kind and name is a
 * token: a structural copy or a hand-built object is rejected.
 */
function isBindingToken(value: unknown): value is CloudflareBindingToken<unknown> {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<CloudflareBindingToken<unknown>>;
  if (candidate[TOKEN_BRAND] !== true || typeof candidate.name !== "string") return false;
  if (!Object.prototype.hasOwnProperty.call(tokenCache, candidate.kind as string)) return false;
  return tokenCache[candidate.kind as CloudflareBindingKind].get(candidate.name) === value;
}

/**
 * Create token factories for an `Env` shape. Tokens are memoized by kind and
 * name, so every call returns the same frozen tokens.
 * @public API
 */
export function cloudflareBindings<
  TEnv extends object = Record<string, unknown>,
>(): CloudflareBindings<TEnv> {
  return {
    kv: (name) => token("kv", name),
    d1: (name) => token("d1", name),
    r2: (name) => token("r2", name),
    queue: (name) => token("queue", name),
  };
}

/**
 * The binding values of one request's env, usually `ctx.env`.
 *
 * Only own properties of the env are bindings: workerd hands the Worker a
 * plain object, so an inherited name such as `toString` is never one.
 * @public API
 */
export function servicesOf(env: object | undefined): CloudflareServices {
  const resolve = (candidate: unknown): { found: boolean; value: unknown } => {
    if (!isBindingToken(candidate)) {
      throw new TypeError(
        "servicesOf(env).get() expects a token created by cloudflareBindings(); " +
          "pass the token, not the binding name",
      );
    }
    if (!env || !Object.prototype.hasOwnProperty.call(env, candidate.name)) {
      return { found: false, value: undefined };
    }
    const value = (env as Record<string, unknown>)[candidate.name];
    return { found: value !== undefined, value };
  };

  return {
    get<T>(candidate: CloudflareBindingToken<T>): T {
      const { found, value } = resolve(candidate);
      if (!found) throw new CloudflareBindingNotFoundError(candidate);
      return value as T;
    },
    has(candidate): boolean {
      return resolve(candidate).found;
    },
  };
}
