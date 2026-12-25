import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RedirectNote } from "./RedirectNote";

/** The markup of the note for an answer. */
function rendered(status: number, headers: Record<string, string>): string {
  return renderToStaticMarkup(
    <RedirectNote status={status} headers={headers} />,
  );
}

describe("RedirectNote", () => {
  it.each([301, 302, 303, 307, 308])("says where a %i leads", (status) => {
    expect(rendered(status, { location: "/login?next=%2F" })).toMatch(
      /^<p [^>]*>Redirect to <code [^>]*>\/login\?next=%2F<\/code>\. It was not followed\.<\/p>$/,
    );
  });

  it.each([
    [200, { location: "/users/1" }],
    [201, { location: "/users/1" }],
    [304, {}],
    [404, { location: "/" }],
  ])("shows nothing for a %i with %j", (status, headers) => {
    expect(rendered(status, headers as Record<string, string>)).toBe("");
  });
});
