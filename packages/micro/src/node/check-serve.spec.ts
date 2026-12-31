// What serve() and toNodeHandler() refuse before anything starts, and that no
// refusal shows a text it was given: it may be a secret read from the wrong
// variable.

import { micro } from "../micro.js";
import { cors, requestLog, secureHeaders } from "../middleware/index.js";
import { rateLimit, serve, toNodeHandler } from "./index.js";

const app = micro();
const SECRET = "s3cret-Zq81";

interface Refusal extends Error {
  code: string;
  details: { requestedBy: string; why: string; fix: string };
}

/** The error of a call that has to refuse, whether it throws or rejects. */
async function refusal(make: () => unknown): Promise<Refusal> {
  try {
    await make();
  } catch (error) {
    return error as Refusal;
  }
  throw new Error("nothing was refused");
}

describe("options that are no object", () => {
  it.each([
    ["null", null, "something else"],
    ["a number", 3000, "3000"],
    ["a string", SECRET, "something else"],
    ["a list", [], "something else"],
  ])("%s", async (_, options, shown) => {
    const served = await refusal(() => serve(app, options as never));
    expect(served.message.split("\n")[0]).toBe(
      `serve() was given ${shown} in place of its options.`,
    );
    expect(served).toMatchObject({
      code: "EXP4006",
      details: { fix: "Write serve(app, { port: 3000 })." },
    });
    const handled = await refusal(() => toNodeHandler(app, options as never));
    expect(handled).toMatchObject({
      code: "EXP4006",
      details: { fix: "Write toNodeHandler(app, { trustProxy: 1 })." },
    });
  });
});

describe("toNodeHandler()", () => {
  const known = "The options are env, lightweight, fallback, trustProxy.";
  it.each([
    ["port", 3000, "port"],
    ["hostname", "127.0.0.1", "hostname"],
    ["shutdown", false, "shutdown"],
    ["studio", false, "studio"],
    ["host", "127.0.0.1", "hostname"],
  ])("names serve() for %s, which only it uses", async (name, value, meant) => {
    const error = await refusal(() => toNodeHandler(app, { [name]: value } as never));
    expect(error.message.split("\n")[0]).toBe(`toNodeHandler() has no option "${name}".`);
    expect(error).toMatchObject({
      code: "EXP4006",
      details: { why: "it would do nothing.", fix: `Use serve(app, { ${meant} }). ${known}` },
    });
  });

  it("names its own options for any other", async () => {
    const error = await refusal(() => toNodeHandler(app, { prot: 1 } as never));
    expect(error.details.fix).toBe(known);
    const proxy = await refusal(() => toNodeHandler(app, { proxy: 1 } as never));
    expect(proxy.details.fix).toBe(`Did you mean trustProxy? ${known}`);
  });

  it("takes each of its own", () => {
    const options = { env: {}, lightweight: true, fallback: () => undefined, trustProxy: 1 };
    expect(typeof toNodeHandler(app, options)).toBe("function");
  });
});

describe("a refused value is told by its kind", () => {
  it.each<[string, () => unknown, string]>([
    ["cors, no such option", () => cors({ key: SECRET } as never), "a string"],
    ["cors, one origin", () => cors({ origin: SECRET }), "a string"],
    ["cors, no origin", () => cors({ origin: { key: SECRET } as never }), "an object"],
    [
      "cors, one of the origins",
      () => cors({ origin: ["https://shop.test", SECRET] }),
      "entry 2, a string",
    ],
    [
      "cors, an address with a password",
      () => cors({ origin: `https://me:${SECRET}@shop.test` }),
      "a string",
    ],
    ["cors, an unset variable", () => cors({ origin: "" }), "an empty string"],
    ["cors, a list", () => cors({ origin: "*", methods: [`${SECRET} `] }), "a list"],
    ["cors, maxAge", () => cors({ origin: "*", maxAge: NaN }), "NaN"],
    [
      "secureHeaders, a policy",
      () => secureHeaders({ contentSecurityPolicy: { directives: { scriptSrc: `${SECRET};` } } }),
      "a string",
    ],
    ["requestLog", () => requestLog({ clientAddress: SECRET as never }), "a string"],
    ["requestLog, null", () => requestLog(null as never), "null"],
    ["rateLimit, no such option", () => rateLimit({ key: [SECRET] } as never), "a list"],
    ["rateLimit, max", () => rateLimit({ max: SECRET as never }), "a string"],
    ["trustProxy", () => serve(app, { trustProxy: SECRET as never }), "a string"],
    [
      "trustProxy, an address",
      () => serve(app, { trustProxy: ["10.0.0.0/8", SECRET] }),
      "entry 2, a string",
    ],
    [
      "shutdown.timeout",
      () => serve(app, { shutdown: { timeout: SECRET as never } }),
      "a string as shutdown.timeout",
    ],
  ])("%s", async (_, make, kind) => {
    const error = await refusal(make);
    expect(error.code).toBe("EXP4006");
    expect(error.message.split("\n")[0]).toMatch(new RegExp(` cannot use ${kind}\\.$`));
    expect(`${error.message}${JSON.stringify(error.details)}`).not.toContain(SECRET);
  });
});

// Here, as Deno has a code of its own for it.
it("says what to give for a hostname that is another machine's address", async () => {
  const failed = await serve(micro(), { port: 0, hostname: "203.0.113.9", studio: false }).then(
    () => undefined,
    (thrown) => thrown,
  );
  expect(failed).toMatchObject({
    name: "FrameworkError",
    code: "EXP4006",
    message: expect.stringContaining("that address is not one of this machine (EADDRNOTAVAIL)"),
    details: {
      requestedBy: 'serve({ hostname: "203.0.113.9" })',
      why: expect.stringContaining("an address of this machine"),
      fix: expect.stringContaining('"127.0.0.1"'),
    },
  });
});
