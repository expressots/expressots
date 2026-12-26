/**
 * Authentication and guards. An authenticator says who is calling, once per
 * request and only on a guarded route; guards decide whether that caller
 * may go on. The principal is plain data, so nothing on it can be checked
 * by mistake without `await`.
 */

import { adopt } from "@expressots/micro";
import { fail } from "./option-names.js";
import type { Class } from "./tokens.js";

/**
 * Who is calling, as an authenticator finds it.
 * @public API
 */
export interface Identity<T = unknown> {
  readonly details: T;
  /** An array of names. Anything else counts as no roles. */
  readonly roles?: ReadonlyArray<string>;
}

/**
 * The authenticated caller of a guarded route.
 * @public API
 */
export interface Principal<T = unknown> {
  readonly details: T;
  readonly roles: ReadonlyArray<string>;
  /** Whether the caller holds the role, as v4's `isInRole`; at once, with no promise. */
  isInRole(role: string): boolean;
}

/**
 * Says who is calling. Named in `createApp(..., { authenticate })`; the
 * container creates it, so it can `inject()`.
 *
 * @example
 * ```typescript
 * @provideSingleton()
 * export class KeyAuth implements Authenticator<User> {
 *   private readonly users = inject(UserRepository);
 *
 *   async authenticate(request: Request) {
 *     const user = await this.users.byKey(request.headers.get("x-api-key"));
 *     return user && { details: user, roles: user.roles };
 *   }
 * }
 * ```
 * @public API
 */
export interface Authenticator<T = unknown> {
  /**
   * The caller, or `undefined` for an anonymous or invalid request. Throw an
   * `AppError` to answer with it; anything else thrown is a 500, so an
   * outage is never taken for a logged-out caller. A result with a `then` is
   * awaited, whichever library's promise it is; one that is no object, such
   * as `true`, is no caller. An object without `details` is a 500 (EXP4016),
   * and so is an error that is returned: throw it.
   */
  authenticate(
    request: Request,
    env: unknown,
  ): Identity<T> | undefined | PromiseLike<Identity<T> | undefined>;
  /** The scheme a 401 names in `WWW-Authenticate`. Defaults to `"Bearer"`. */
  readonly scheme?: string;
}

/**
 * What a guard is given.
 * @public API
 */
export interface GuardContext<T = unknown> {
  readonly request: Request;
  readonly params: Record<string, string>;
  readonly query: Record<string, string | Array<string>>;
  readonly env: unknown;
  /** The caller, or `undefined` when the request is anonymous. */
  readonly principal: Principal<T> | undefined;
}

/**
 * Decides whether a request goes on. `false` refuses it: with 401 when
 * there is no caller, with 403 when there is. A check may also throw an
 * `AppError` to answer with it.
 * @public API
 */
export interface Guard<T = unknown> {
  readonly name: string;
  /**
   * Exactly `true`, or a promise of it, lets the request through. Anything
   * else refuses it as `false` does, an object such as v4's `GuardResult` too.
   */
  check(context: GuardContext<T>): boolean | PromiseLike<boolean>;
}

/**
 * A guard as a route lists it: a value, or a provider class with a
 * `check` method that the container creates.
 * @public API
 */
export type GuardInput<T = unknown> = Guard<T> | Class<Guard<T>>;

/**
 * The principal: one small object per guarded request, read-only in its
 * type. The identity's roles are used as they are, not copied.
 */
export class CallerPrincipal<T> implements Principal<T> {
  // `declare`: the constructor sets both, so each is written once per request.
  declare readonly details: T;
  declare readonly roles: ReadonlyArray<string>;
  constructor(identity: Identity<T>) {
    this.details = identity.details;
    // Searching a string for a role would find it inside a longer one.
    this.roles = Array.isArray(identity.roles) ? identity.roles : NO_ROLES;
  }
  isInRole(role: string): boolean {
    return this.roles.includes(role);
  }
}

const NO_ROLES: ReadonlyArray<string> = Object.freeze([]);

const authenticated: Guard = /* @__PURE__ */ Object.freeze({
  name: "requireAuth",
  check: (context: GuardContext) => context.principal !== undefined,
});

