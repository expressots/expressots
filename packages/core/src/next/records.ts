/**
 * An application as data: the records both styles produce, and the only
 * thing `createApp()` and the tools read.
 */

import type { Middleware } from "@expressots/micro";
import type { Class, Token } from "./tokens.js";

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
  body?: StandardSchema;
  params?: StandardSchema;
  query?: StandardSchema;
  /** The status of a value the handler returns. Defaults to 200. */
  status?: number;
  /** micro middleware for this route alone, run before the handler. */
  middleware?: ReadonlyArray<Middleware>;
}

/**
 * What a route's handler receives: each part typed by the route's schema,
 * or left as the request gave it.
 * @public API
 */
export interface Input<O extends RouteOptions = RouteOptions, Env = unknown> {
  body: Output<O["body"], unknown>;
  params: Output<O["params"], Record<string, string>>;
  query: Output<O["query"], Record<string, string | Array<string>>>;
  request: Request;
  /** The runtime's bindings: a Worker's `env`. `undefined` where there are none. */
  env: Env;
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
  | { readonly token: Token; readonly useValue: unknown }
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
  /** How the container creates the instance its routes run on. */
  readonly provider: ProviderRecord;
  readonly routes: ReadonlyArray<RouteRecord>;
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
