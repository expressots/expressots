/**
 * Test Generator Tool
 * Generates unit, integration and e2e tests, in Jest, for ExpressoTS classes.
 * What cannot be known from the source is an `it.todo()`: Jest reports it as
 * to do, never as passed.
 */

import * as fs from "fs";
import * as path from "path";
import type { GenerateTestOptions, GeneratedCode } from "../types/index.js";
import { TEST_PREFIX, toCamelCase } from "./names.js";
import { testAppOptions } from "./test-app-options.js";

/** Generate tests for a file, given by its path in the project */
export function generateTest(
  options: GenerateTestOptions,
  projectRoot: string = process.cwd(),
): GeneratedCode {
  const { targetFile, testType, outputDir = "test" } = options;

  let content: string;
  try {
    content = fs.readFileSync(path.resolve(projectRoot, targetFile), "utf-8");
  } catch {
    return { files: [], summary: `Could not read file: ${targetFile}` };
  }

  const target = findClass(content);
  if (!target) {
    return {
      files: [],
      summary: `Could not find an exported class in: ${targetFile}`,
    };
  }

  const { className } = target;
  const isController = content.includes("@controller(");
  if (testType === "e2e" && !isController) {
    return {
      files: [],
      summary: `${className} has no routes to request. Ask for the e2e test of a controller, or for an integration test of ${className}.`,
    };
  }

  const lower = className.toLowerCase();
  const testPath =
    testType === "unit"
      ? `${outputDir}/${lower}.spec.ts`
      : `${outputDir}/${testType}/${lower}.${testType}.spec.ts`;
  const from = path.dirname(path.resolve(projectRoot, testPath));
  const importPath = (file: string): string => {
    const relative = path
      .relative(from, path.resolve(projectRoot, file))
      .replace(/\\/g, "/")
      .replace(/\.ts$/, "");
    return relative.startsWith(".") ? relative : `./${relative}`;
  };

  let test: string;
  if (testType === "unit") {
    test = unitTest(target, content, targetFile, importPath);
  } else if (isController) {
    test = httpTest(target, testType, importPath, appLifecycle(projectRoot));
  } else {
    test = integrationTest(
      target,
      targetFile,
      importPath,
      appLifecycle(projectRoot),
    );
  }
  const todos = test.split("it.todo(").length - 1;

  return {
    files: [{ path: testPath, content: test, action: "create" }],
    summary: `Generated ${testType} tests for ${className}: ${test.split(" it(").length - 1} to run, ${todos} it.todo to write`,
  };
}

interface TargetClass {
  className: string;
  /** The decorators and what else stands before the class */
  header: string;
  body: string;
  methods: string[];
}

