/**
 * Catalogue of framework error codes.
 *
 * A code identifies one failure the framework itself raises. The wording
 * of a message can change between releases; its code does not, so tools,
 * tests and documentation refer to the code.
 *
 * Ranges:
 * - `EXP1xxx` dependency injection
 * - `EXP2xxx` HTTP and routing
 * - `EXP3xxx` validation
 * - `EXP4xxx` configuration and boot
 *
 * A code is never reused for a different failure, and an entry is never
 * removed while a supported release can still raise it.
 *
 * @public API
 */
export const frameworkErrorCodes = {
  EXP1001: {
    title: "Dependency is not bound",
    summary:
      "A class asked the container for a dependency that nothing provides.",
  },
  EXP1002: {
    title: "Constructor parameter type is unknown",
    summary:
      "The container cannot tell what to inject into a constructor parameter.",
  },
} as const satisfies Record<string, FrameworkErrorCodeInfo>;

/**
 * What the catalogue records about one code.
 * @public API
 */
export interface FrameworkErrorCodeInfo {
  /** Short name of the failure. */
  readonly title: string;
  /** One sentence saying what went wrong. */
  readonly summary: string;
}

/**
 * A code from {@link frameworkErrorCodes}.
 * @public API
 */
export type FrameworkErrorCode = keyof typeof frameworkErrorCodes;
