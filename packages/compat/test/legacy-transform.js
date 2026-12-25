/**
 * Compiles v4's own sources with the legacy decorators they are written in,
 * where a spec under standard decorators imports them. ts-jest keeps one
 * compiler for a whole Jest config, so it cannot do both.
 */
const ts = require("typescript");
const { compilerOptions } = ts.parseConfigFileTextToJson(
  "tsconfig.base.json",
  ts.sys.readFile(require.resolve("../tsconfig.base.json")),
).config;
const { options } = ts.convertCompilerOptionsFromJson(
  { ...compilerOptions, module: "commonjs", inlineSourceMap: true },
  __dirname,
);

module.exports = {
  process: (source, fileName) => ({
    code: ts.transpileModule(source, { fileName, compilerOptions: options })
      .outputText,
  }),
};
