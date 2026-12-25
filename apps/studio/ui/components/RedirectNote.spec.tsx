import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RedirectNote } from "./RedirectNote";

/** The text that the note shows for an answer. */
function shown(status: number, headers: Record<string, string>): string {
  return renderToStaticMarkup(
    <RedirectNote status={status} headers={headers} />,
  ).replace(/<[^>]*>/g, "");
}

describe("RedirectNote", () => {
  it.each([301, 302, 303, 307, 308])("says where a %i leads", (status) => {
    expect(shown(status, { location: "/login?next=%2F" })).toBe(
      "Redirect to /login?next=%2F. It was not followed.",
    );
  });

  it.each([
    [200, { location: "/users/1" }],
    [201, { location: "/users/1" }],
    [304, {}],
    [404, { location: "/" }],
  ])("shows nothing for a %i with %j", (status, headers) => {
    expect(shown(status, headers as Record<string, string>)).toBe("");
  });
});
