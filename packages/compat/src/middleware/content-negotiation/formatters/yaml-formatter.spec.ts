// What a YAML parser reads in an answer is what the application gave. `yaml`
// reads by the rules of YAML 1.2 and by those of 1.1, where `yes` is a boolean.

import { parse } from "yaml";
import { YamlFormatter } from "./yaml-formatter";

/** Strings that YAML reads as something else, or not at all, without quotes. */
const strings = [
  ..."-?:,[]{}#&*!|>'\"%@`~=.+_\\/ \t\n\r\0",
  ...[
    "- a",
    "-a",
    "? a",
    "?a",
    "[x",
    "x]",
    "{",
    "{a: 1}",
    "a, b",
    "'a'",
    '"a"',
    'a"b',
    "it's",
  ],
  ...[
    "",
    " ",
    " a",
    "a ",
    "\ta",
    "a\t",
    "a\tb",
    "\u00a0a",
    "a: b",
    "a:",
    ":a",
    "a:b",
    "a #b",
    "#a",
  ],
  ...[
    "~",
    "null",
    "Null",
    "true",
    "TRUE",
    "False",
    "Yes",
    "NO",
    "on",
    "Off",
    "y",
    "N",
    "<<",
    "=",
  ],
  ...[
    "1",
    "-1",
    "+1",
    "1e3",
    "-1e3",
    "+1E-3",
    "1.",
    ".5",
    "-.5",
    "+.5e1",
    "0x1f",
    "-0x1F",
    "0o17",
  ],
  ...[
    "017",
    "e1",
    "+E10",
    "0b1",
    "+0b1",
    "1_000",
    "-1_000",
    "1:30",
    "-1:30",
    ".inf",
    "-.Inf",
    ".NaN",
    "..",
    "+49 1",
  ],
  ...[
    "2026-12-27",
    "2026-12-27T10:00:00Z",
    "---",
    "--- a",
    "...",
    "... a",
    "---a",
    "%YAML",
    "!!str",
  ],
  ...[
    "a\nb",
    "a\n\n  b\n",
    "\n",
    "a\r\nb",
    "a\\nb",
    "C:\\dir",
    "\\",
    "a\u0000b",
    "\u001b[0m",
    "\u007f",
  ],
  ...[
    "a\u0085b",
    "a\u2028b",
    "a\u2029b",
    "\ufeffa",
    "a\ufeffb",
    "a\uffffb",
    "\ud800",
    "é 😀 漢字",
  ],
  "x".repeat(200) + " " + "y".repeat(200),
  "k".repeat(1100),
  '"'.repeat(600),
  "__proto__",
  "constructor",
];

const scalars = [
  null,
  true,
  false,
  0,
  -1,
  1.5,
  1e21,
  -1e21,
  1.5e300,
  1e-7,
  5e-324,
  2 ** 53,
  123456,
];

const expectSame = (value: unknown, formatter = new YamlFormatter()): void => {
  const text = formatter.format(value);
  const json = JSON.parse(JSON.stringify(value));
  for (const version of ["1.2", "1.1"] as const) {
    let read: unknown;
    try {
      // `__proto__` is a key like any other only in a Map.
      read = parse(text, { version, mapAsMap: true });
    } catch (error) {
      throw new Error(
        `YAML ${version} does not read ${JSON.stringify(text)}: ${error}`,
      );
    }
    expect({ version, text, read }).toEqual({
      version,
      text,
      read: withMaps(json),
    });
  }
};

const withMaps = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(withMaps)
    : typeof value === "object" && value !== null
      ? new Map(
          Object.entries(value).map(([key, item]) => [key, withMaps(item)]),
        )
      : value;

/** The same numbers in each run. */
const random = (seed: number) => (below: number) => {
  seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
  return (seed >> 8) % below;
};

const anyValue = (next: (below: number) => number, depth: number): unknown => {
  const string = () => strings[next(strings.length)];
  const kind = next(depth > 0 ? 6 : 2);
  if (kind === 0) return string();
  if (kind === 1) return scalars[next(scalars.length)];
  const items = Array.from({ length: next(4) }, () =>
    anyValue(next, depth - 1),
  );
  return kind < 4
    ? items
    : Object.fromEntries(items.map((item) => [string(), item]));
};

