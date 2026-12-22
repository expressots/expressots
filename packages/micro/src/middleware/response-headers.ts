import {
  FINISH,
  LIGHT_PARTS,
  type FinishedContext,
  type FinishResponse,
} from "../adapter-hooks.js";
import type { RouteContext } from "../micro.js";

/** Header names in lower case, with their values. */
export type HeaderValues = Readonly<Record<string, string>>;

/**
 * Build, once, the function that adds `headers` to a response. A header the
 * response already has stays as it is, so a handler can set its own.
 *
 * @param vary - Added to the response's `Vary`.
 * @param claim - When the response has this header, none of `headers` is
 *   added: headers that only make sense together are never mixed.
 */
export function headerWriter(headers: HeaderValues, vary?: string, claim = ""): FinishResponse {
  const entries = Object.entries(headers);
  const write = (response: Response): Response => {
    const target = response.headers;
    // One pass over the few headers a response has costs less than asking
    // for each of ours.
    const present = new Set<string>();
    target.forEach((_, name) => present.add(name));
    if (!present.has(claim)) {
      for (const [name, value] of entries) if (!present.has(name)) target.set(name, value);
    }
    if (vary) target.append("vary", vary);
    return response;
  };
  return (response) => {
    // The Node adapter's own response: its headers are a plain object made
    // for this request, and touching `headers` would build a Fetch Response.
    const light = (response as { [LIGHT_PARTS]?: [unknown, unknown, Record<string, string>] })[
      LIGHT_PARTS
    ]?.[2];
    if (light) {
      if (!(claim in light)) {
        for (const [name, value] of entries) if (!(name in light)) light[name] = value;
      }
      if (vary) light.vary = light.vary ? `${light.vary}, ${vary}` : vary;
      return response;
    }
    // A WebSocket handshake: nothing here applies to it, and it cannot be copied.
    if (response.status === 101) return response;
    try {
      return write(response);
    } catch {
      // Immutable headers: Response.redirect(), or a response from fetch().
      return write(new Response(response.body, response));
    }
  };
}

/** Have `finish` change the response to this request, whoever answers it. */
export function onResponse(ctx: RouteContext, finish: FinishResponse): void {
  const context = ctx as FinishedContext;
  const earlier = context[FINISH];
  context[FINISH] = earlier ? (response): Response => finish(earlier(response)) : finish;
}