/**
 * Any authenticated caller. Types the route's principal as `Principal<T>`.
 * Always the same guard, so a route that repeats the application's to type
 * its principal runs it once.
 * @public API
 */
export function requireAuth<T = unknown>(): Guard<T> {
  return authenticated as Guard<T>;
}

/**
 * A caller holding at least one of the roles, as v4's `RequireRoles`.
 * @public API
 */
export function requireRoles<T = unknown>(
  ...roles: ReadonlyArray<string>
): Guard<T> {
  // Also where it stands in a list of guards without being called.
  if (!roles.length || roles.some((role) => typeof role !== "string"))
    throw fail("EXP4006", "requireRoles()", "was given no role name", [
      "nobody has such a role.",
      'Write requireRoles("admin", "editor"), each name a text of its own.',
    ]);
  return {
    name: `requireRoles(${roles.join(", ")})`,
    check: (context) =>
      context.principal !== undefined &&
      roles.some((role) => context.principal!.isInRole(role)),
  };
}

/**
 * A route's roles, declared once, so a misspelled role does not compile.
 *
 * @example
 * ```typescript
 * export const Roles = defineRoles(["admin", "editor"] as const);
 * @DELETE("/:id", { guards: [Roles.require("admin")] })
 * ```
 * @public API
 */
export function defineRoles<const R extends string>(
  roles: ReadonlyArray<R>,
): {
  readonly names: ReadonlyArray<R>;
  require<T = unknown>(...wanted: ReadonlyArray<R>): Guard<T>;
} {
  const names = Object.freeze([...roles]);
  return Object.freeze({
    names,
    require: <T = unknown>(...wanted: ReadonlyArray<R>): Guard<T> => {
      const guard = requireRoles<T>(...wanted);
      const unknown = wanted.find((role) => !names.includes(role));
      if (unknown !== undefined)
        throw fail("EXP4006", "defineRoles()", `has no role "${unknown}"`, [
          "nobody would have it.",
          `Add it to defineRoles([...]), or use one of ${names.join(", ")}.`,
        ]);
      return guard;
    },
  });
}

/** Whether every guard lets the request through: the first refusal settles it. */
async function every<T>(
  guards: ReadonlyArray<Guard<T>>,
  context: GuardContext<T>,
): Promise<boolean> {
  for (const guard of guards)
    if ((await adopt(guard.check(context))) !== true) return false;
  return true;
}

/** Whether some guard lets the request through: the first that does settles it. */
async function some<T>(
  guards: ReadonlyArray<Guard<T>>,
  context: GuardContext<T>,
): Promise<boolean> {
  for (const guard of guards)
    if ((await adopt(guard.check(context))) === true) return true;
  return false;
}

/**
 * A guard that lets a request through when all of the guards do, as v4's
 * `combineGuards`. A route's own list already needs all of them: this is
 * for a guard made of others, as one entry of `anyGuards`. Without guards
 * it refuses everybody, as `anyGuards` does.
 * @public API
 */
export function combineGuards<T = unknown>(
  ...guards: ReadonlyArray<Guard<T>>
): Guard<T> {
  checkGuards("combineGuards()", guards);
  return {
    name: `combineGuards(${guards.map((guard) => guard.name).join(", ")})`,
    check: (context) => guards.length > 0 && every(guards, context),
  };
}

/**
 * A guard that lets a request through when any of the guards does.
 * @public API
 */
export function anyGuards<T = unknown>(
  ...guards: ReadonlyArray<Guard<T>>
): Guard<T> {
  // With none, it would let nobody through.
  checkGuards("anyGuards()", guards.length ? guards : [undefined]);
  return {
    name: `anyGuards(${guards.map((guard) => guard.name).join(", ")})`,
    check: (context) => some(guards, context),
  };
}

/** Refuse what cannot be asked, when guards are joined. */
function checkGuards(who: string, guards: ReadonlyArray<unknown>): void {
  if (guards.some((guard) => typeof (guard as Guard)?.check !== "function"))
    throw fail("EXP4006", who, "was given what is no guard", [
      "it asks the check() of each.",
      `Write ${who.slice(0, -1)}requireAuth(), new OwnGuard()): objects, not a list or a class.`,
    ]);
}
