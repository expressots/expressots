import { interfaces } from "@expressots/core";
import { setupAuthorization, type AuthorizationConfig } from "@expressots/core";
import { ScopeExtractor } from "./scope-extractor.js";
import { GuardContextFactory } from "./guard-context-factory.js";
import { GuardMiddleware } from "./guard-middleware.js";
import { TYPE } from "./constants.js";
import type { AuthProvider } from "./interfaces.js";
import type { IMiddleware } from "@expressots/core";

/**
 * Express-specific authorization setup
 * Automatically registers all adapter-specific services and middleware
 *
 * @param container - DI container
 * @param config - Authorization configuration. Its option is deprecated: pass `{}`
 * @param _middleware - Not used. Pass `this.Middleware`, or `undefined`, in front of `authProvider`
 * @param authProvider - Optional AuthProvider class (if not already bound)
 *
 * @example
 * ```typescript
 * export class App extends AppExpress {
 *   async configureServices(): Promise<void> {
 *     setupAuthorizationForExpress(
 *       this.config.Container,
 *       {},
 *       this.Middleware,
 *     );
 *   }
 * }
 * ```
 */
export function setupAuthorizationForExpress(
  container: interfaces.Container,
  config: AuthorizationConfig = {},
  _middleware?: IMiddleware,
  authProvider?: new () => AuthProvider,
): void {
  // Setup core authorization system
  setupAuthorization(container, config);

  // Register adapter-specific services
  if (!container.isBound("IScopeExtractor")) {
    container.bind("IScopeExtractor").to(ScopeExtractor).inSingletonScope();
  }

  if (!container.isBound(GuardContextFactory)) {
    container.bind(GuardContextFactory).toSelf().inSingletonScope();
  }

  if (!container.isBound(GuardMiddleware)) {
    container.bind(GuardMiddleware).toSelf().inSingletonScope();
  }

  // Bind AuthProvider if provided and not already bound
  if (authProvider && !container.isBound(TYPE.AuthProvider)) {
    container.bind<AuthProvider>(TYPE.AuthProvider).to(authProvider).inSingletonScope();
  }
}
