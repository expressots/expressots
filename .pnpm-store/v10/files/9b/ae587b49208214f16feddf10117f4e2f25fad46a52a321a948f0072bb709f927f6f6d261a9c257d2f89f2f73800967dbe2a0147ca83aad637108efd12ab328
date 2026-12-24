import * as core from "@arethetypeswrong/core";
import { filterProblems, problemAffectsEntrypoint, problemAffectsResolutionKind, problemKindInfo, } from "@arethetypeswrong/core/problems";
import { allResolutionKinds, getResolutionOption, groupProblemsByKind } from "@arethetypeswrong/core/utils";
import chalk from "chalk";
import Table, {} from "cli-table3";
import { marked } from "marked";
import TerminalRenderer from "marked-terminal";
import { moduleKinds, problemFlags, resolutionKinds } from "../problemUtils.js";
import { asciiTable } from "./asciiTable.js";
export async function typed(analysis, { emoji = true, summary = true, format = "auto", ignoreRules = [], ignoreResolutions = [], verbose = false, }) {
    let output = "";
    const problems = analysis.problems.filter((problem) => !ignoreRules || !ignoreRules.includes(problemFlags[problem.kind]));
    const internalResolutionProblems = problems.filter((problem) => problem.kind === "InternalResolutionError");
    // sort resolutions with required (impacts result) first and ignored after
    const requiredResolutions = allResolutionKinds.filter((kind) => !ignoreResolutions.includes(kind));
    const ignoredResolutions = allResolutionKinds.filter((kind) => ignoreResolutions.includes(kind));
    const resolutions = requiredResolutions.concat(ignoredResolutions);
    const entrypoints = Object.keys(analysis.entrypoints);
    marked.setOptions({
        renderer: new TerminalRenderer(),
    });
    out(`${analysis.packageName} v${analysis.packageVersion}`);
    if (analysis.types.kind === "@types") {
        out(`${analysis.types.packageName} v${analysis.types.packageVersion}`);
    }
    out();
    if (Object.keys(analysis.buildTools).length) {
        out("Build tools:");
        out(Object.entries(analysis.buildTools)
            .map(([tool, version]) => {
            return `- ${tool}@${version}`;
        })
            .join("\n"));
        out();
    }
    if (ignoreRules && ignoreRules.length) {
        out(chalk.gray(` (ignoring rules: ${ignoreRules.map((rule) => `'${rule}'`).join(", ")})\n`));
    }
    if (ignoreResolutions && ignoreResolutions.length) {
        out(chalk.gray(` (ignoring resolutions: ${ignoreResolutions.map((resolution) => `'${resolution}'`).join(", ")})\n`));
    }
    if (summary) {
        const defaultSummary = marked(!emoji ? " No problems found" : " No problems found 🌟");
        const grouped = groupProblemsByKind(problems);
        const summaryTexts = Object.entries(grouped).map(([kind, kindProblems]) => {
            const info = problemKindInfo[kind];
            const affectsRequiredResolution = kindProblems.some((p) => requiredResolutions.some((r) => problemAffectsResolutionKind(p, r, analysis)));
            const isInternalResolutionError = kind === "InternalResolutionError";
            // Internal resolution errors are listed below the description instead.
            const detailsHint = info.details && !isInternalResolutionError ? ` Use \`-f json\` to see ${info.details}.` : "";
            const description = marked(`${info.description}${detailsHint} ${info.docsUrl}`);
            const details = isInternalResolutionError
                ? formatInternalResolutionErrors(kindProblems)
                : "";
            return `${affectsRequiredResolution ? "" : "(ignored per resolution) "}${emoji ? `${info.emoji} ` : ""}${description}${details}`;
        });
        out(summaryTexts.join("") || defaultSummary);
    }
    const tracedProblems = verbose ? internalResolutionProblems.filter((problem) => problem.trace.length) : [];
    if (tracedProblems.length) {
        out("Internal resolution traces:");
        for (const problem of tracedProblems) {
            out();
            out(`${describeInternalResolutionError(problem)}:`);
            out(problem.trace.map((line) => `  ${line}`).join("\n"));
        }
        out();
    }
    const entrypointNames = entrypoints.map((s) => `"${s === "." ? analysis.packageName : `${analysis.packageName}/${s.substring(2)}`}"`);
    const entrypointHeaders = entrypoints.map((s, i) => {
        const hasProblems = problems.some((p) => problemAffectsEntrypoint(p, s, analysis));
        const color = hasProblems ? "redBright" : "greenBright";
        return chalk.bold[color](entrypointNames[i]);
    });
    const getCellContents = memo((subpath, resolutionKind) => {
        var _a, _b;
        var _c;
        const ignoredPrefix = ignoreResolutions.includes(resolutionKind) ? "(ignored) " : "";
        const problemsForCell = groupProblemsByKind(filterProblems(problems, analysis, { entrypoint: subpath, resolutionKind }));
        const entrypoint = analysis.entrypoints[subpath].resolutions[resolutionKind];
        const resolution = entrypoint.resolution;
        const kinds = Object.keys(problemsForCell);
        if (kinds.length) {
            return kinds
                .flatMap((kind) => {
                const { emoji: kindEmoji, shortDescription } = problemKindInfo[kind];
                const prefix = ignoredPrefix + (emoji ? `${kindEmoji} ` : "") + shortDescription;
                if (kind !== "InternalResolutionError") {
                    return prefix;
                }
                const cellProblems = problemsForCell[kind];
                const specifiers = cellProblems.map((problem) => problem.moduleSpecifier);
                return Array.from(new Set(specifiers), (specifier) => `${prefix}: ${quote(specifier)}`);
            })
                .join("\n");
        }
        const jsonResult = !emoji ? "OK (JSON)" : "🟢 (JSON)";
        const moduleResult = entrypoint.isWildcard
            ? "(wildcard)"
            : (!emoji ? "OK " : "🟢 ") +
                moduleKinds[((_b = (_a = analysis.programInfo[getResolutionOption(resolutionKind)].moduleKinds) === null || _a === void 0 ? void 0 : _a[(_c = resolution === null || resolution === void 0 ? void 0 : resolution.fileName) !== null && _c !== void 0 ? _c : ""]) === null || _b === void 0 ? void 0 : _b.detectedKind) || ""];
        return ignoredPrefix + ((resolution === null || resolution === void 0 ? void 0 : resolution.isJson) ? jsonResult : moduleResult);
    });
    const flippedTable = format === "auto" || format === "table-flipped"
        ? new Table({
            head: [
                "",
                ...resolutions.map((kind) => chalk.reset(resolutionKinds[kind] + (ignoreResolutions.includes(kind) ? " (ignored)" : ""))),
            ],
        })
        : undefined;
    if (flippedTable) {
        entrypoints.forEach((subpath, i) => {
            flippedTable.push([
                entrypointHeaders[i],
                ...resolutions.map((resolutionKind) => getCellContents(subpath, resolutionKind)),
            ]);
        });
    }
    const table = format === "auto" || !flippedTable
        ? new Table({
            head: ["", ...entrypointHeaders],
        })
        : undefined;
    if (table) {
        resolutions.forEach((kind) => {
            table.push([resolutionKinds[kind], ...entrypoints.map((entrypoint) => getCellContents(entrypoint, kind))]);
        });
    }
    switch (format) {
        case "table":
            out(table.toString());
            break;
        case "table-flipped":
            out(flippedTable.toString());
            break;
        case "ascii":
            out(asciiTable(table));
            break;
        case "auto":
            const terminalWidth = process.stdout.columns || 133; // This looks like GitHub Actions' width
            if (table.width <= terminalWidth) {
                out(table.toString());
            }
            else if (flippedTable.width <= terminalWidth) {
                out(flippedTable.toString());
            }
            else {
                out(asciiTable(table));
            }
            break;
    }
    return output.trimEnd();
    /**
     * One line for each unresolved import. Core reports an import once per resolution option, and the CLI
     * once per entrypoint that reaches it, so merge those and list every resolution kind it fails in.
     */
    function formatInternalResolutionErrors(problems) {
        const groups = new Map();
        for (const problem of problems) {
            const key = JSON.stringify([problem.fileName, problem.moduleSpecifier]);
            let group = groups.get(key);
            if (!group) {
                groups.set(key, (group = { problem, kinds: new Set() }));
            }
            for (const kind of getVisibleResolutionKinds(problem)) {
                group.kinds.add(kind);
            }
        }
        const lines = Array.from(groups.values(), ({ problem, kinds }) => {
            const isIgnored = !requiredResolutions.some((kind) => kinds.has(kind));
            const sortedKinds = allResolutionKinds.filter((kind) => kinds.has(kind));
            return `  ${isIgnored ? "(ignored per resolution) " : ""}${describeInternalResolutionError(problem, sortedKinds)}`;
        });
        return `${lines.join("\n")}\n\n`;
    }
    function getVisibleResolutionKinds(problem) {
        return allResolutionKinds.filter((kind) => problemAffectsResolutionKind(problem, kind, analysis));
    }
    function describeInternalResolutionError(problem, kinds = getVisibleResolutionKinds(problem)) {
        return `${quote(problem.moduleSpecifier)} failed to resolve using ${kinds.join(", ")} from ${quote(problem.fileName)}`;
    }
    function out(s = "") {
        output += s + "\n";
    }
}
function memo(fn) {
    const cache = new Map();
    return (...args) => {
        const key = "" + args;
        if (cache.has(key)) {
            return cache.get(key);
        }
        const result = fn(...args);
        cache.set(key, result);
        return result;
    };
}
function quote(value) {
    return `'${value.replace(/'/g, "\\'")}'`;
}
//# sourceMappingURL=typed.js.map