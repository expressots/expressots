import { CsvFormatter } from "./csv-formatter";
import { PlainTextFormatter } from "./plain-text-formatter";
import { XmlFormatter } from "./xml-formatter";

/** As `querystring` and a GraphQL server make them. */
const bare = Object.assign(Object.create(null), { a: 1 });

describe("a value that String() refuses", () => {
  it.each([
    ["an object without a prototype", bare, "[object Object]"],
    ["a list with one", [1, null, bare], "1,,[object Object]"],
    ["a toString that is data", { toString: "x" }, "[object Object]"],
  ])("is text: %s", (_, x, text) => {
    expect(new PlainTextFormatter().format({ x })).toBe(`x: ${text}`);
    expect(new CsvFormatter({ escape: false }).format([{ x }])).toBe(
      `x\n${text}`,
    );
    expect(new XmlFormatter({ attributes: ["x"] }).format({ x })).toContain(
      `x="${text}"`,
    );
  });

  it("changes nothing for other values", () => {
    const x = [1, { a: 1 }, null];
    expect(new PlainTextFormatter().format({ x })).toBe(`x: ${String(x)}`);
  });
});
