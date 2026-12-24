/**
 * Code Analysis Tool
 * Analyzes ExpressoTS code for issues and improvement suggestions
 */

import * as fs from "fs";
import type {
  CodeAnalysisResult,
  CodeIssue,
  CodeSuggestion,
} from "../types/index.js";

/** Analyze a file for issues and suggestions */
export function analyzeCode(filePath: string): CodeAnalysisResult {
  let content: string;
  try {
    content = fs.readFileSync(filePath, "utf-8");
  } catch {
    return {
      file: filePath,
      issues: [{ type: "error", message: `Could not read file: ${filePath}` }],
      suggestions: [],
    };
  }

  const issues: CodeIssue[] = [];
  const suggestions: CodeSuggestion[] = [];
  const lines = content.split("\n");

  // Run all analyzers
  analyzeImports(content, lines, issues, suggestions);
  analyzeSecurityPatterns(content, lines, issues, suggestions);
  analyzePerformancePatterns(content, lines, issues, suggestions);
  analyzeBestPractices(content, lines, issues, suggestions);
  analyzeExpressoTSPatterns(content, lines, issues, suggestions);

  return { file: filePath, issues, suggestions };
}

/** Analyze import statements */
function analyzeImports(
  content: string,
  _lines: string[],
  issues: CodeIssue[],
  _suggestions: CodeSuggestion[],
): void {
  // Check for unused imports (simple heuristic)
  const importRegex = /import\s+\{([^}]+)\}\s+from\s+['"]([^'"]+)['"]/g;
  const words = content.match(/[\w$]+/g) ?? [];
  let match;

  while ((match = importRegex.exec(content)) !== null) {
    const imports = match[1]
      .split(",")
      .map((i) => i.trim().replace(/^type\s+/, ""));
    const fromModule = match[2];

    for (const imp of imports) {
      // `A as B` is used as B
      const cleanName = imp.split(/\s+as\s+/).pop() ?? "";
      if (!cleanName) continue;
      const occurrences = words.filter((word) => word === cleanName).length;

      if (occurrences === 1) {
        const line = getLineNumber(content, match.index);
        issues.push({
          type: "warning",
          message: `Potentially unused import: ${cleanName}`,
          line,
          rule: "no-unused-imports",
        });
      }
    }

    // Long relative paths have an alias in the application template
    if (fromModule.startsWith("./") || fromModule.startsWith("../")) {
      if (fromModule.includes("..") && fromModule.split("..").length > 3) {
        issues.push({
          type: "info",
          message:
            "Deep relative import. Use an alias of tsconfig.json, such as @useCases/*, @providers/* or @entities/* (jest.config.ts repeats them).",
          line: getLineNumber(content, match.index),
          rule: "prefer-path-alias",
        });
      }
    }
  }
}

