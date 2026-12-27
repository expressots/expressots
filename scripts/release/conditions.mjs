/**
 * What a new major version has to prove before it is released.
 *
 * The results are in docs/release-conditions.json; .changeset/README.md says
 * how to write them. This file decides whether they are there, reach their
 * goals and still describe what is released. It takes `run` as steps.mjs does.
 */
import fs from "node:fs";
import path from "node:path";

export const FILE = "docs/release-conditions.json";

const NODES = [22, 24, 26];
const ROUTES = ["plain", "guarded"];
const NAMES = {
  hono: "Hono",
  express: "Express",
  nestjs: "NestJS",
  fastify: "Fastify",
  baseline: "commit dfd805ef5",
};
/** v5 may need this much more than Express for the build tasks. */
const TOKENS_OVER_EXPRESS = 25;

/** What decides what npm serves: the source, and how it is built. */
const shipped = (...names) =>
  names.flatMap((name) => [
    `packages/${name}/src`,
    `packages/${name}/scripts`,
    `packages/${name}/tsconfig*.json`,
    `packages/${name}/package.json`,
  ]);
const V5 = shipped("core", "micro");
/** What an agent reads before it writes v5 code. */
const AGENT_TEXTS = [
  "llms.txt",
  "packages/core/llms.txt",
  "templates/micro/AGENTS.md",
  "templates/v5-preview/AGENTS.md",
  "templates/v5-preview/docs/agents.md",
];

/**
 * `paths`: a change there makes the result out of date.
 * `misses`: what does not reach the goal, as { goal, text, percent }. An
 * acceptance can cover a miss that has a goal; a miss without one has to go.
 */
const CONDITIONS = {
  speed: {
    paths: V5,
    misses: speedMisses,
    how: `Measure the plain and the guarded route on Node ${NODES.join(", ")} with expressots/benchmark`,
  },
  tokens: {
    paths: [...V5, ...AGENT_TEXTS],
    misses: tokenMisses,
    how: "Run the build tasks of expressots/benchmark for v5, Express, Hono and NestJS",
  },
  security: {
    paths: [
      ...V5,
      ...shipped("compat", "adapter-express", "cli", "shared"),
      "templates",
    ],
    misses: reviewMisses,
    how: "Have the final v5 reviewed",
  },
  ai: {
    paths: [...V5, ...AGENT_TEXTS, "packages/cli/src"],
    misses: reviewMisses,
    how: "Have every failure, llms.txt, AGENTS.md, check, inspect and describe() of the final v5 reviewed",
  },
};

/**
 * The major version that this version is, or is a candidate for: 5.0.0 for
 * 5.0.0 and 5.0.0-rc.1. Undefined for 5.0.1, 5.1.0-rc.1 and all of 4.x.
 */
export const majorAhead = (version) =>
  version.match(/^((?:[5-9]|[1-9]\d+)\.0\.0)(?:-|$)/)?.[1];

// ------------------------------------------------------------------ goals
const isNumber = (value) => Number.isFinite(value) && value > 0;

/** By how many percent v5 is worse than the other; below 0 it is better. */
const worseBy = (v5, other, higherIsBetter) =>
  ((higherIsBetter ? other - v5 : v5 - other) / other) * 100;

function speedMisses({ unit, noisePercent, measurements }) {
  const units = { "requests/s": true, "µs/request": false };
  if (!(unit in units))
    return [{ text: `"unit" is not one of ${Object.keys(units).join(", ")}` }];
  if (!(noisePercent >= 0)) return [{ text: '"noisePercent" is missing' }];

  return NODES.flatMap((node) =>
    ROUTES.flatMap((route) => {
      const where = `Node ${node}, ${route} route`;
      const rows = (measurements ?? []).filter(
        (row) => row.node === node && row.route === route,
      );
      if (rows.length !== 1)
        return [{ text: `${where}: ${rows.length ? "two rows" : "missing"}` }];
      const [row] = rows;
      const absent = ["expressots", ...Object.keys(NAMES)].filter(
        (name) => !isNumber(row[name]),
      );
      if (absent.length)
        return [{ text: `${where}: no number for ${absent.join(", ")}` }];

      return Object.keys(NAMES).flatMap((goal) => {
        const percent = worseBy(row.expressots, row[goal], units[unit]);
        const reached =
          goal === "baseline" ? percent <= noisePercent : percent < 0;
        if (reached) return [];
        const text = `${where}: ${percent.toFixed(1)}% behind ${NAMES[goal]}`;
        return [{ goal, percent, text }];
      });
    }),
  );
}

function tokenMisses({ numbers = {} }) {
  const absent = ["expressots", "express", "hono", "nestjs"].filter(
    (name) => !isNumber(numbers[name]),
  );
  if (absent.length) return [{ text: `no number for ${absent.join(", ")}` }];
  const percent = worseBy(numbers.expressots, numbers.express, false);
  if (percent <= TOKENS_OVER_EXPRESS) return [];
  const text = `${percent.toFixed(1)}% over Express, the goal is ${TOKENS_OVER_EXPRESS}%`;
  return [{ goal: "express", percent, text }];
}

