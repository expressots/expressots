/**
 * strip-comments.js
 *
 * Removes the comments from a package's ESM output, except those that tools
 * read. The build-esm.js of core, micro and auth all call it. It lives here
 * because the other two depend on micro, so Turborepo rebuilds them when it
 * changes. `scripts/` is not published.
 *
 * Why not `removeComments` in the tsconfig: TypeScript 5.5 then also drops
 * `@__PURE__`, `@license`, `@preserve`, `@vite-ignore` and `webpackIgnore`,
 * and, where the config emits declarations, their JSDoc.
 *
 * TypeScript's parser finds the comments, so `//` in a string, a template or
 * a regular expression is never taken for one. Each file is parsed again
 * after the change: the build stops unless every token, every kept comment's
 * place and every line break that could end a statement is the same.
 */
const fs = require("fs");
const path = require("path");
const ts = require("typescript");

/** The comments that tools read. A new kind of mark is added here. */
const KEPT = new RegExp(
  [
    "^/[/*]!", // legal notices
    "@(?:license|licence|preserve|copyright|cc_on)\\b",
    "[@#]__[A-Z_]+__", // PURE, NO_SIDE_EFFECTS, INLINE, KEY, ...
    "^/[/*][@#]\\s*source(?:Mapping)?URL=",
    "@vite-ignore\\b",
    "\\b(?:webpack|turbopack)[A-Z]\\w*\\s*:",
    "@ts-self-types\\b", // Deno
  ].join("|"),
);
const LINE_BREAK = /[\n\r\u2028\u2029]/;

const isKept = (comment) => KEPT.test(comment);

/** Every token of `text`, with the space before it and the comments in that space. */
function tokensOf(text, fileName) {
  const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true);
  if (source.parseDiagnostics.length > 0) {
    const [{ messageText }] = source.parseDiagnostics;
    throw new Error(
      `[strip-comments] ${fileName} does not parse: ${ts.flattenDiagnosticMessageText(messageText, " ")}`,
    );
  }
  const shebang = /^#!.*/.exec(text)?.[0].length ?? 0;
  const tokens = [];
  const visit = (node) => {
    if (node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode) {
      return;
    }
    const children = node.getChildren(source);
    if (children.length > 0) return children.forEach(visit);
    if (node.kind === ts.SyntaxKind.SyntaxList) return;
    const from = Math.max(node.pos, shebang);
    const start = Math.max(node.getStart(source), from);
    const comments = [
      ...(node.pos === 0 ? [] : (ts.getTrailingCommentRanges(text, node.pos) ?? [])),
      ...(ts.getLeadingCommentRanges(text, node.pos) ?? []),
    ].map(({ pos, end }) => ({ pos, end, text: text.slice(pos, end) }));
    tokens.push({ from, start, comments, text: text.slice(start, node.end) });
  };
  visit(source);
  return tokens;
}

/** The comments of `text`, in order. */
const commentsOf = (text, fileName = "file.js") =>
  tokensOf(text, fileName).flatMap(({ comments }) => comments.map((comment) => comment.text));

/** What must not change: the tokens, the marks before each, and where a line ends. */
const meaningOf = (text, fileName) =>
  tokensOf(text, fileName).map((token, index) => [
    token.text,
    index > 0 && LINE_BREAK.test(text.slice(token.from, token.start)),
    ...token.comments.map((comment) => comment.text).filter(isKept),
  ]);

/** `text` without the comments that no tool reads. */
function stripComments(text, fileName = "file.js") {
  let output = "";
  let copied = 0;
  for (const { from, start, comments } of tokensOf(text, fileName)) {
    // The space around each run of removed comments, up to the next kept
    // comment or token, becomes one line break and its indent, or one space.
    for (let i = 0; i < comments.length; i++) {
      if (isKept(comments[i].text)) continue;
      const gapStart = i === 0 ? from : comments[i - 1].end;
      while (i + 1 < comments.length && !isKept(comments[i + 1].text)) i++;
      const gapEnd = i + 1 < comments.length ? comments[i + 1].pos : start;
      const indent = /[^\S\n\r\u2028\u2029]*$/.exec(text.slice(comments[i].end, gapEnd))[0];
      output += text.slice(copied, gapStart);
      if (gapStart > 0)
        output += LINE_BREAK.test(text.slice(gapStart, gapEnd)) ? `\n${indent}` : " ";
      copied = gapEnd;
    }
  }
  output += text.slice(copied);
  if (JSON.stringify(meaningOf(output, fileName)) !== JSON.stringify(meaningOf(text, fileName))) {
    throw new Error(
      `[strip-comments] ${fileName} would change in more than its comments. Fix stripComments() in packages/micro/scripts/strip-comments.js.`,
    );
  }
  return output;
}

/** Strips every .js and .mjs file under `directory`, in place. */
function stripDirectory(directory) {
  const files = fs
    .readdirSync(directory, { recursive: true })
    .map((name) => path.join(directory, name));
  const map = files.find((file) => file.endsWith("js.map"));
  if (map) {
    throw new Error(
      `[strip-comments] ${map}: a source map would point at the wrong lines after its file is stripped. Turn off sourceMap in tsconfig.esm.json, or make this script update the map.`,
    );
  }
  let before = 0;
  let after = 0;
  for (const file of files.filter((name) => /\.m?js$/.test(name))) {
    const text = fs.readFileSync(file, "utf8");
    if (commentsOf(text, file).some((comment) => /sourceMappingURL=data:/.test(comment))) {
      throw new Error(
        `[strip-comments] ${file} has an inline source map, which would point at the wrong lines. Turn off inlineSourceMap in tsconfig.esm.json.`,
      );
    }
    const stripped = stripComments(text, file);
    if (stripped !== text) fs.writeFileSync(file, stripped);
    before += Buffer.byteLength(text);
    after += Buffer.byteLength(stripped);
  }
  const kib = (bytes) => `${(bytes / 1024).toFixed(1)} KiB`;
  process.stdout.write(
    `[strip-comments] ${directory}: ${kib(before)} -> ${kib(after)} of JavaScript\n`,
  );
}

module.exports = { commentsOf, isKept, stripComments, stripDirectory };
