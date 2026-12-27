/**
 * node --test scripts/release/conditions.test.mjs   (first part of `pnpm test`)
 *
 * Checks the conditions of a new major version in a small git repository. The
 * answer of `pnpm audit` is a stand-in, and `run` refuses every program but git.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  FILE,
  checkConditions,
  conditionsStage,
  majorAhead,
} from "./conditions.mjs";

const folders = [];
after(() =>
  folders.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })),
);

const EVIDENCE = "https://github.com/x/y/pull/1";
const ACCEPTED = {
  goal: "fastify",
  upToPercent: 7,
  date: "2026-12-27",
  reason: "r",
};

/** Six rows where v5 leads all but Fastify, which is 5% ahead. */
const measurements = () =>
  [22, 24, 26].flatMap((node) =>
    ["plain", "guarded"].map((route) => ({
      node,
      route,
      expressots: 95,
      hono: 90,
      express: 40,
      nestjs: 35,
      fastify: 100,
      baseline: 96,
    })),
  );

/** A repository whose results are all good and up to date. */
function world() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "conditions test-"));
  folders.push(root);
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: path.join(root, "none"),
    GIT_CONFIG_NOSYSTEM: "1",
  };
  const git = (...args) =>
    execFileSync("git", args, {
      cwd: root,
      env,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  };
  const commit = (changes) => {
    for (const [file, text] of Object.entries(changes)) write(file, text);
    git("add", "-A");
    git(
      "-c",
      "user.name=t",
      "-c",
      "user.email=t@example.com",
      "commit",
      "-qm",
      "c",
    );
    return git("rev-parse", "HEAD");
  };
  git("init", "-q");
  const measured = commit({
    "packages/core/src/a.ts": "1",
    "packages/core/src/a.spec.ts": "1",
    "packages/core/package.json": '{"version":"4.6.2","main":"a"}',
    "packages/micro/src/b.ts": "1",
    "packages/cli/src/c.ts": "1",
    "packages/core/llms.txt": "1",
    "README.md": "1",
  });

  const base = {
    against: "x",
    evidence: EVIDENCE,
    date: "2026-12-27",
    commit: measured,
  };
  const file = {
    version: "5.0.0",
    conditions: {
      speed: {
        result: {
          ...base,
          unit: "requests/s",
          noisePercent: 2,
          measurements: measurements(),
        },
        accepted: [ACCEPTED],
      },
      tokens: {
        result: {
          ...base,
          numbers: { expressots: 125, express: 100, hono: 110, nestjs: 160 },
        },
      },
      security: { result: { ...base, outcome: "passed" } },
      ai: { result: { ...base, outcome: "passed" } },
    },
  };
  const w = { root, git, write, commit, measured, file };
  w.answer = () => JSON.stringify({ advisories: {} });
  w.run = (program, args) => {
    if (program === "git") return git(...args);
    assert.deepEqual([program, ...args], ["pnpm", "audit", "--prod", "--json"]);
    return w.answer();
  };
  /** The conditions that do not hold, by name. */
  w.open = (version = "5.0.0") => {
    write(FILE, JSON.stringify(file));
    const checks = checkConditions({ version, root, run: w.run });
    assert.equal(checks.length, 5);
    for (const { ok, fix } of checks) assert.equal(!!fix, !ok);
    return Object.fromEntries(
      checks.filter(({ ok }) => !ok).map(({ name, ...rest }) => [name, rest]),
    );
  };
  return w;
}

test("only a new major version from 5 on, and its candidates, has conditions", () => {
  const versions = {
    "5.0.0": "5.0.0",
    "5.0.0-rc.1": "5.0.0",
    "6.0.0": "6.0.0",
    "10.0.0": "10.0.0",
    "5.0.1": undefined,
    "5.1.0": undefined,
    "5.1.0-rc.1": undefined,
    "4.0.0": undefined,
    "4.6.3": undefined,
    "4.7.0": undefined,
  };
  for (const [version, major] of Object.entries(versions))
    assert.equal(majorAhead(version), major, version);
});

test("good and current results hold", () => {
  assert.deepEqual(world().open(), {});
});

