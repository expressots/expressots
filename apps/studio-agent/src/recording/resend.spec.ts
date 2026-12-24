// The rules for writing a recorded body again, without a recorder, so also
// on a Node without `node:sqlite`.

import { describe, it, expect } from "vitest";
import express from "express";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { resendOf } from "./resend.js";

const FORM = { "content-type": "application/x-www-form-urlencoded" };
const JSON_TYPE = { "content-type": "application/json" };

/** What `express.urlencoded()` makes of a text. */
async function parsed(text: string, extended: boolean): Promise<unknown> {
  const app = express();
  app.use(express.urlencoded({ extended }), (request, response) => {
    response.json(request.body);
  });
  const server = createServer(app).listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const { port } = server.address() as AddressInfo;
  try {
    const response = await fetch(`http://localhost:${port}`, {
      method: "POST",
      headers: FORM,
      body: text,
    });
    return await response.json();
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

describe("resendOf", () => {
  it.each([
    ["a=1&a=2&b=x+y%26&c="],
    ["a[b]=1&a[c][d]=2"],
    ["one[]=1&two[]=1&two[]=2&rows[0][k]=v&rows[1][k]=w"],
  ])(
    "writes the parsed form %s so that it is parsed the same",
    async (text) => {
      for (const extended of [true, false]) {
        const fields = await parsed(text, extended);
        const { body } = resendOf({ headers: FORM, body: fields });
        expect(await parsed(body!, extended)).toEqual(fields);
      }
    },
  );

  it("sends the text of a form as it was recorded", () => {
    const body = "a=1&password=[REDACTED]&b=%E9";
    const headers = { "Content-Type": `${FORM["content-type"]}; charset=x` };
    expect(resendOf({ headers, body })).toEqual({ headers, body });
  });

  it.each([
    [0, "0"],
    [false, "false"],
    [null, "null"],
    ["", '""'],
    ["hi", '"hi"'],
    [[], "[]"],
    // No parser read it, so it is the text itself.
    ['{"a": 1}', '{"a": 1}'],
  ])("sends %j as JSON", (body, text) => {
    expect(resendOf({ headers: JSON_TYPE, body }).body).toBe(text);
  });

  it("tells a JSON string from unparsed text by the recorded length", () => {
    const sent = (body: string, length: number) =>
      resendOf({ headers: { ...JSON_TYPE, "content-length": length }, body });
    expect(sent("[1", 4).body).toBe('"[1"');
    expect(sent("[1", 2).body).toBe("[1");
    expect(sent("oops", 4).body).toBe("oops");
  });

  it("sends nothing where nothing was recorded", () => {
    expect(resendOf({ headers: JSON_TYPE })).not.toHaveProperty("body");
    // What some parsers leave when there is no body.
    expect(resendOf({ headers: {}, body: {} })).not.toHaveProperty("body");
    expect(resendOf({ headers: {}, body: null })).not.toHaveProperty("body");
    expect(resendOf({}).refused).toBeUndefined();
  });

  it("refuses a body that was not recorded, with the reason", () => {
    const refused = (bodyLeftOut: string) =>
      resendOf({ headers: JSON_TYPE, bodyLeftOut }).refused;
    expect(refused("size")).toBe(
      "The body was not recorded: it is larger than 1 MiB. Send the request from its client instead.",
    );
    // From a later version of the agent.
    expect(refused("new")).toMatch(/^The body was not recorded\. /);
  });

  it("refuses files and parsed XML in one sentence", () => {
    const refused = (type: string, body: unknown) =>
      resendOf({ headers: { "content-type": type }, body });
    for (const answer of [
      refused("multipart/form-data; boundary=x", { a: "1" }),
      refused("application/soap+xml", { a: { b: "1" } }),
    ]) {
      expect(answer.body).toBeUndefined();
      expect(answer.refused).toMatch(/^The .*\.$/);
    }
  });

  it("leaves out what described the first connection", () => {
    const { headers } = resendOf({
      headers: {
        Host: "a",
        Connection: "keep-alive",
        "Content-Length": "3",
        "Content-Encoding": "gzip",
        "Transfer-Encoding": "chunked",
        Expect: "100-continue",
        TE: "trailers",
        Upgrade: "h2c",
        Origin: "http://a",
        "Sec-Fetch-Mode": "cors",
        Accept: "*/*",
        "X-Request-Id": "1",
      },
    });
    expect(headers).toEqual({ Accept: "*/*", "X-Request-Id": "1" });
  });
});
