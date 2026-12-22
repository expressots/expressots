// Read by the expressots CLI. preview: "v5" makes `expressots generate`
// write v5 code (@expressots/core/next) in feature folders under src/.
const config = {
    entryPoint: "main",
    sourceRoot: "src",
    scaffoldPattern: "kebab-case",
    opinionated: true,
    preview: "v5",
} as const;

export default config;