describe("a YAML parser reads the same value", () => {
  it.each(strings.map((text) => [JSON.stringify(text).slice(0, 40), text]))(
    "for the string and the key %s",
    (_name, text) => {
      const key = JSON.parse(`{${JSON.stringify(text)}: 1}`) as object;
      for (const value of [text, [text], { a: text }, key, [key], { a: key }]) {
        expectSame(value);
        expectSame(value, new YamlFormatter({ quoteStrings: true }));
      }
      expectSame({ [text]: { [text]: [text] } });
    },
  );

  it.each(scalars)("for %p", (value) => {
    for (const whole of [value, [value], { a: value }, { a: [value] }])
      expectSame(whole);
  });

  it.each([
    [{ users: ["a", "b"] }],
    [[{ id: 1, name: "Ana", tags: ["a", "b"] }, { id: 2 }]],
    [[[1, 2], [3, [4, 5]], [[6]], []]],
    [{ a: [[{ b: [{ c: 1, d: 2 }], e: 3 }]], f: 4 }],
    [{ a: {}, b: [], c: { d: {}, e: [] }, f: [{}, [], [[]], [{}]] }],
    [[{}, { a: {} }, { a: [] }]],
    [[]],
    [{}],
  ])("for %j", (value) => {
    for (const indent of [1, 2, 4, 7])
      expectSame(value, new YamlFormatter({ indent }));
  });

  it("for 2,000 values made of all of these", () => {
    const next = random(1);
    for (let i = 0; i < 2000; i++) {
      expectSame(anyValue(next, 5), new YamlFormatter({ indent: 1 + next(4) }));
    }
  });

  it("for what JSON leaves out or changes", () => {
    class Money {
      constructor(private readonly cents: number) {}
      toJSON(key: string) {
        return { key, amount: this.cents / 100 };
      }
    }
    expectSame({
      none: undefined,
      call: () => 1,
      symbol: Symbol("a"),
      date: new Date(0),
      noDate: new Date(NaN),
      price: new Money(150),
      prices: [new Money(1), undefined, () => 1, Symbol("a")],
      numbers: [NaN, Infinity, -Infinity, -0],
      wrapped: [new String("1"), new Number(1), new Boolean(false)],
      empty: { none: undefined },
      map: new Map([[1, 2]]),
      bytes: Buffer.from("ab"),
      bare: Object.assign(Object.create(null), { a: 1 }),
      // eslint-disable-next-line no-sparse-arrays
      holes: [1, , 2],
    });
    expectSame([new Date(0)]);
    expectSame(new Date(0));
    expect(new YamlFormatter().format(undefined)).toBe("null");
  });
});

it("asks a value for its JSON once", () => {
  const toJSON = jest.fn(() => ({ a: 1 }));
  new YamlFormatter().format({ list: [{ toJSON }] });
  expect(toJSON.mock.calls).toEqual([["0"]]);
});

it("writes what was right before as it was", () => {
  const yaml = new YamlFormatter();
  expect(yaml.format(["a", "it's", 1, null])).toBe(
    "  - a\n  - it's\n  - 1\n  - null",
  );
  expect(yaml.format([{ id: 1 }, { id: 2 }])).toBe("  -   id: 1\n  -   id: 2");
  expect(yaml.format([[1]])).toBe("  -     - 1");
  expect(yaml.format({ a: { b: { c: "x, y" } }, "1": [], "k:": "a:b" })).toBe(
    '"1": []\na:\n  b:\n    c: x, y\n"k:": "a:b"',
  );
  expect(yaml.format({ big: 12345678901234567890n })).toBe(
    "big: 12345678901234567890",
  );
});

it("writes a list under its key", () => {
  expect(
    new YamlFormatter().format({
      users: [{ id: 1, tags: ["a", "b"] }, "c"],
      total: 1,
    }),
  ).toBe(
    [
      "users:",
      "  -   id: 1",
      "      tags:",
      "        - a",
      "        - b",
      "  - c",
      "total: 1",
    ].join("\n"),
  );
});

it("refuses a value that contains itself, and not one that is there twice", () => {
  const twice = { a: 1 };
  expectSame([twice, twice, { twice }]);
  const circle: Record<string, unknown> = {};
  circle.list = [circle];
  expect(() => new YamlFormatter().format(circle)).toThrow(/contains itself/);
});
