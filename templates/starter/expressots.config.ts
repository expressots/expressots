// Read by the expressots CLI: `expressots generate` writes feature folders
// under src/.
const config = {
    entryPoint: "main",
    sourceRoot: "src",
    scaffoldPattern: "kebab-case",
    opinionated: true,
} as const;

export default config;