test("a missing result names what to do", () => {
  const w = world();
  for (const entry of Object.values(w.file.conditions)) entry.result = null;
  const open = w.open();
  assert.deepEqual(Object.keys(open), ["speed", "tokens", "security", "ai"]);
  assert.match(open.speed.fix, /Node 22, 24, 26 .*"speed" in docs/);
  assert.equal(open.security.detail, "not yet reviewed");
});

test("a condition, the file or its version that is missing does not hold", () => {
  const w = world();
  delete w.file.conditions.tokens;
  assert.deepEqual(Object.keys(w.open()), ["tokens"]);
  assert.match(w.open("6.0.0").speed.detail, /is about v5\.0\.0/);
  for (const text of ["{", undefined]) {
    if (text) w.write(FILE, text);
    else fs.rmSync(path.join(w.root, FILE));
    const checks = checkConditions({
      version: "5.0.0",
      root: w.root,
      run: w.run,
    });
    assert.equal(checks.filter(({ ok }) => !ok).length, 4);
  }
});

test("a result needs its commit, date, evidence and what it was measured against", () => {
  for (const [key, value] of [
    ["commit", "main"],
    ["commit", undefined],
    ["date", "today"],
    ["against", " "],
    ["evidence", "docs/not-there.md"],
  ]) {
    const w = world();
    w.file.conditions.security.result[key] = value;
    assert.match(w.open().security.detail, new RegExp(`no valid ${key}`));
  }
  const w = world();
  w.file.conditions.security.result.evidence = "README.md";
  assert.deepEqual(w.open(), {});
});

test("speed: every row, every number, and ahead of each framework", () => {
  const speed = (change) => {
    const w = world();
    change(w.file.conditions.speed);
    return w.open().speed?.detail;
  };
  assert.match(
    speed(({ result }) => result.measurements.pop()),
    /^Node 26, guarded route: missing$/,
  );
  assert.match(
    speed(({ result }) => result.measurements.push(result.measurements[0])),
    /two rows/,
  );
  assert.match(
    speed(({ result }) => delete result.measurements[2].hono),
    /^Node 24, plain route: no number for hono$/,
  );
  // A tie is not ahead.
  assert.match(
    speed(({ result }) => (result.measurements[0].hono = 95)),
    /0\.0% behind Hono/,
  );
  assert.match(
    speed(({ result }) => (result.measurements[0].baseline = 98)),
    /3\.1% behind commit dfd805ef5/,
  );
  assert.match(
    speed(({ result }) => delete result.noisePercent),
    /noisePercent/,
  );
  assert.match(
    speed(({ result }) => (result.unit = "x")),
    /"unit"/,
  );
});

test("speed in µs per request: less is better", () => {
  const w = world();
  const { result } = w.file.conditions.speed;
  result.unit = "µs/request";
  assert.match(w.open().speed.detail, /behind Hono/);
  for (const row of result.measurements)
    Object.assign(row, {
      expressots: 21,
      hono: 25,
      express: 60,
      nestjs: 70,
      fastify: 20,
      baseline: 21,
    });
  assert.equal(w.open().speed, undefined);
});

test("an acceptance ends at its percentage and needs a date and a reason", () => {
  const w = world();
  const { speed, tokens } = w.file.conditions;
  speed.result.measurements[0].fastify = 103; // 7.8%
  assert.match(
    w.open().speed.detail,
    /^Node 22, plain route: 7\.8% behind Fastify$/,
  );
  assert.match(w.open().speed.fix, /"goal": "fastify"/);
  speed.accepted = [ACCEPTED, { ...ACCEPTED, upToPercent: 8 }];
  assert.equal(w.open().speed, undefined);
  speed.accepted = [{ ...ACCEPTED, upToPercent: 8, reason: "" }];
  assert.ok(w.open().speed);
  speed.accepted = [ACCEPTED];
  speed.result.measurements[0].fastify = 100;

  tokens.result.numbers.expressots = 126;
  assert.match(w.open().tokens.detail, /^26\.0% over Express/);
  tokens.accepted = [{ ...ACCEPTED, goal: "express", upToPercent: 30 }];
  assert.deepEqual(w.open(), {});
  delete tokens.result.numbers.nestjs;
  assert.match(w.open().tokens.detail, /no number for nestjs/);
});

