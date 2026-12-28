/**
 * `@expressots/core/next`: the v5 API, the same module as the root. An
 * application is data; standard decorators record it; `createApp()` reads it.
 */

export {
  createApp,
  type App,
  type AppDescription,
  type CreateAppOptions,
} from "./app.js";
export {
  anyGuards,
  combineGuards,
  defineRoles,
  requireAuth,
  requireRoles,
  type Authenticator,
  type Guard,
  type GuardContext,
  type GuardInput,
  type Identity,
  type Principal,
} from "./auth.js";
export { inject, type InjectOptions } from "./container.js";
export {
  EventEmitter,
  on,
  onEvent,
  type EmitOptions,
  type EventHandler,
  type OnEventOptions,
} from "./events.js";
export type {
  Interceptor,
  InterceptorContext,
  InterceptorInput,
} from "./interceptors.js";
export {
  jsonSchemaOf,
  type JsonSchema,
  type SchemaConverter,
} from "./json-schema.js";
export {
  defineController,
  type ControllerSpec,
  type RouteBuilders,
  type RouteDeclaration,
} from "./controller.js";
export {
  DELETE,
  GET,
  PATCH,
  POST,
  PUT,
  controller,
  provide,
  provideSingleton,
  provideTransient,
  type ControllerOptions,
  type RouteDecorator,
} from "./decorators.js";
export { cookie, type CookieOptions } from "./cookie.js";
export { defineEnv } from "./env.js";
export { AppError, StatusCode } from "./errors.js";
export { FrameworkError } from "../diagnostics/framework-error.js";
export { errorTypeUriForStatus } from "../error/error-type.js";
/**
 * What a package built on this entry logs with, and where `ctx` holds the
 * application's environment, so an application's log has one format. Not for
 * applications.
 * @internal
 */
export { ENVIRONMENT, log } from "@expressots/micro";
export type { Bootstrap, Shutdown } from "./lifecycle.js";
export type {
  ControllerRecord,
  Input,
  ListenerRecord,
  Method,
  ModuleRecord,
  ProviderInput,
  ProviderRecord,
  RouteOptions,
  RouteRecord,
  Scope,
  SourceLocation,
  StandardIssue,
  StandardResult,
  StandardSchema,
} from "./records.js";
export {
  combineModules,
  createModule,
  type ModuleEntry,
  type ModuleOptions,
} from "./registry.js";
export {
  token,
  type Class,
  type EventClass,
  type Token,
  type TypedToken,
} from "./tokens.js";
