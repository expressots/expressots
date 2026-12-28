/**
 * `defineEnv()`: the environment variables an application needs, checked
 * once, when it loads. Nothing here may repeat a value: not the schema's
 * messages, and not an error a schema threw.
 */

import { FrameworkError } from "../diagnostics/framework-error.js";
import type {
  StandardIssue,
  StandardResult,
  StandardSchema,
} from "./records.js";

/**
 * zod's names for what is wrong. Only these are shown: a schema can put
 * anything, the value included, in an issue's message or code.
 */
const SHOWN =
  /^(invalid_(type|format|value)|too_(big|small)|unrecognized_keys)$/;

const ignore = (): void => undefined;

/**
 * Check the environment variables an application needs, and type them. It
 * throws a `FrameworkError`, EXP4008, that names every variable that is
 * missing or wrong and shows no value.
 *
 * An empty variable (`PORT=` in a .env file) counts as missing, so the
 * schema's default applies. This reads no file. `expressots dev` and Bun read
 * `.env`; Node, also under `expressots prod`, does only with
 * `node --env-file-if-exists=.env`.
 *
 * @param schema - A synchronous Standard Schema of an object, such as zod's.
 * @param source - Where the variables are: `process.env` unless given. On
 * Workers, pass `env` from `cloudflare:workers`.
 *
 * @example
 * ```typescript
 * // src/env.ts
 * export const env = defineEnv(
 *   z.object({
 *     DATABASE_URL: z.url(),
 *     PORT: z.coerce.number().int().min(1).max(65535).default(3000),
 *   }),
 * );
 * export const ENV = token<typeof env>("ENV");
 * // In a module: { provide: ENV, useValue: env }. In a class: inject(ENV).
 * ```
 * @public API
 */
export function defineEnv<Output>(
  schema: StandardSchema<Output>,
  source?: object,
): Readonly<Output> {
  const from =
    source ?? (globalThis as { process?: { env?: object } }).process?.env;
  // A copy: process.env keeps its empty variables, and a schema that
  // returns its input does not hand out process.env itself.
  const given: Record<string, unknown> = Object.fromEntries(
    Object.entries(from ?? {}).filter(([, value]) => value !== ""),
  );

  let result: StandardResult<Output> | undefined;
  try {
    const returned = schema["~standard"].validate(given);
    // A promise is refused, and its rejection never reported: zod turns an
    // error thrown in a transform into one, and `new URL()` or
    // `JSON.parse()` put the value in theirs.
    if ("then" in returned) returned.then(ignore, ignore);
    else result = returned;
  } catch {
    // Reported below, without the error, for the same reason.
  }
  if (!result)
    throw new FrameworkError(
      "defineEnv() got no result from its schema.",
      "EXP4008",
      {
        requestedBy: "defineEnv()",
        why: "It is not a Standard Schema, or a check or transform in it is asynchronous or threw. What it threw is not shown: it can repeat a value.",
        fix: "Pass one synchronous schema, such as z.object({ ... }), that reports a wrong value as an issue: z.url(), not a transform that calls new URL().",
      },
    );
  if (!result.issues) return Object.freeze(result.value);

  const problems = new Map<string, string>();
  for (const issue of result.issues) {
    const name = variableOf(issue);
    if (problems.has(name)) continue;
    const { code } = issue as { code?: unknown };
    problems.set(
      name,
      name && given[name] === undefined
        ? `${name} is missing`
        : `${name || "the schema as a whole"} is not valid${
            typeof code === "string" && SHOWN.test(code) ? ` (${code})` : ""
          }`,
    );
  }
  const names = [...problems.keys()].filter(Boolean).join(", ");
  throw new FrameworkError(
    `The environment is not valid: ${[...problems.values()].join("; ")}.`,
    "EXP4008",
    {
      requestedBy: "defineEnv()",
      why: "An empty variable counts as missing. Values are not shown, nor the schema's messages, which can repeat them.",
      fix: !from
        ? 'There is no process.env here. On Workers, pass the bindings: import { env } from "cloudflare:workers", then defineEnv(schema, env).'
        : names
          ? `Set ${names} as the schema asks: in .env (read by expressots dev and Bun; node needs --env-file-if-exists=.env), the platform's settings, or a Worker's wrangler vars and secrets (.dev.vars locally).`
          : "Change the schema or the variables it compares. Use z.object(), not z.strictObject(): the environment always has other variables.",
    },
  );
}

/** The variable an issue is about; "" when it is about all of them. Deeper keys can come from a value. */
function variableOf({ path }: StandardIssue): string {
  const key = path?.[0];
  return key === undefined
    ? ""
    : String(typeof key === "object" ? key.key : key);
}
