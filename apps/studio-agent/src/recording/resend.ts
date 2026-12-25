/**
 * What to send so that an application parses a recorded request the way it
 * parsed the original. A body is recorded parsed, or as text where nothing
 * parsed it, so its bytes have to be written again.
 *
 * Used by the replay of the agent and by "Copy as cURL" and "Copy as fetch()"
 * of the UI. The UI is bundled for the browser and does not import the agent,
 * so this file is at `apps/studio-agent/src/recording/resend.ts` and, byte for
 * byte, at `apps/studio/ui/lib/resend.ts`. A test compares them.
 */

/** The part of a recorded request that decides what is sent. */
export interface ResendableRequest {
  headers?: Record<string, unknown>;
  /** Absent when none was recorded; `null` is the JSON value. */
  body?: unknown;
  /** Why a body that was sent is absent: see {@link leftOutText}. */
  bodyLeftOut?: string;
}

/** By the code that is kept with the exchange. */
const LEFT_OUT: ReadonlyMap<string, string> = new Map([
  ["type", "only JSON, text and URL-encoded forms are"],
  ["raw", "the application read it as raw bytes"],
  ["unread", "the application did not parse it"],
  ["packed", "it was sent compressed"],
  ["size", "it is larger than 1 MiB"],
  ["stream", "it was sent as a stream"],
  ["failed", "it did not arrive completely"],
]);

/** Why a body was not recorded, as one sentence. */
export function leftOutText(reason: string): string {
  const why = LEFT_OUT.get(reason);
  return `The body was not recorded${why ? `: ${why}` : ""}.`;
}

export interface Resend {
  headers: Record<string, string>;
  /** Absent when there is none to send. */
  body?: string;
  /** Why the recorded body cannot be sent again, as one sentence. */
  refused?: string;
}

/**
 * Whether a header belongs to the one who sends the request: set by the HTTP
 * client, or a reason for the application's CORS rules to refuse it.
 */
export function isSenderHeader(name: string): boolean {
  const key = name.toLowerCase();
  return (
    key === "host" ||
    key === "content-length" ||
    key === "connection" ||
    key === "origin" ||
    key === "referer" ||
    key.startsWith("sec-")
  );
}

/** How the original travelled. The body is recorded unpacked and in one piece. */
const TRANSPORT_HEADERS: ReadonlySet<string> = new Set([
  "content-encoding",
  "expect",
  "http2-settings",
  "keep-alive",
  "proxy-connection",
  "te",
  "trailer",
  "transfer-encoding",
  "upgrade",
]);

function headerOf(headers: Record<string, unknown>, name: string): string {
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === name) return String(value);
  }
  return "";
}

/** The media type a request names, in lower case, without its parameters. */
export function mediaTypeOf(headers: Record<string, unknown>): string {
  return headerOf(headers, "content-type")
    .split(";", 1)[0]
    .trim()
    .toLowerCase();
}

export function isJsonType(type: string): boolean {
  return type === "application/json" || type.endsWith("+json");
}

/** Whether the headers announce a body: `{}` can also stand for none. */
export function announcesBody(headers: Record<string, unknown>): boolean {
  return (
    Number(headerOf(headers, "content-length")) > 0 ||
    headerOf(headers, "transfer-encoding") !== ""
  );
}

export function isEmptyObject(body: object): boolean {
  return !Array.isArray(body) && Object.keys(body).length === 0;
}

export function resendOf(request: ResendableRequest): Resend {
  const recorded = request.headers ?? {};
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(recorded)) {
    if (isSenderHeader(name) || TRANSPORT_HEADERS.has(name.toLowerCase())) {
      continue;
    }
    headers[name] = String(value);
  }

  const { body } = request;
  const type = mediaTypeOf(recorded);
  if (type.startsWith("multipart/")) {
    return body !== undefined || announcesBody(recorded)
      ? {
          headers,
          refused: `The files of a ${type} request are not recorded, so it cannot be sent again as it was: send it from its form or client.`,
        }
      : { headers };
  }
  if (body === undefined) {
    return request.bodyLeftOut
      ? {
          headers,
          refused: `${leftOutText(request.bodyLeftOut)} Send the request from its client instead.`,
        }
      : { headers };
  }

  if (type === "application/x-www-form-urlencoded") {
    // Text goes out as it stands, in the encoding its charset names.
    if (typeof body === "string") return { headers, body };
    return { headers: inUtf8(headers), body: formText(body) };
  }
  if (typeof body === "string") {
    return {
      headers: inUtf8(headers),
      body: isJsonType(type) ? jsonText(body, recorded) : body,
    };
  }
  if (body === null) {
    return isJsonType(type)
      ? { headers: inUtf8(headers), body: "null" }
      : { headers };
  }
  if (typeof body === "object") {
    // A parser that finds no body may leave an empty object.
    if (isEmptyObject(body) && !announcesBody(recorded)) return { headers };
    if (type.endsWith("/xml") || type.endsWith("+xml")) {
      return {
        headers,
        refused: `The ${type} body was recorded as the application parsed it, which does not give its text back: send it from its client.`,
      };
    }
  }
  return { headers: inUtf8(headers), body: JSON.stringify(body) };
}

/** What is sent is UTF-8, whatever the original was in. */
function inUtf8(headers: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    out[name] =
      name.toLowerCase() === "content-type"
        ? value.split(";").map(utf8Parameter).join(";")
        : value;
  }
  return out;
}

function utf8Parameter(parameter: string): string {
  const text = parameter.trim().toLowerCase();
  return text.startsWith("charset=") && !text.includes("utf-8")
    ? " charset=utf-8"
    : parameter;
}

/**
 * A string recorded for a JSON type is either a JSON string, or the text of
 * a body that no parser read as JSON. The recorded length tells which one;
 * without it, or when a credential in it was blanked, its first character.
 */
function jsonText(body: string, headers: Record<string, unknown>): string {
  const length = headerOf(headers, "content-length");
  const literal = JSON.stringify(body);
  const bytes = (text: string): string =>
    String(new TextEncoder().encode(text).length);
  if (length === bytes(body)) return body;
  if (length === bytes(literal)) return literal;
  return /^\s*[[{"]/.test(body) ? body : literal;
}

/** Parsed fields as `qs` and `querystring` both read them back. */
function formText(fields: unknown): string {
  if (typeof fields !== "object" || fields === null) return String(fields);
  const form = new URLSearchParams();
  for (const [name, value] of Object.entries(fields)) {
    appendField(form, name, value);
  }
  return form.toString();
}

function appendField(
  form: URLSearchParams,
  name: string,
  value: unknown,
): void {
  if (Array.isArray(value)) {
    const nested = value.some((item) => typeof item === "object" && item);
    // `a=1&a=2` is a list for every parser, `a[]=1` keeps a list of one.
    const repeated = value.length > 1 ? name : `${name}[]`;
    value.forEach((item, index) =>
      appendField(form, nested ? `${name}[${index}]` : repeated, item),
    );
  } else if (typeof value === "object" && value !== null) {
    for (const [key, item] of Object.entries(value)) {
      appendField(form, `${name}[${key}]`, item);
    }
  } else {
    form.append(name, String(value ?? ""));
  }
}
