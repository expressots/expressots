/**
 * A runtime may hand out a body's pieces as small views on one large buffer.
 * What is kept until the body is whole are the bytes, and not the views: the
 * buffer is written over here before each next piece, as its owner may do.
 */

import { micro } from "@expressots/micro";

const KINDS: Array<[string, (memory: ArrayBuffer) => Uint8Array]> = [
  ["Uint8Array", (memory) => new Uint8Array(memory, 8, 1)],
  ["Buffer", (memory) => Buffer.from(memory, 8, 1)],
];

describe("a body in small views on a large buffer", () => {
  it.each(KINDS)("is kept without the buffer, as %s", async (_kind, viewOn) => {
    const memory = new ArrayBuffer(64 * 1024);
    const letters = [..."pieces"];
    const body = new ReadableStream<Uint8Array>(
      {
        pull(controller): void {
          const letter = letters.shift();
          new Uint8Array(memory).fill(letter ? letter.charCodeAt(0) : 0);
          if (letter) controller.enqueue(viewOn(memory));
          else controller.close();
        },
      },
      { highWaterMark: 0 },
    );
    const app = micro();
    app.post("/", async (_request, ctx) => ({ read: await ctx.body() }));
    const init = {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body,
      duplex: "half",
    };
    const response = await app.handler(new Request("http://a.test/", init as RequestInit));
    expect(await response.json()).toEqual({ read: "pieces" });
  });
});
