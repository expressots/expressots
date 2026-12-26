// What a client gets when a streamed page fails, over a real connection.

import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { PassThrough } from "node:stream";
import type { EngineAdapter } from "../render-interface.js";
import { Logger } from "../../provider/logger/logger.provider.js";
import { StreamingRenderer } from "./streaming";

// By its file: core's jest.config.ts maps "express" itself to a mock.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const express = require("express/lib/express") as typeof import("express");

const renderer = new StreamingRenderer();
let server: Server;
let baseUrl: string;

/** What the page of each route does with its stream. */
const pages: Record<string, (stream: PassThrough) => void> = {
  whole: (stream) => void stream.end("<p>whole</p>"),
  "fails-first": (stream) => void stream.destroy(new Error("no such table")),
  "fails-halfway": (stream) => {
    stream.write("<p>half");
    setTimeout(() => stream.destroy(new Error("no such table")), 20);
  },
  "fails-when-done": (stream) => {
    stream.on("end", () => stream.emit("error", new Error("late")));
    stream.end("<p>whole</p>");
  },
};

beforeAll(async () => {
  jest.spyOn(Logger.prototype, "error").mockImplementation(() => undefined);
  const adapter = {
    name: "test",
    supportsStreaming: true,
    renderStream: (view: string) => {
      const stream = new PassThrough();
      setImmediate(() => pages[view](stream));
      return stream;
    },
  } as unknown as EngineAdapter;

  const app = express();
  app.get("/:view", (req, res) =>
    renderer.renderWithStreaming(req.params.view, {}, res, adapter),
  );
  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  jest.restoreAllMocks();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

/** The answer to a request, given up on when it does not end. */
async function get(view: string): Promise<{ status: number; text: string }> {
  const response = await fetch(`${baseUrl}/${view}`, {
    signal: AbortSignal.timeout(2_000),
  });
  return { status: response.status, text: await response.text() };
}

describe("StreamingRenderer.renderWithStreaming()", () => {
  it("sends a page that renders", async () => {
    expect(await get("whole")).toEqual({ status: 200, text: "<p>whole</p>" });
  });

  it("answers 500 when the stream fails before anything was sent", async () => {
    expect(await get("fails-first")).toEqual({
      status: 500,
      text: "Render error",
    });
  });

  it("breaks the answer off when the stream fails after it began", async () => {
    await expect(get("fails-halfway")).rejects.toThrow("terminated");
  });

  it("leaves a complete answer alone when the stream fails afterwards", async () => {
    expect(await get("fails-when-done")).toEqual({
      status: 200,
      text: "<p>whole</p>",
    });
  });
});
