import fs from "node:fs";
import path from "node:path";
import postcss from "postcss";
import tailwindcss from "tailwindcss";
import loadConfig from "tailwindcss/loadConfig";
import { beforeAll, describe, expect, it } from "vitest";

const studio = path.resolve(__dirname, "../..");
const config = loadConfig(path.join(studio, "tailwind.config.js"));

/** A class that colours something in one of the theme's own colours. */
const COLOUR_CLASS =
  /(?<![\w-])(?:[a-z-]+:)*[a-z]+(?:-[a-z]+)*-(?:primary|brand|accent|surface|success|warning|error)-\w+(?:\/\d+)?/g;

const sources = fs
  .readdirSync(path.join(studio, "ui"), { recursive: true, encoding: "utf8" })
  .filter((file) => /\.tsx?$/.test(file) && !/\.spec\.tsx?$/.test(file))
  .map((file) => fs.readFileSync(path.join(studio, "ui", file), "utf8"));

/**
 * The CSS that Tailwind makes for these classes. Tailwind prepares every
 * colour, plugin and base style first, which takes most of the time, so it
 * gets only what these classes come from: the theme's own colours.
 */
async function cssOf(classes: string[]): Promise<string> {
  const { css } = await postcss([
    tailwindcss({
      ...config,
      // Tailwind's own palette goes; `theme.extend.colors` stays.
      theme: { ...config.theme, colors: {} },
      plugins: [],
      corePlugins: { preflight: false },
      content: [{ raw: classes.join(" ") }],
    }),
  ]).process("@tailwind utilities", { from: undefined });
  return css.replace(/\\/g, "");
}

/** WCAG relative luminance of a colour given as 0 to 255. */
function luminance(rgb: number[]): number {
  const [r, g, b] = rgb.map((value) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const rgbOf = (hex: string): number[] =>
  [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));

describe("the theme's colours", () => {
  const used = [
    ...new Set(sources.flatMap((text) => text.match(COLOUR_CLASS) ?? [])),
  ];
  let css: string;
  beforeAll(async () => {
    css = await cssOf(used);
  });

  it("has every shade that a component uses", () => {
    expect(used).toContain("text-error-400");
    expect(used.filter((name) => !css.includes(`.${name}`))).toEqual([]);
  });

  it.each([
    ["error", "300"],
    ["error", "400"],
    ["success", "400"],
  ])("%s-%s is readable on each surface, tinted or not", (name, shade) => {
    const colors = config.theme?.extend?.colors as unknown as Record<
      string,
      Record<string, string>
    >;
    const text = luminance(rgbOf(colors[name][shade]));
    const tint = rgbOf(colors[name]["500"]);
    for (const surface of Object.values(colors.surface).map(rgbOf)) {
      // Badges put the text on 15% of the same colour.
      for (const share of [0, 0.15]) {
        const back = surface.map((c, i) => c * (1 - share) + tint[i] * share);
        const contrast = (text + 0.05) / (luminance(back) + 0.05);
        expect(contrast).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
