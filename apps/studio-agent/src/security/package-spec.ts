/**
 * What the agent hands to the package manager as `name@version`.
 *
 * Names and versions come from the audit's answer, from an advisory and
 * from the project's files. Each is checked here before a command is built.
 */

/** As in npm's own rules for names and in semver's for versions. */
const MAX_NAME = 214;
const MAX_VERSION = 256;

/** `name` or `@scope/name`. A leading `.`, `_` or `-` is not a package's. */
const NAME =
  /^(?:@[a-z0-9_~-][a-z0-9._~-]*\/[a-z0-9_~-]|[a-z0-9~])[a-z0-9._~-]*$/i;

/** One exact version, such as `1.2.3`, `1.2.3-beta.1` or `1.2.3+build`. */
const VERSION =
  /^\d+\.\d+\.\d+(?:-[a-z0-9-]+(?:\.[a-z0-9-]+)*)?(?:\+[a-z0-9-]+(?:\.[a-z0-9-]+)*)?$/i;

/** How much of a refused value its message quotes. */
const MAX_QUOTED = 80;

function quoted(value: unknown): string {
  const text = String(value);
  return JSON.stringify(
    text.length > MAX_QUOTED ? `${text.slice(0, MAX_QUOTED)}…` : text,
  );
}

/**
 * Why `name@version` is not given to the package manager, in a sentence
 * that names the value and what is allowed. `undefined` when it may be.
 */
export function refusedPackageSpec(
  name: unknown,
  version: unknown,
): string | undefined {
  if (typeof name !== "string" || name.length > MAX_NAME || !NAME.test(name)) {
    return (
      `${quoted(name)} is not a package name, so nothing was run. Allowed is ` +
      `"name" or "@scope/name" of letters, digits, "-", ".", "_" and "~", ` +
      `not starting with "-", "." or "_", up to ${MAX_NAME} characters.`
    );
  }
  if (
    typeof version !== "string" ||
    version.length > MAX_VERSION ||
    !VERSION.test(version)
  ) {
    return (
      `${quoted(version)} is not a version of ${name}, so nothing was run. ` +
      `Allowed is one exact version, such as "1.2.3" or "1.2.3-beta.1", ` +
      `up to ${MAX_VERSION} characters.`
    );
  }
  return undefined;
}
