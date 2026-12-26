/** What a body that comes in many small pieces costs in memory. Node only: it asks V8. */
import type { Server } from "node:http";
import { connect, type AddressInfo } from "node:net";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { micro } from "../micro";
import { serve } from "./index";

setFlagsFromString("--expose_gc");
const collect = runInNewContext("gc") as () => void;
const used = (): number => {
  collect();
  const { heapUsed, arrayBuffers } = process.memoryUsage();
  return heapUsed + arrayBuffers;
};

const PIECE = Buffer.from("1\r\nx\r\n");
const LENGTH = 512 * 1024;

describe.each([
  ["light", true],
  ["full", false],
])("a body in pieces of one byte, with %s objects", (_mode, lightweight) => {
  let server: Server;
  afterEach(() => new Promise((resolve) => server.close(resolve)));

  it.each([
    ["ctx.body()", "/"],
    ["ctx.body() after request.signal and a copy's headers", "/real"],
  ])("takes little more memory than its bytes in %s", async (_how, path) => {
    const app = micro();
    app.post("/", async (_request, ctx) => ((await ctx.body()) as Uint8Array).byteLength);
    app.post("/real", async (request, ctx) => {
      // Only the real request has it, so it is made here.
      expect(request.redirect).toBe("follow");
      return ((await ctx.body()) as Uint8Array).byteLength;
    });
    server = await serve(app, { port: 0, hostname: "127.0.0.1", studio: false, lightweight });

    const socket = connect((server.address() as AddressInfo).port, "127.0.0.1");
    let answer = "";
    socket.on("data", (chunk) => (answer += String(chunk)));
    socket.write(
      `POST ${path} HTTP/1.1\r\nHost: a.test\r\nConnection: close\r\n` +
        "Content-Type: application/octet-stream\r\nTransfer-Encoding: chunked\r\n\r\n",
    );
    const pieces = Buffer.alloc(PIECE.length * LENGTH, PIECE);
    await new Promise((resolve) => setTimeout(resolve, 50));
    const before = used();
    await new Promise((resolve) => socket.write(pieces, resolve));
    // All of it is there, and the end is not.
    await new Promise((resolve) => setTimeout(resolve, 1000));
    const more = used() - before;
    socket.write("0\r\n\r\n");
    await new Promise((resolve) => socket.on("close", resolve));
    expect(answer).toContain(` 200 `);
    expect(answer.endsWith(String(LENGTH)) || answer.includes(`\r\n${LENGTH}`)).toBe(true);
    expect(more / LENGTH).toBeLessThan(8);
  });
});