/** Nothing more is said: this output may be copied to a public place. */
function reviewMisses({ outcome }) {
  return outcome === "passed" ? [] : [{ text: "not yet reviewed" }];
}

// ---------------------------------------------------------------- entries
const isCommit = (value) => /^[0-9a-f]{7,40}$/.test(value);
const isDate = (value) => /^\d{4}-\d\d-\d\d$/.test(value);
const isText = (value) => typeof value === "string" && value.trim() !== "";

/** What an entry has to have and does not. */
function gaps(entry, wanted, root) {
  const valid = {
    against: isText,
    reason: isText,
    commit: isCommit,
    date: isDate,
    upToPercent: isNumber,
    evidence: (value) =>
      isText(value) &&
      (value.startsWith("https://") || fs.existsSync(path.join(root, value))),
  };
  return wanted.filter((key) => !valid[key](entry?.[key]));
}

/** The acceptance that covers a miss. It ends at the percentage it names. */
const acceptanceOf = ({ goal, percent }, accepted, root) =>
  accepted.find(
    (entry) =>
      goal !== undefined &&
      entry.goal === goal &&
      !gaps(entry, ["date", "reason", "upToPercent"], root).length &&
      percent <= entry.upToPercent,
  );

// ------------------------------------------------------------ out of date
/** A version or a range, also behind `workspace:` or in an alias. */
const VERSION =
  /^((?:npm|workspace):(?:@expressots\/[\w-]+@)?)?[\^~<>=]*(?:[\d*][\w.+*-]*)?$/;

/**
 * package.json without what a release writes: its own version, and those of
 * @expressots/*. A new or removed package, another alias or an address stays.
 */
function withoutVersions(text) {
  const pkg = JSON.parse(text);
  delete pkg.version;
  for (const section of [
    "dependencies",
    "devDependencies",
    "peerDependencies",
    "optionalDependencies",
  ])
    for (const [name, spec] of Object.entries(pkg[section] ?? {}))
      if (name.startsWith("@expressots/"))
        pkg[section][name] = spec.replace(VERSION, "$1*");
  return JSON.stringify(pkg);
}

/** What counts of a file in a commit; undefined when it is not there. */
function content(run, commit, file) {
  let text;
  try {
    text = run("git", ["show", `${commit}:${file}`]);
  } catch {
    return undefined;
  }
  if (file === "packages/compat/src/framework-version.ts")
    return text.replace(/(FRAMEWORK_VERSION = )"[\w.-]+"/, "$1");
  try {
    return withoutVersions(text);
  } catch {
    return text; // not JSON that npm could read
  }
}

/** The files that a release changes itself. */
const isPinned = (file) =>
  /(^|\/)package\.json$/.test(file) ||
  file === "packages/compat/src/framework-version.ts";

/** The files below `paths` that differ between a commit and HEAD. */
function changedSince(commit, paths, run) {
  return run("git", [
    "diff",
    "--name-only",
    "--no-renames",
    commit,
    "HEAD",
    "--",
    ...paths,
    ":(exclude,glob)**/*.spec.ts",
    ":(exclude,glob)**/*.spec/**",
    ":(exclude,glob)**/__snapshots__/**",
  ])
    .split("\n")
    .filter(Boolean)
    .filter(
      (file) =>
        !isPinned(file) ||
        content(run, commit, file) !== content(run, "HEAD", file),
    );
}

/** Why the result does not describe HEAD: { text, fix }, or undefined. */
function outOfDate({ name, result, paths, root, run }) {
  const lookedAt = result.lookedAt ?? [];
  for (const entry of lookedAt) {
    const missing = gaps(entry, ["commit", "date", "reason"], root);
    if (missing.length)
      return {
        text: `an entry of "lookedAt" has no valid ${missing.join(", ")}`,
        fix: `Correct it in ${FILE}`,
      };
  }
  const { commit } = lookedAt.at(-1) ?? result;
  let files;
  try {
    run("git", ["cat-file", "-e", `${commit}^{commit}`]);
    files = changedSince(commit, paths, run);
  } catch {
    return {
      text: `commit ${commit} is not in this repository`,
      fix: `git fetch origin, or name a commit of main in ${FILE}`,
    };
  }
  if (!files.length) return undefined;
  const more = files.length > 3 ? ` and ${files.length - 3} more` : "";
  return {
    text: `out of date, changed since ${commit.slice(0, 9)}: ${files.slice(0, 3).join(", ")}${more}`,
    fix:
      `See the changes: git diff ${commit} HEAD -- ${paths.map((p) => `'${p}'`).join(" ")}\n` +
      `If they do not matter for "${name}", add { "commit", "date", "reason" } to its "lookedAt" in ${FILE}, with the commit you looked at. If they do, get a new result`,
  };
}

