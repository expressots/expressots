import { devWarning } from "../diagnostics/dev-warning.js";
import type { SecurityConfig } from "./middleware-config.js";

/** A setting of a preset's `security` that overrides without it drop. */
interface DroppedSetting {
  key: keyof SecurityConfig;
  name: string;
  /** What applies instead. */
  now: string;
  /** The value that says it is meant, and changes nothing. */
  meant: string;
  isDropped: (preset: SecurityConfig) => boolean;
}

const SETTINGS: ReadonlyArray<DroppedSetting> = [
  {
    key: "rateLimit",
    name: "rate limit",
    now: "requests are not limited",
    meant: "false",
    isDropped: (preset) => Boolean(preset.rateLimit),
  },
  {
    key: "cors",
    name: "CORS settings",
    now: "CORS allows every origin and header",
    meant: "true",
    // What `true` stands for, and what applies without `cors`.
    isDropped: ({ cors }) =>
      cors === false ||
      (typeof cors === "object" && asSource(cors) !== "{ origin: true }"),
  },
  {
    key: "headers",
    name: "helmet options",
    now: "helmet uses its defaults",
    meant: '"helmet"',
    // `false` is not here: without `headers` helmet is on, which adds.
    isDropped: ({ headers }) =>
      typeof headers === "object" && Object.keys(headers).length > 0,
  },
  {
    key: "custom",
    name: "custom middleware",
    now: "the custom middleware does not run",
    meant: "[]",
    isDropped: ({ custom }) => Boolean(custom?.length),
  },
];

/**
 * Warn, in development, when the `security` in a preset's overrides leaves
 * out settings the preset has (EXP4010). It replaces the preset's `security`
 * as a whole, so they no longer apply.
 *
 * @param preset - The preset's name.
 * @param base - The preset's own security settings.
 * @param given - `security` from the overrides.
 * @internal
 */
export function warnOfDroppedSecurity(
  preset: string,
  base: SecurityConfig,
  given: SecurityConfig,
): void {
  const dropped = SETTINGS.filter(
    ({ key, isDropped }) => given[key] === undefined && isDropped(base),
  );
  if (dropped.length === 0) return;

  devWarning(
    "EXP4010",
    () => ({
      summary: `The overrides of the "${preset}" preset drop its ${list(dropped.map(({ name }) => name))}.`,
      details: {
        why: `security in the overrides replaces the preset's as a whole, so ${list(dropped.map(({ now }) => now))}.`,
        fix: `add to that security ${dropped
          .map(({ key, meant }) => {
            const value = asSource(base[key]);
            const keep = value ? `${key}: ${value}` : `the preset's ${key}`;
            return `${keep} to keep it, or ${key}: ${meant} if this is meant`;
          })
          .join("; ")}.`,
      },
    }),
    preset,
  );
}

/** `a`, `a and b`, `a, b and c`. */
function list(items: Array<string>): string {
  const last = items[items.length - 1];
  return items.length < 2
    ? last
    : `${items.slice(0, -1).join(", ")} and ${last}`;
}

/**
 * Plain data as it is written in source. `undefined` for anything else, such
 * as a function or a store: its content may be secret, and is no source.
 */
function asSource(value: unknown): string | undefined {
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "boolean") return String(value);
  if (typeof value === "number") {
    return String(value).replace(/\B(?=(\d{3})+$)/g, "_");
  }
  if (Array.isArray(value)) {
    const items = value.map(asSource);
    return items.includes(undefined) ? undefined : `[${items.join(", ")}]`;
  }
  if (
    typeof value !== "object" ||
    value === null ||
    Object.getPrototypeOf(value) !== Object.prototype
  ) {
    return undefined;
  }
  const entries: Array<string> = [];
  for (const [key, entry] of Object.entries(value)) {
    const source = asSource(entry);
    if (source === undefined) return undefined;
    entries.push(
      `${/^[\w$]+$/.test(key) ? key : JSON.stringify(key)}: ${source}`,
    );
  }
  return `{ ${entries.join(", ")} }`;
}
