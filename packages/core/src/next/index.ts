/**
 * `@expressots/core/next`: the v5 API, as a preview in 4.6. An application
 * is data; standard decorators record it; `createApp()` reads it.
 */

export {
  createApp,
  type App,
  type AppDescription,
  type CreateAppOptions,
} from "./app.js";
export { inject, type InjectOptions } from "./container.js";
export {
  controller,
  type ControllerSpec,
  type RouteBuilders,
  type RouteDeclaration,
} from "./controller.js";
export {
  Controller,
  Delete,
  Get,
  Injectable,
  Module,
  Patch,
  Post,
  Put,
  type ControllerOptions,
  type InjectableOptions,
  type RouteDecorator,
} from "./decorators.js";
export type {
  ControllerRecord,
  Input,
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
export { module, type ModuleSpec } from "./registry.js";
export { token, type Class, type Token, type TypedToken } from "./tokens.js";
export { HttpError } from "@expressots/micro";
