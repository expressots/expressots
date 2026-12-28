/**
 * An application as data: the records both styles produce, and the only
 * thing `createApp()` and the tools read.
 */

import type { Middleware } from "@expressots/micro";
import type { Guard, GuardInput, Principal } from "./auth.js";
import type { InterceptorInput } from "./interceptors.js";
import type { Class, EventClass, Token } from "./tokens.js";

/**
 * Any Standard Schema library's schema: zod, valibot, arktype and others.
 * See https://standardschema.dev.
 * @public API
 */
export interface StandardSchema<Output = unknown> {
  readonly "~standard": {
    readonly version: 1;
    readonly vendor: string;
    readonly validate: (
      value: unknown,
    ) => StandardResult<Output> | Promise<StandardResult<Output>>;
    readonly types?: { readonly input: unknown; readonly output: Output };
    /** Standard JSON Schema, where the library has it: read by `jsonSchemaOf()`. */
    readonly jsonSchema?: {
      input(options: {
        target: "draft-2020-12";
        libraryOptions?: Record<string, unknown>;
      }): Record<string, unknown>;
    };
  };
}

/** One problem a schema found. */
export interface StandardIssue {
  readonly message: string;
  readonly path?: ReadonlyArray<PropertyKey | { readonly key: PropertyKey }>;
}

/** What a schema's `validate` returns. */
export type StandardResult<Output> =
  | { readonly value: Output; readonly issues?: undefined }
  | { readonly issues: ReadonlyArray<StandardIssue> };

type Output<S, Otherwise> = S extends StandardSchema<infer O> ? O : Otherwise;

/** @public API */
export type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/**
 * How long one instance of a provider lives: the application (the
 * default), one request, or each time it is injected.
 * @public API
 */
export type Scope = "application" | "request" | "transient";

/**
 * A route's options. A schema checks a part of the request before the
 * handler runs, and types it.
 * @public API
 */
export interface RouteOptions {
  /**
   * Checks the parsed body: JSON, a form, multipart or text. A body of any
   * other content type, or of none, is raw bytes, and the schema is given
   * `null` in their place, which an object's schema refuses with 400. A route
   * that wants raw bytes has no body schema and reads `body`.
   */
  body?: StandardSchema;
  params?: StandardSchema;
  query?: StandardSchema;
  /** Checks the headers, as a plain object with lower-case names. */
  headers?: StandardSchema;
  /**
   * The status of whatever the handler returns, but a `Response`, which has
   * its own. Left out, it is 200, or 204 when the handler returns nothing.
   * With 204, 205 or 304 the response has no body, and a value is dropped.
   */
  status?: number;
  /**
   * The largest body this route reads, in bytes, in place of the
   * application's: larger, as for an upload, or smaller. A body over it is
   * answered with 413. It is held in memory whole.
   */
  maxBodySize?: number;
  /** micro middleware for this route alone, run before the handler. */
  middleware?: ReadonlyArray<Middleware>;
  /**
   * Who may call the route: run before the schemas, after the
   * application's and the controller's guards. With guards here, the
   * handler's `principal` is typed and never undefined.
   */
  guards?: ReadonlyArray<GuardInput>;
  /** Run around the handler, after the application's and the controller's. */
  interceptors?: ReadonlyArray<InterceptorInput>;
  /** Open to every caller: the application's guards do not apply. Listed by `describe()`. */
  public?: boolean;
}

/** The names in `O` that no route option has. Each member of a union is looked at. */
type UnknownNames<O> = O extends unknown
  ? Exclude<keyof O, keyof RouteOptions>
  : never;

/**
 * What a route's options have to be, for the options `O` as they were
 * written: {@link RouteOptions}, and nothing else. A misspelled name in a
 * literal is reported where it stands ("Did you mean to write 'guards'?").
 * The compiler does not look for that in options kept in a const, so they
 * are asked for a property they do not have, whose type is the name. The
 * options that are right keep their types, so the handler is no second error.
 */
export type KnownRouteOptions<O> = RouteOptions &
  Pick<O, keyof O & keyof RouteOptions> & {
    [
      K in "unknown option" as [UnknownNames<O>] extends [never] ? never : K
    ]: UnknownNames<O>;
  };

/** What the compiler shows where a handler returns an error. */
type ReturnedError =
  "This handler returns an error, which is sent as a normal answer. Throw it: throw new AppError(message, status).";

/**
 * `"error"` for each of a handler's results that is an error, `"value"` for the
 * rest. A DTO with a name and a message has not every key of an error, so it is
 * a value. So is a result of type `any`, of which nothing is known.
 */
type KindOf<R> = 0 extends 1 & R
  ? "value"
  : R extends Error
    ? keyof Error extends keyof R
      ? "error"
      : "value"
    : "value";

/**
 * `unknown` when a handler's result `R` is an error or may be one, else
 * `never`. An overload that intersects a parameter with it takes only such a
 * handler. A result that is an open type parameter, as in a generic base
 * controller, leaves this undecided: it fits nothing, so the next overload
 * takes the handler.
 */
export type IfReturnsError<R> =
  "error" extends KindOf<Awaited<R>> ? unknown : never;

