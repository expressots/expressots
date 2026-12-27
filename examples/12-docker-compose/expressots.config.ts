// Read by the expressots CLI: where the source is, and how it names new files.
const config = {
    entryPoint: "main",
    sourceRoot: "src",
    scaffoldPattern: "kebab-case",
    opinionated: true,
} as const;

export default config;
