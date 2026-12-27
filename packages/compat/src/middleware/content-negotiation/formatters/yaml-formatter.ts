import {
  IContentFormatter,
  YamlFormatOptions,
} from "../../interfaces/content-negotiation.interface.js";

/**
 * YAML formatter for content negotiation.
 * Formats data as YAML with configurable options.
 */
export class YamlFormatter implements IContentFormatter {
  private options: YamlFormatOptions;

  constructor(options: YamlFormatOptions = {}) {
    this.options = {
      indent: 2,
      quoteStrings: false,
      ...options,
    };
  }

  canFormat(contentType: string): boolean {
    return (
      contentType === "application/yaml" ||
      contentType === "text/yaml" ||
      contentType === "application/x-yaml" ||
      contentType === "text/x-yaml" ||
      contentType === "application/*" ||
      contentType === "*/*"
    );
  }

  /**
   * @param data - The data to format.
   * @param options - Options of this one answer, before those of the constructor.
   */
  format<T>(data: T, options?: YamlFormatOptions): string {
    if (options) {
      return new YamlFormatter({ ...this.options, ...options }).format(data);
    }
    const lines: Array<string> = [];
    const value = asJson("", data, new Set()) ?? null;
    if (isBlock(value)) this.writeBlock(value, 0, "", lines);
    else lines.push(this.writeInline(value));
    return lines.join("\n");
  }

  getContentType(): string {
    return "application/yaml";
  }

  getSupportedTypes(): Array<string> {
    return [
      "application/yaml",
      "text/yaml",
      "application/x-yaml",
      "text/x-yaml",
    ];
  }

  getPriority(): number {
    return 0.7;
  }

  /**
   * Writes an array or an object that is not empty, a line for each value.
   *
   * @param level - How many objects of this block are around it.
   * @param offset - The white space in front of the block it is part of: each
   *   object or array in an array begins one.
   */
  private writeBlock(
    data: Block,
    level: number,
    offset: string,
    lines: Array<string>,
  ): void {
    const step = " ".repeat(this.options.indent || 2);
    const start = offset + step.repeat(level);

    if (Array.isArray(data)) {
      const dash = `${start}${step}- `;
      const inner = " ".repeat(dash.length) + step;
      for (const value of data) {
        if (isBlock(value)) {
          const first = lines.length;
          this.writeBlock(value, 0, inner, lines);
          lines[first] = dash + lines[first].slice(dash.length);
        } else {
          lines.push(dash + this.writeInline(value));
        }
      }
      return;
    }

    for (const [name, value] of data) {
      let key = isPlain(name) ? name : quote(name);
      if (key.length > LONGEST_KEY) {
        lines.push(`${start}? ${key}`);
        key = "";
      }
      if (isBlock(value)) {
        lines.push(`${start}${key}:`);
        const deeper = Array.isArray(value) ? level : level + 1;
        this.writeBlock(value, deeper, offset, lines);
      } else {
        lines.push(`${start}${key}: ${this.writeInline(value)}`);
      }
    }
  }

  /**
   * Writes a value that needs no line of its own.
   */
  private writeInline(value: unknown): string {
    if (typeof value === "string") {
      return this.options.quoteStrings || !isPlain(value)
        ? quote(value)
        : value;
    }
    if (typeof value === "number") {
      // JSON has no NaN and no Infinity. YAML 1.1 reads `1e+21` as a string.
      return Number.isFinite(value)
        ? String(value).replace(/^(-?\d+)e/, "$1.0e")
        : "null";
    }
    if (Array.isArray(value)) return "[]";
    if (value instanceof Map) return "{}";
    return String(value);
  }
}

/** YAML reads a key of up to 1024 characters without a `?` in front. */
const LONGEST_KEY = 1000;

/** An array or an object, as `asJson()` gives it. */
type Block = Array<unknown> | Map<string, unknown>;

/**
 * A value as `JSON.stringify()` has it, with a Map for an object: a Date is a
 * string, and a function is `undefined`, which an object leaves out and an
 * array has as `null`. A BigInt, which JSON refuses, stays one: YAML has
 * integers of any size.
 */
function asJson(key: string, value: unknown, parents: Set<unknown>): unknown {
  if (value === null || value === undefined) return value;
  const { toJSON } = value as { toJSON?: unknown };
  const json: unknown =
    typeof toJSON === "function" ? toJSON.call(value, key) : value;
  if (typeof json === "function" || typeof json === "symbol") return undefined;
  if (typeof json !== "object" || json === null) return json;
  if (
    json instanceof String ||
    json instanceof Number ||
    json instanceof Boolean ||
    json instanceof BigInt
  ) {
    return json.valueOf();
  }

  if (parents.has(json)) {
    throw new TypeError("A value that contains itself cannot be sent as YAML");
  }
  parents.add(json);
  let block: Block;
  if (Array.isArray(json)) {
    // Not map(), which leaves out the holes of an array.
    block = Array.from(
      json,
      (item, index) => asJson(String(index), item, parents) ?? null,
    );
  } else {
    block = new Map();
    for (const [name, item] of Object.entries(json)) {
      const itemJson = asJson(name, item, parents);
      if (itemJson !== undefined) block.set(name, itemJson);
    }
  }
  parents.delete(json);
  return block;
}

/** Whether a value has something in it, which takes lines of its own. */
function isBlock(value: unknown): value is Block {
  return Array.isArray(value)
    ? value.length > 0
    : value instanceof Map && value.size > 0;
}

/** What a parser reads as something else than a string, in YAML 1.1 or 1.2. */
const OTHER_TYPE = [
  /^(true|false|yes|no|on|off|y|n|null|~|=|<<|)$/i,
  /^[-+]?(?=[\d.e])(\d[\d_]*)?(\.[\d_.]*)?(e[-+]?\d+)?$/i,
  /^[-+]?(0b[01_]+|0o[0-7_]+|0x[\da-f_]+|\.inf|\.nan)$/i,
];

/** What a string cannot begin with, or have in it, without quotes. */
const NOT_PLAIN =
  /^[\s\d,[\]{}"']|^[-?](\s|$)|^(---|\.\.\.)(\s|$)|\s$|[:#|>&*!%@`]|[\p{Cc}\p{Cs}\u2028\u2029\ufeff\ufffe\uffff]/u;

function isPlain(text: string): boolean {
  return !NOT_PLAIN.test(text) && !OTHER_TYPE.some((type) => type.test(text));
}

/** A string in quotes: YAML has the escapes of JSON, and allows less as it is. */
function quote(text: string): string {
  return JSON.stringify(text).replace(
    /[\x7f-\x9f\u2028\u2029\ufeff\ufffe\uffff]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}