/**
 * What that overload gives. It is `T` for any other handler: where no overload
 * fits, for a misspelled option say, the compiler goes on with the first one's.
 * The `void` is for the message: a literal alone is shown as `string`.
 */
export type Refused<R, T> =
  "error" extends KindOf<Awaited<R>> ? ReturnedError | void : T;

/** The caller's details a guard declares: `T` of `Guard<T>`, given as a value or a class. */
type DetailsOf<G> =
  G extends Guard<infer T> ? T : G extends Class<Guard<infer T>> ? T : never;

/**
 * The details every guard of a route declares, intersected guard by guard,
 * so an untyped guard (`unknown`) beside `RequireAuth<Account>()` leaves
 * `Account`. Distributed over the guards before their types can collapse.
 */
type DetailsOfAll<G> = (
  G extends unknown ? (value: DetailsOf<G>) => void : never
) extends (value: infer I) => void
  ? I
  : never;

/**
 * The principal a route's handler gets: typed by the route's guards, and
 * `Principal | undefined` with no guards.
 */
type PrincipalFor<O> = O extends { guards: ReadonlyArray<infer G> }
  ? Principal<DetailsOfAll<G>>
  : Principal | undefined;

/**
 * What a route's handler receives: each part typed by the route's schema,
 * or left as the request gave it.
 * @public API
 */
export interface Input<O extends RouteOptions = RouteOptions, Env = unknown> {
  body: Output<O["body"], unknown>;
  params: Output<O["params"], Record<string, string>>;
  query: Output<O["query"], Record<string, string | Array<string>>>;
  /** The headers, names in lower case: read only if the handler asks. */
  headers: Output<O["headers"], Record<string, string>>;
  /** The cookies, by name: read only if the handler asks. */
  readonly cookies: Record<string, string>;
  request: Request;
  /** The runtime's bindings: a Worker's `env`. `undefined` where there are none. */
  env: Env;
  /**
   * The authenticated caller. Typed and always present on a route with
   * guards in its options; elsewhere `undefined` unless the application's
   * or the controller's guards authenticated the request.
   */
  principal: PrincipalFor<O>;
}

/**
 * Where something was written, when it could be told.
 * @public API
 */
export interface SourceLocation {
  readonly file: string;
  readonly line: number;
}

/**
 * One route, as the application holds it.
 * @public API
 */
export interface RouteRecord {
  /** The handler's name: "get", "create". */
  readonly name: string;
  readonly method: Method;
  /** As written, under the controller's prefix. */
  readonly path: string;
  readonly options: RouteOptions;
  /** Run the handler on the controller's instance. */
  readonly call: (instance: unknown, input: Input) => unknown;
}

/**
 * How a provider is made.
 * @public API
 */
export type ProviderRecord =
  | { readonly token: Token; readonly useClass: Class; readonly scope: Scope }
  | {
      readonly token: Token;
      readonly useValue: unknown;
      readonly scope: "application";
    }
  | {
      readonly token: Token;
      readonly useFactory: () => unknown;
      readonly scope: Scope;
    };

/**
 * A controller, as the application holds it. Both styles produce this.
 * @public API
 */
export interface ControllerRecord {
  readonly name: string;
  readonly prefix: string;
  /** Guards for every route of the controller, after the application's. */
  readonly guards?: ReadonlyArray<GuardInput>;
  /** Interceptors around every handler of the controller, inside the application's. */
  readonly interceptors?: ReadonlyArray<InterceptorInput>;
  /** How the container creates the instance its routes run on. */
  readonly provider: ProviderRecord;
  readonly routes: ReadonlyArray<RouteRecord>;
  /**
   * Refuse a misspelled option of the controller: `createApp()` calls it.
   * @internal
   */
  readonly check?: () => void;
  readonly source?: SourceLocation;
}

/**
 * A module: what it serves, what it provides, and what it brings in.
 * @public API
 */
export interface ModuleRecord {
  readonly name: string;
  readonly controllers: ReadonlyArray<ControllerRecord>;
  readonly providers: ReadonlyArray<ProviderRecord>;
  readonly imports: ReadonlyArray<ModuleRecord>;
  /** Data-style event listeners, made with `on()`. */
  readonly listeners?: ReadonlyArray<ListenerRecord>;
  readonly source?: SourceLocation;
}

/**
 * A provider as a module lists it: a class, or one of the object forms.
 * @public API
 */
export type ProviderInput =
  | Class
  | { readonly provide: Token; readonly useValue: unknown }
  | {
      readonly provide: Token;
      readonly useClass: Class;
      readonly scope?: Scope;
    }
  | {
      readonly provide: Token;
      readonly useFactory: () => unknown;
      readonly scope?: Scope;
    };

/**
 * An event listener: an event class, and what runs when one is emitted.
 * `@onEvent` records one per class; `on()` builds one as data.
 * @public API
 */
export interface ListenerRecord {
  readonly event: EventClass;
  readonly name: string;
  readonly priority: number;
  /** For a class marked `@onEvent`: the provider whose instance handles it. */
  readonly provider?: Token;
  /** Run the listener: on the provider's instance, or with its dependencies. */
  readonly call: (target: unknown, event: unknown) => unknown;
  /** A data-style listener's dependencies, made as a factory provider. */
  readonly deps?: ProviderRecord;
}
