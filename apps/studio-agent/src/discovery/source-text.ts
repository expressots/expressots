/**
 * Reading source as text: the helpers the scanners share.
 *
 * The scanners find decorators and calls by their text, with regular
 * expressions and balanced-bracket walks, not with a parser. These are
 * the pieces of that which do not depend on what is being looked for.
 */

/**
 * Split a decorator argument list on top-level commas, respecting
 * strings and bracket / paren nesting. Used to peel off the path arg
 * (always the first entry) from the trailing middleware identifiers.
 */
export function splitTopLevelArgs(args: string): string[] {
  const out: string[] = [];
  let buf = "";
  let paren = 0;
  let bracket = 0;
  let brace = 0;
  for (let i = 0; i < args.length; i++) {
    const ch = args[i];
    if (ch === '"' || ch === "'" || ch === "`") {
      const close = ch;
      buf += ch;
      i++;
      while (i < args.length) {
        buf += args[i];
        if (args[i] === "\\" && i + 1 < args.length) {
          buf += args[i + 1];
          i += 2;
          continue;
        }
        if (args[i] === close) break;
        i++;
      }
      continue;
    }
    if (ch === "(") paren++;
    else if (ch === ")") paren--;
    else if (ch === "[") bracket++;
    else if (ch === "]") bracket--;
    else if (ch === "{") brace++;
    else if (ch === "}") brace--;
    if (ch === "," && paren === 0 && bracket === 0 && brace === 0) {
      out.push(buf.trim());
      buf = "";
      continue;
    }
    buf += ch;
  }
  const tail = buf.trim();
  if (tail.length > 0) out.push(tail);
  return out;
}

/**
 * Extract identifier references from a decorator argument that is
 * supposed to be a middleware reference. Accepts plain identifiers
 * (`MyMiddleware`), dotted access (`Mw.User`), and call expressions
 * (`RoleGuard("admin")`) — the latter still resolves to a single
 * identifier ("RoleGuard"). Returns `null` when the arg is not an
 * identifier reference (e.g. a string token, an arrow function, an
 * object literal). Those forms are real but can't be plotted as an
 * architecture node from the static scan alone.
 */
export function middlewareIdentifierFromArg(arg: string): string | null {
  const trimmed = arg.trim();
  if (!trimmed) return null;
  // Strip a trailing `(...)` so `RoleGuard("admin")` → `RoleGuard`.
  const match = trimmed.match(/^([A-Za-z_$][\w.$]*)/);
  if (!match) return null;
  const head = match[1].split(".").pop();
  if (!head) return null;
  // Skip JS reserved words and the path-style identifiers that aren't
  // class references (e.g. `'/path'` would already have failed the
  // regex; this catches `null`, `undefined`, `true`, `false`).
  if (
    head === "null" ||
    head === "undefined" ||
    head === "true" ||
    head === "false"
  ) {
    return null;
  }
  return head;
}

/**
 * The source with its comments turned into spaces.
 *
 * Positions and line breaks stay where they were, so an index into the
 * result is an index into the source. Strings are left alone: a `//`
 * inside one is not a comment. Used where a call is looked for by its
 * text, so that an example in a doc comment or a line that is commented
 * out is not taken for the call.
 */
export function blankComments(source: string): string {
  let out = "";
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    const next = source[i + 1];
    if (ch === '"' || ch === "'" || ch === "`") {
      // A string: copy it whole.
      out += ch;
      i++;
      while (i < source.length) {
        const inner = source[i];
        out += inner;
        i++;
        if (inner === "\\" && i < source.length) {
          out += source[i];
          i++;
          continue;
        }
        if (inner === ch) break;
        // A quote that is never closed ends with its line.
        if (inner === "\n" && ch !== "`") break;
      }
      continue;
    }
    if (ch === "/" && next === "/" && source[i - 1] !== "\\") {
      while (i < source.length && source[i] !== "\n") {
        out += " ";
        i++;
      }
      continue;
    }
    if (ch === "/" && next === "*") {
      const end = source.indexOf("*/", i + 2);
      const stop = end === -1 ? source.length : end + 2;
      for (; i < stop; i++) out += source[i] === "\n" ? "\n" : " ";
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

/** The line a position is on, counted from 1. */
export function lineAt(source: string, position: number): number {
  let line = 1;
  for (let i = 0; i < position && i < source.length; i++) {
    if (source[i] === "\n") line++;
  }
  return line;
}

/**
 * The text between a call's parentheses, read from the position just
 * after the opening one. Strings are skipped over, so a parenthesis
 * inside one does not end the call. `null` when it is never closed.
 */
export function readCallArguments(
  content: string,
  start: number,
): string | null {
  let depth = 1;
  let i = start;
  while (i < content.length) {
    const ch = content[i];
    if (ch === '"' || ch === "'" || ch === "`") {
      i++;
      while (i < content.length && content[i] !== ch) {
        if (content[i] === "\\") i++;
        i++;
      }
      i++;
      continue;
    }
    if (ch === "(") depth++;
    else if (ch === ")") {
      depth--;
      if (depth === 0) return content.slice(start, i);
    }
    i++;
  }
  return null;
}

/** The value of an argument that is one plain string, or `null`. */
export function stringLiteralValue(arg: string | undefined): string | null {
  const match = arg?.trim().match(/^(["'`])([^"'`\\$]*)\1$/);
  return match ? match[2] : null;
}
