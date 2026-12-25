import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { RecordedResponse } from "../types";
import { ReplayDiff, replayDiffPayload } from "./ReplayDiff";

const answer = { statusCode: 200, statusMessage: "OK", headers: {} };

/** The text of the comparison of two answers that have these bodies. */
function shown(original: object, replay: object): string {
  const payload = replayDiffPayload(
    { ...answer, duration: 1, ...original } as RecordedResponse,
    { ...answer, ...replay },
  );
  return renderToStaticMarkup(<ReplayDiff payload={payload} />)
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ");
}

describe("ReplayDiff", () => {
  it.each([
    ["original", { bodyLeftOut: "stream" }, { body: "a" }, "Original"],
    ["replay", { body: "a" }, { bodyLeftOut: "stream" }, "Replay"],
  ])(
    "says why the body of the %s is absent, and counts no difference",
    (_side, original, replay, label) => {
      const text = shown(original, replay);
      expect(text).toContain(
        `${label}: The body was not recorded: it was sent as a stream.`,
      );
      expect(text).toContain("Body not compared");
      expect(text).not.toMatch(/Body:|Body identical|body diff/);
      expect(text.match(/not recorded/g)).toHaveLength(1);
    },
  );

  it("names both reasons when neither body is there", () => {
    const text = shown({ bodyLeftOut: "size" }, { bodyLeftOut: "type" });
    expect(text).toMatch(/Original: .*1 MiB\. Replay: The body was not/);
  });

  it("does not call absent bodies identical when the status differs", () => {
    const text = shown({ bodyLeftOut: "size", statusCode: 500 }, { body: "a" });
    expect(text).toContain("Status 500 → 200");
    expect(text).not.toContain("identical — the status code");
  });

  it("compares bodies that are there, and two that never were", () => {
    expect(shown({ body: { a: 1 } }, { body: { a: 2 } })).toMatch(
      /Body: \+0 −0 ~1.*Response body diff/,
    );
    expect(shown({}, {})).toContain("Body identical");
  });
});