// ----------------------------------------------------------------- checks
function checkCondition({ name, entry, root, run }) {
  const { paths, misses, how } = CONDITIONS[name];
  const add = `${how}, and write the result to "${name}" in ${FILE}`;
  const result = entry?.result;
  if (!result) {
    const review = misses === reviewMisses;
    const detail = review ? "not yet reviewed" : "missing";
    return { name, ok: false, detail, fix: add };
  }

  const missing = gaps(result, ["against", "evidence", "date", "commit"], root);
  if (missing.length)
    return {
      name,
      ok: false,
      detail: `the result has no valid ${missing.join(", ")}`,
      fix: `Correct "${name}" in ${FILE}`,
    };

  const covered = [];
  const open = [];
  for (const miss of misses(result)) {
    const acceptance = acceptanceOf(miss, entry.accepted ?? [], root);
    if (acceptance)
      covered.push(`${miss.text} (accepted on ${acceptance.date})`);
    else open.push(miss);
  }
  const old = outOfDate({ name, result, paths, root, run });
  if (!open.length && !old) {
    const at = `${result.commit.slice(0, 9)}, ${result.date}, ${result.evidence}`;
    const looked = (result.lookedAt ?? []).map(
      ({ commit, date }) =>
        `changes up to ${commit.slice(0, 9)} looked at on ${date}`,
    );
    return { name, ok: true, detail: [at, ...covered, ...looked].join("; ") };
  }

  const acceptable = open.some(({ goal }) => goal);
  return {
    name,
    ok: false,
    detail: [...open.map(({ text }) => text), ...(old ? [old.text] : [])].join(
      "; ",
    ),
    fix: [
      open.length && add,
      acceptable &&
        `Or the maintainer accepts the miss: { "goal": "${open.find(({ goal }) => goal).goal}", "upToPercent", "date", "reason" } in its "accepted"`,
      old?.fix,
    ]
      .filter(Boolean)
      .join("\n"),
  };
}

/**
 * `pnpm audit` for everything that is installed with the packages. It names
 * only one of the paths to a package, and that can start at a private app
 * where a published package has the same dependency: so no path is left out.
 */
function audit(run) {
  const name = "pnpm audit";
  let output;
  try {
    output = run("pnpm", ["audit", "--prod", "--json"]);
  } catch (error) {
    output = `${error.stdout ?? ""}`; // it exits 1 when it finds something
  }
  let advisories;
  try {
    advisories = JSON.parse(output).advisories;
  } catch {
    // Handled below, with the answers that are no result.
  }
  if (!advisories)
    return {
      name,
      ok: false,
      detail: "npm gave no answer",
      fix: "See why: pnpm audit --prod",
    };
  const found = Object.values(advisories).map(
    (a) => `${a.module_name} (${a.severity}, ${a.github_advisory_id})`,
  );
  if (!found.length)
    return { name, ok: true, detail: "no known vulnerability" };
  return {
    name,
    ok: false,
    detail: found.join(", "),
    fix: "See the paths with pnpm audit --prod, and update to a patched version",
  };
}

/** Every condition of the major version, as { name, ok, detail, fix }. */
export function checkConditions({ version, root, run }) {
  const names = Object.keys(CONDITIONS);
  let file;
  let problem;
  try {
    file = JSON.parse(fs.readFileSync(path.join(root, FILE), "utf8"));
    if (file.version !== version)
      problem = {
        detail: `${FILE} is about v${file.version}`,
        fix: `Start it again for v${version}: "result": null and no acceptance`,
      };
  } catch (error) {
    problem = {
      detail: `${FILE} cannot be read: ${error.message}`,
      fix: `git log -- ${FILE}`,
    };
  }
  const checks = problem
    ? names.map((name) => ({ name, ok: false, ...problem }))
    : names.map((name) =>
        checkCondition({ name, entry: file.conditions?.[name], root, run }),
      );
  return [...checks, audit(run)];
}

/**
 * The stage of index.mjs. Shows the conditions of a major version and of its
 * candidates, and nothing for another version. Returns false when `version`
 * may not be released.
 *
 * @param enforce false: a report, or a release that npm has in part already
 */
export function conditionsStage({
  version,
  enforce,
  root,
  run,
  header,
  record,
  log = console.log,
}) {
  const major = majorAhead(version);
  if (!major) return true;
  header(`Conditions of v${major}`);
  const stops = enforce && version === major;
  const checks = checkConditions({ version: major, root, run });
  for (const { name, ok, detail, fix } of checks) {
    const status = ok ? "pass" : stops ? "fail" : "warn";
    record("conditions", name, status, detail);
    if (!ok) log(fix.replace(/^/gm, "      "));
  }
  const left = checks.filter(({ ok }) => !ok).map(({ name }) => name);
  if (!left.length) return true;
  log(`  v${major} is not released without: ${left.join(", ")}.`);
  return !stops;
}