/** The exported class: the decorated one, when a file has several */
function findClass(content: string): TargetClass | null {
  const classes = [...content.matchAll(/^[ \t]*export\s+class\s+(\w+)/gm)];
  if (classes.length === 0) return null;
  const header = (index: number): string => {
    const previous = index === 0 ? 0 : (classes[index - 1].index ?? 0);
    return content.slice(previous, classes[index].index);
  };
  const decorated = classes.findIndex((_, index) =>
    /^@(controller|provide\w*)\(/m.test(header(index)),
  );
  const index = Math.max(decorated, 0);
  const body = content.slice(classes[index].index, classes[index + 1]?.index);
  return {
    className: classes[index][1],
    header: header(index),
    body,
    methods: publicMethods(body),
  };
}

/** The position after the parenthesis that closes the one at `open` */
function afterParen(content: string, open: number): number {
  let depth = 0;
  for (let i = open; i < content.length; i++) {
    if (content[i] === "(") depth++;
    if (content[i] === ")" && --depth === 0) return i + 1;
  }
  return content.length;
}

const STATEMENTS = new Set([
  "constructor",
  "if",
  "for",
  "while",
  "switch",
  "catch",
  "function",
]);

function publicMethods(body: string): string[] {
  const methods = new Set<string>();
  for (const match of body.matchAll(
    /^[ \t]+((?:(?:public|override|async)\s+)*)(\w+)\s*\(/gm,
  )) {
    const end = afterParen(body, (match.index ?? 0) + match[0].length - 1);
    // A call ends with `;`, a method goes on with its type or its body.
    if (
      !STATEMENTS.has(match[2]) &&
      /^\s*(?::[^;=]*)?\{/.test(body.slice(end))
    ) {
      methods.add(match[2]);
    }
  }
  return [...methods];
}

/** `@inject(Token)` that mockProvider() does not find by the type of a constructor parameter */
function otherDependencies(body: string): string[] {
  const start = body.search(/^[ \t]+constructor\s*\(/m);
  const end = start === -1 ? -1 : afterParen(body, body.indexOf("(", start));
  const tokens = new Set<string>();
  for (const match of body.matchAll(
    /@inject\(\s*([\w.]+|"[^"]*"|'[^']*')\s*\)\s*(?:(?:public|private|protected|readonly)\s+)*\w+[!?]?\s*:\s*(\w+)/g,
  )) {
    const inConstructor =
      (match.index ?? 0) > start && (match.index ?? 0) < end;
    if (!inConstructor || match[1] !== match[2]) tokens.add(match[1]);
  }
  return [...tokens];
}

/** The import of a token, written for the test file */
function importOf(
  token: string,
  content: string,
  targetFile: string,
  importPath: (file: string) => string,
): string | undefined {
  if (/^["']/.test(token)) return undefined;
  const name = token.split(".")[0];
  for (const match of content.matchAll(
    /import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+['"]([^'"]+)['"]/g,
  )) {
    if (match[1].split(",").some((item) => item.trim() === name)) {
      const from = match[2].startsWith(".")
        ? importPath(path.join(path.dirname(targetFile), match[2]))
        : match[2];
      return `import { ${name} } from "${from}";`;
    }
  }
  return `import { ${name} } from "${importPath(targetFile)}";`;
}

const importsOfClass = (className: string, from: string): string =>
  `import { ${className} } from "${from}";`;

function unitTest(
  { className, body, methods }: TargetClass,
  content: string,
  targetFile: string,
  importPath: (file: string) => string,
): string {
  const camel = toCamelCase(className);
  const others = otherDependencies(body);
  const imports = [
    importsOfClass(className, importPath(targetFile)),
    ...others.map((token) => importOf(token, content, targetFile, importPath)),
  ].filter((line) => line !== undefined);

  return `import { mockProvider } from "@expressots/core/testing";
${[...new Set(imports)].join("\n")}

describe("${className}", () => {
    let ${camel}: ${className};

    beforeEach(() => {
        // A dependency typed by its class in the constructor is mocked. Give its
        // methods their answers with \`mocks: { ClassName: { method } }\`.
        ({ service: ${camel} } = mockProvider(
            ${className} as new (...args: Array<unknown>) => ${className},
            {
                additionalBindings: [${others
                  .map(
                    (token) =>
                      `\n                    { provide: ${token}, useValue: {} },`,
                  )
                  .join("")}${others.length > 0 ? "\n                " : ""}],
            },
        ));
    });

    it("is created with its dependencies mocked", () => {
        expect(${camel}).toBeInstanceOf(${className});
    });
${methods.map((method) => `\n    it.todo("${method}()");`).join("")}
});
`;
}

/** The lifecycle of the application under test */
const appLifecycle = (
  projectRoot: string,
): string => `    let testApp: TestAppResult;

    beforeAll(async () => {
        // Pass \`env\` for the variables the application asks for at start.
        testApp = await createTestApp(App, ${testAppOptions(projectRoot)});
    });

    afterAll(async () => {
        await testApp.cleanup();
    });
`;

const TEST_APP_IMPORTS = `import { createTestApp, type TestAppResult } from "@expressots/core/testing";`;

function integrationTest(
  { className, methods }: TargetClass,
  targetFile: string,
  importPath: (file: string) => string,
  lifecycle: string,
): string {
  return `${TEST_APP_IMPORTS}
import { App } from "${importPath("src/app")}";
${importsOfClass(className, importPath(targetFile))}

describe("${className} (integration)", () => {
${lifecycle}
    it("is created by the application with its real dependencies", () => {
        expect(testApp.container.get(${className})).toBeInstanceOf(
            ${className},
        );
    });
${methods.map((method) => `\n    it.todo("${method}()");`).join("")}
});
`;
}

interface Route {
  verb: string;
  path: string;
  args: string;
  decorators: string;
}

function routesOf({ header, body }: TargetClass): Route[] {
  const base = /@controller\(\s*["'`]([^"'`]*)["'`]/.exec(header)?.[1] ?? "";
  const routes: Route[] = [];
  let previousEnd = body.indexOf("{");
  for (const match of body.matchAll(
    /@(Get|Post|Put|Patch|Delete)\s*\(\s*(?:["'`]([^"'`]*)["'`])?/g,
  )) {
    // Past the decorators after this one, to the name of the method.
    let end = afterParen(body, body.indexOf("(", match.index));
    let next: RegExpExecArray | null;
    while ((next = /^\s*@\w+\s*\(/.exec(body.slice(end)))) {
      end = afterParen(body, end + next[0].length - 1);
    }
    const open = body.indexOf("(", end);
    const argsEnd = afterParen(body, open);
    const joined = `/${base}/${match[2] ?? ""}`.replace(/\/+/g, "/");
    routes.push({
      verb: match[1].toUpperCase(),
      path: joined.length > 1 ? joined.replace(/\/$/, "") : joined,
      args: body.slice(open, argsEnd),
      decorators: body.slice(previousEnd, open),
    });
    previousEnd = argsEnd;
  }
  return routes;
}

const ASKS_WHO = /@Require(?:Authentication|Roles|Permissions)\(/;
const CUSTOM_GUARD = /@(?:UseGuards|RequireOwnership)\(/;

function httpTest(
  target: TargetClass,
  testType: string,
  importPath: (file: string) => string,
  lifecycle: string,
): string {
  const { className, header } = target;

  const tests = routesOf(target).map(
    ({ verb, path: route, args, decorators }) => {
      const title = `${verb} ${route}`;
      const request = (
        assertion: string,
        send = "",
      ): string => `        await testApp.request
            .${verb.toLowerCase()}(\`\${PREFIX}${route.replace(/:\w+/g, "1")}\`)${send}
            .expectStatus(${assertion})
            .execute();`;
      const guards = header + decorators;

      if (ASKS_WHO.test(guards)) {
        return `    it("${title} refuses a caller who is not signed in", async () => {
${request("401")}
    });

    it.todo("${title} for a signed-in caller");`;
      }
      if (CUSTOM_GUARD.test(guards))
        return `    it.todo("${title} refuses who its guard refuses");`;
      if (args.includes("@validatedBody(")) {
        return `    it("${title} refuses a body that breaks its schema", async () => {
${request("400", "\n            .send([])")}
    });

    it.todo("${title} with a body that satisfies its schema");`;
      }
      if (
        verb === "GET" &&
        !/:|\*/.test(route) &&
        !/@validated/.test(args) &&
        !decorators.includes("@Http(")
      ) {
        return `    it("${title} answers 200", async () => {
${request("200")}
    });`;
      }
      return `    it.todo("${title}");`;
    },
  );

  return `${TEST_APP_IMPORTS.replace(" expect,", "")}
import { App } from "${importPath("src/app")}";

${TEST_PREFIX}

describe("${className} (${testType})", () => {
${lifecycle}
${tests.join("\n\n")}
});
`;
}