/** Analyze security patterns */
function analyzeSecurityPatterns(
  content: string,
  _lines: string[],
  issues: CodeIssue[],
  _suggestions: CodeSuggestion[],
): void {
  // Check for hardcoded secrets
  const secretPatterns = [
    { pattern: /password\s*[:=]\s*['"][^'"]+['"]/gi, name: "password" },
    { pattern: /api[_-]?key\s*[:=]\s*['"][^'"]+['"]/gi, name: "API key" },
    { pattern: /secret\s*[:=]\s*['"][^'"]+['"]/gi, name: "secret" },
    { pattern: /token\s*[:=]\s*['"][^'"]+['"]/gi, name: "token" },
  ];

  for (const { pattern, name } of secretPatterns) {
    let match;
    while ((match = pattern.exec(content)) !== null) {
      // Skip if it looks like a type or parameter
      if (!match[0].includes("process.env")) {
        issues.push({
          type: "error",
          message: `Possible hardcoded ${name}. Read it from process.env: src/env.ts loads .env with loadEnvSync(). Do not commit .env.`,
          line: getLineNumber(content, match.index),
          rule: "no-hardcoded-secrets",
        });
      }
    }
  }

  // Check for SQL injection risk
  if (content.includes("query(") || content.includes("execute(")) {
    const templateLiteralRegex = /(?:query|execute)\s*\(\s*`[^`]*\$\{/g;
    let match;
    while ((match = templateLiteralRegex.exec(content)) !== null) {
      issues.push({
        type: "error",
        message:
          "Potential SQL injection: pass the values as parameters of the query, not in a template literal.",
        line: getLineNumber(content, match.index),
        rule: "no-sql-injection",
      });
    }
  }

  // A body nobody checks
  const bareBody = /@body\s*\(/g;
  let match;
  while ((match = bareBody.exec(content)) !== null) {
    issues.push({
      type: "warning",
      message:
        "@body() leaves the body unchecked, whatever its type says (EXP3001). Name a zod schema: @validatedBody(Schema), and a body that breaks it is answered with 400.",
      line: getLineNumber(content, match.index),
      rule: "validate-body",
    });
  }
}

/** Analyze performance patterns */
function analyzePerformancePatterns(
  content: string,
  _lines: string[],
  issues: CodeIssue[],
  suggestions: CodeSuggestion[],
): void {
  // Check for N+1 query patterns
  const forLoopWithAwait =
    /for\s*\([^)]+\)\s*\{[^}]*await\s+(?:this\.)?\w+\.(find|get|fetch|query)/g;
  let match;
  while ((match = forLoopWithAwait.exec(content)) !== null) {
    issues.push({
      type: "warning",
      message:
        "Potential N+1 query: if this reads the database, ask for all the ids in one query instead of one query per turn of the loop.",
      line: getLineNumber(content, match.index),
      rule: "no-n-plus-one",
    });
  }

  // Check for large response without pagination
  if (content.includes("findAll") || content.includes("find({})")) {
    if (
      !content.includes("limit") &&
      !content.includes("take") &&
      !content.includes("pagination")
    ) {
      suggestions.push({
        type: "performance",
        message:
          "findAll without a limit returns every row, and there will be more of them",
        fix: "Take a limit and a cursor from the query, checked with @validatedQuery(Schema) and with a maximum",
      });
    }
  }
}

/** Analyze general best practices */
function analyzeBestPractices(
  content: string,
  _lines: string[],
  issues: CodeIssue[],
  _suggestions: CodeSuggestion[],
): void {
  // Check for console.log in production code
  if (content.includes("console.log")) {
    const consoleRegex = /console\.log\(/g;
    let match;
    while ((match = consoleRegex.exec(content)) !== null) {
      issues.push({
        type: "warning",
        message:
          'Use Logger from "@expressots/core" and not console.log: new Logger().withContext("Name").',
        line: getLineNumber(content, match.index),
        rule: "no-console-log",
      });
    }
  }

  // Check for any type usage
  const anyTypeRegex = /:\s*any(?:\s|;|,|\)|\])/g;
  let match;
  while ((match = anyTypeRegex.exec(content)) !== null) {
    issues.push({
      type: "warning",
      message:
        "Avoid the type any. Use the real type, or unknown and check it.",
      line: getLineNumber(content, match.index),
      rule: "no-explicit-any",
    });
  }
}

/** Analyze ExpressoTS-specific patterns */
function analyzeExpressoTSPatterns(
  content: string,
  _lines: string[],
  issues: CodeIssue[],
  _suggestions: CodeSuggestion[],
): void {
  let match;
  const isController = content.includes("@controller(");

  // Check for proper decorator usage
  if (
    !isController &&
    (match = /^\s*(?:export\s+)?class\s+\w+Controller\b/m.exec(content))
  ) {
    issues.push({
      type: "warning",
      message:
        'A controller needs @controller("/path") from "@expressots/adapter-express", and a module that lists it.',
      line: getLineNumber(content, match.index + match[0].search(/\S/)),
      rule: "require-controller-decorator",
    });
  }

  if (!isController) return;

  // Check for proper dependency injection
  const newService = /new\s+(\w+(?:Service|UseCase|Repository))\s*\(/g;
  while ((match = newService.exec(content)) !== null) {
    issues.push({
      type: "warning",
      message: `Let the container create it: @provide(${match[1]}) on the class and @inject(${match[1]}) in the constructor of the controller.`,
      line: getLineNumber(content, match.index),
      rule: "prefer-di",
    });
  }

  // A refusal or a failure written by hand misses what the framework adds
  const errorStatus =
    /\bres(?:ponse)?\s*\.\s*(?:status|sendStatus)\s*\(\s*([45]\d\d)\s*\)/g;
  while ((match = errorStatus.exec(content)) !== null) {
    const refusal = match[1] === "401" || match[1] === "403";
    issues.push({
      type: "warning",
      message: refusal
        ? `Let a guard answer ${match[1]}: @RequireAuthentication() or @RequireRoles("admin"). It runs before the handler. Where the handler itself refuses, as a sign-in does, throw new AppError(message, ${match[1]}).`
        : `Throw new AppError(message, ${match[1]}) and let the error handler answer: setErrorHandler({ problemJson: true }), or your own exception filter.`,
      line: getLineNumber(content, match.index),
      rule: refusal ? "use-guards" : "use-error-handler",
    });
  }
}

/** Get line number for a position in content */
function getLineNumber(content: string, position: number): number {
  const lines = content.substring(0, position).split("\n");
  return lines.length;
}