test("a review only passes, no acceptance covers it, and nothing is told", () => {
  const w = world();
  const { security } = w.file.conditions;
  security.result.outcome = "something is open";
  security.accepted = [{ ...ACCEPTED, goal: undefined }];
  assert.equal(w.open().security.detail, "not yet reviewed");
});

test("a change of shipped source makes the results out of date", () => {
  const w = world();
  w.commit({
    "packages/core/src/a.spec.ts": "2",
    "packages/core/package.json": '{"version":"5.0.0","main":"a"}',
    "README.md": "2",
  });
  assert.deepEqual(w.open(), {});

  w.commit({ "packages/cli/src/c.ts": "2" });
  assert.deepEqual(Object.keys(w.open()), ["security", "ai"]);
  w.commit({ "packages/core/llms.txt": "2" });
  assert.deepEqual(Object.keys(w.open()), ["tokens", "security", "ai"]);

  w.commit({ "packages/micro/src/b.ts": "// a comment" });
  const { speed, security } = w.open();
  assert.match(speed.detail, /out of date.*: packages\/micro\/src\/b\.ts$/);
  assert.match(speed.fix, /git diff .* HEAD -- 'packages\/core\/src'/);
  assert.ok(security);
});

test("the review for security covers all that 5.0.0 publishes", () => {
  for (const file of [
    "packages/compat/src/a.ts",
    "packages/adapter-express/src/a.ts",
    "packages/cli/src/a.ts",
    "packages/shared/src/a.ts",
    "packages/shared/package.json",
    "templates/application/src/a.ts",
  ]) {
    const w = world();
    w.commit({ [file]: "{}" });
    const { security, speed, tokens } = w.open();
    assert.ok(security?.detail.endsWith(file), file);
    assert.deepEqual([speed, tokens], [undefined, undefined], file);
  }
  const w = world();
  w.commit({
    "packages/compat/src/a.spec.ts": "1",
    "packages/compat/src/a.early.spec/__mocks__/express.js": "1",
    "packages/compat/src/__snapshots__/a.spec.ts.snap": "1",
    "templates/application/test/a.spec.ts": "1",
  });
  assert.deepEqual(w.open(), {});
});

test("the versions that a release writes do not count, any other change does", () => {
  const template = "templates/v5-preview/package.json";
  const core = "packages/core/package.json";
  const banner = "packages/compat/src/framework-version.ts";
  /** The files as a release of `version` leaves them, with `change` made. */
  const files = (version, change = () => {}) => {
    const starter = {
      dependencies: {
        "@expressots/core": `npm:@expressots/compat@${version}`,
        "@expressots/shared": version,
        zod: "4.0.0",
      },
      devDependencies: { "@expressots/cli": `^${version}` },
    };
    const own = {
      version,
      dependencies: { "@expressots/micro": "workspace:*" },
      peerDependencies: { "@expressots/studio-agent": `>=${version}` },
    };
    change({ starter, own });
    return {
      [template]: JSON.stringify(starter),
      [core]: JSON.stringify(own),
      [banner]: `export const FRAMEWORK_VERSION = "${version}";`,
    };
  };
  const released = (change) => {
    const w = world();
    const measured = w.commit(files("5.0.0-rc.1"));
    for (const { result } of Object.values(w.file.conditions))
      result.commit = measured;
    w.commit(files("5.0.0", change));
    return w;
  };
  assert.deepEqual(released().open(), {});

  // A template decides nothing about the tokens but its AGENTS.md.
  for (const change of [
    ({ starter }) => (starter.dependencies.zod = "4.0.1"),
    ({ starter }) => (starter.dependencies["@expressots/new"] = "5.0.0"),
    ({ starter }) => delete starter.dependencies["@expressots/shared"],
    ({ starter }) => (starter.dependencies["@expressots/core"] = "5.0.0"),
    ({ starter }) =>
      (starter.dependencies["@expressots/shared"] = "https://x.test/a.tgz"),
    ({ starter }) => (starter.scripts = { postinstall: "x" }),
  ]) {
    const open = released(change).open();
    assert.deepEqual(Object.keys(open), ["security"], `${change}`);
    assert.ok(open.security.detail.endsWith(`: ${template}`));
  }
  const all = ["speed", "tokens", "security", "ai"];
  for (const change of [
    ({ own }) => (own.dependencies.zod = "4.0.0"),
    ({ own }) => (own.dependencies["@expressots/shared"] = "workspace:*"),
  ])
    assert.deepEqual(Object.keys(released(change).open()), all, `${change}`);

  const w = released();
  w.commit({ [banner]: 'export const FRAMEWORK_VERSION = "5.0.0"; more();' });
  assert.deepEqual(Object.keys(w.open()), ["security"]);
  w.commit({ [template]: "{" });
  assert.match(w.open().security.detail, /templates\/v5-preview/);
});

