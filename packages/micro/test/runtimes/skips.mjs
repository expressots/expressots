/**
 * The tests that do not pass on a runtime, each by its title, with the
 * cause. run.mjs fails when one named here did not come up, or when a test
 * is skipped that is not named here. MICRO_RUN_SKIPPED=1 runs them all.
 */
export const SKIPS = {
  bun: {
    "pass for Headers and leave the response light while read and set":
      "Bun's util.inspect() prints no names for any Headers (`Headers {}`); only the last line of the test, on inspect(), fails.",
    "say what to do instead when the request goes to fetch() as it is":
      "Bun's fetch() accepts the light request and sends its method, headers and body, so there is no error to explain; the test's route then calls itself without end.",
    "leave the same words from the application's own code as they are":
      "The test expects V8's words for reading a property of undefined; JavaScriptCore has its own.",
    "does not wait for a connection that has sent nothing, and says nothing when idle":
      "Bun closes idle sockets a moment after closeIdleConnections(), Node at once, so an idle server still prints that it finishes requests. It does stop at once, with status 0.",
    "adds headers to a value, and leaves a WebSocket handshake as it is":
      "WebSocketPair exists on Cloudflare Workers only.",
  },
  deno: {
    "say what to do instead when the request goes to fetch() as it is":
      "Deno's fetch() refuses the light request, as Node's does, in words src/node/light.ts does not know, so the error does not name the fix.",
    "behave as the real ones do: append after an empty value":
      'Deno drops an empty first value when its Headers are iterated: "" then "b" gives "b", where the Fetch standard and Deno\'s own get() give ", b".',
    "hold the same after any sequence of calls, wherever the response becomes a real one":
      "The same difference in Deno's Headers: the sequences append after an empty value.",
    "adds headers to a value, and leaves a WebSocket handshake as it is":
      "WebSocketPair exists on Cloudflare Workers only.",
  },
};

/** `it`, skipping the tests named above. */
export function withSkips(it, runtime) {
  const named = process.env.MICRO_RUN_SKIPPED === "1" ? {} : SKIPS[runtime];
  return (title, ...rest) =>
    Object.hasOwn(named, title) ? it.skip(title, ...rest) : it(title, ...rest);
}
