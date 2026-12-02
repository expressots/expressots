import type { FrameworkErrorCode } from "./error-codes.js";

/**
 * The parts of a framework error message that follow its first line.
 * @public API
 */
export interface FrameworkErrorDetails {
  /** Where the failure was triggered, e.g. the class that asked. */
  requestedBy?: string;
  /** The path of dependencies that led here, outermost first. */
  dependencyChain?: Array<string>;
  /** Why this happens, when the first line alone does not say. */
  why?: string;
  /** What to change to make it work. */
  fix?: string;
}

/**
 * Build a framework error message.
 *
 * The first line is the summary on its own, so text that was matched
 * before the details existed still matches. Each detail follows on its own
 * indented, labelled line, and the code comes last:
 *
 * ```text
 * No matching bindings found for serviceIdentifier: Mailer
 *   Requested by: MailController (constructor argument 0)
 *   Fix: add @provide(Mailer) to the Mailer class.
 *   Code: EXP1001
 * ```
 *
 * @param summary - First line of the message.
 * @param code - Code from the catalogue.
 * @param details - Optional detail lines.
 * @returns The complete message.
 * @public API
 */
export function formatFrameworkError(
  summary: string,
  code: FrameworkErrorCode,
  details: FrameworkErrorDetails = {},
): string {
  const lines = [summary];
  if (details.requestedBy) {
    lines.push(`  Requested by: ${details.requestedBy}`);
  }
  if (details.dependencyChain && details.dependencyChain.length > 0) {
    lines.push(`  Dependency chain: ${details.dependencyChain.join(" --> ")}`);
  }
  if (details.why) {
    lines.push(`  Why: ${details.why}`);
  }
  if (details.fix) {
    lines.push(`  Fix: ${details.fix}`);
  }
  lines.push(`  Code: ${code}`);
  return lines.join("\n");
}

/**
 * An error raised by the framework itself, carrying a stable code.
 *
 * It is an ordinary `Error`: `message` holds the full text built by
 * {@link formatFrameworkError}, and `code` identifies the failure for
 * tools and tests that should not depend on wording.
 *
 * @example
 * ```typescript
 * try {
 *   container.get(Mailer);
 * } catch (error) {
 *   if (error instanceof FrameworkError && error.code === "EXP1001") {
 *     // the dependency is not bound
 *   }
 * }
 * ```
 *
 * @public API
 */
export class FrameworkError extends Error {
  /** Code from the framework's error catalogue. */
  public readonly code: FrameworkErrorCode;
  /** The detail lines of the message, as structured data. */
  public readonly details: Readonly<FrameworkErrorDetails>;

  /**
   * @param summary - First line of the message.
   * @param code - Code from the catalogue.
   * @param details - Optional detail lines.
   */
  constructor(
    summary: string,
    code: FrameworkErrorCode,
    details: FrameworkErrorDetails = {},
  ) {
    super(formatFrameworkError(summary, code, details));
    this.name = "FrameworkError";
    this.code = code;
    this.details = details;
  }
}