test("a new, moved or deleted file and a new dependency count as changes", () => {
  for (const change of [
    (w) => w.commit({ "packages/core/src/new.ts": "1" }),
    (w) => {
      w.git("mv", "packages/core/src/a.ts", "packages/core/src/z.spec.ts");
      w.commit({});
    },
    (w) =>
      w.commit({
        "packages/core/package.json":
          '{"version":"4.6.2","main":"a","dependencies":{"x":"1"}}',
      }),
  ]) {
    const w = world();
    change(w);
    assert.ok(w.open().speed);
  }
});

test('"lookedAt" covers the changes up to its commit, for one condition', () => {
  const w = world();
  const commit = w.commit({ "packages/core/src/a.ts": "// a comment" });
  const { result } = w.file.conditions.speed;
  result.lookedAt = [{ commit, date: "2026-12-28", reason: "a comment" }];
  assert.deepEqual(Object.keys(w.open()), ["tokens", "security", "ai"]);

  w.commit({ "packages/core/src/a.ts": "2" });
  assert.match(w.open().speed.detail, new RegExp(commit.slice(0, 9)));
  delete result.lookedAt[0].reason;
  assert.match(w.open().speed.detail, /"lookedAt" has no valid reason/);
});

test("a commit that git does not know does not hold", () => {
  const w = world();
  w.file.conditions.ai.result.commit = "0123456789";
  assert.match(w.open().ai.detail, /0123456789 is not in this repository/);
});

test("pnpm audit: a finding and no answer both do not hold", () => {
  const w = world();
  const fails = (stdout) => () => {
    throw Object.assign(new Error("exit 1"), { stdout });
  };
  const advisory = {
    module_name: "lodash",
    severity: "low",
    github_advisory_id: "GHSA-1",
    // pnpm names one path only, here that of a private app.
    findings: [{ version: "1.0.0", paths: ["apps__private>lodash"] }],
  };
  w.answer = fails(JSON.stringify({ advisories: { 1: advisory } }));
  assert.equal(w.open()["pnpm audit"].detail, "lodash (low, GHSA-1)");
  for (const answer of [
    fails('{"error":{"code":"ECONNREFUSED"}}'),
    fails(undefined),
    () => "",
  ]) {
    w.answer = answer;
    assert.equal(w.open()["pnpm audit"].detail, "npm gave no answer");
  }
});

test("the stage stops only the major version itself, and only when it enforces", () => {
  const w = world();
  w.file.conditions.ai.result = null;
  w.open(); // writes the file
  const stage = (version, enforce) => {
    const statuses = [];
    const lines = [];
    const goesOn = conditionsStage({
      version,
      enforce,
      root: w.root,
      run: w.run,
      header: () => {},
      record: (_stage, _name, status) => statuses.push(status),
      log: (line) => lines.push(line),
    });
    return { goesOn, statuses: statuses.join(" "), last: lines.at(-1) };
  };
  const last = "  v5.0.0 is not released without: ai.";
  const report = { goesOn: true, statuses: "pass pass pass warn pass", last };
  assert.deepEqual(stage("5.0.0", false), report);
  assert.deepEqual(stage("5.0.0-rc.1", true), report);
  assert.deepEqual(stage("5.0.0", true), {
    goesOn: false,
    statuses: "pass pass pass fail pass",
    last,
  });
  for (const version of ["5.0.1", "4.6.3"])
    assert.deepEqual(stage(version, true), {
      goesOn: true,
      statuses: "",
      last: undefined,
    });
});

test("the file of this repository can be read, and names no unknown condition", () => {
  const root = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../..",
  );
  const file = JSON.parse(fs.readFileSync(path.join(root, FILE), "utf8"));
  assert.deepEqual(Object.keys(file.conditions), [
    "speed",
    "tokens",
    "security",
    "ai",
  ]);
});
