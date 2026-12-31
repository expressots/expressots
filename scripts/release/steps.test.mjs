/**
 * node --test scripts/release/steps.test.mjs   (first part of `pnpm test`)
 *
 * Runs releases against local bare repositories. npm and gh are stand-ins, and
 * `run` refuses every other command, so nothing leaves this machine. The same
 * for pack:local and try-v5, whose printed commands are run in a shell.
 */
import assert from "node:assert/strict";
import { execFileSync, execSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { exec, failure, programFile, quotePath, stopTree } from "./exec.mjs";
import {
  applyChangesets,
  assertBuilt,
  assertNotBehind,
  assertTemplatesPushable,
  chooseStep,
  compareVersions,
  describeLine,
  distTags,
  hasRelease,
  linkTarballs,
  moveTemplatesBranch,
  nextVersion,
  pendingChangesets,
  pendingStep,
  pinned,
  planResume,
  previousVersion,
  pushTags,
  releaseArgs,
  releaseCommand,
  releaseLine,
  tagByHand,
  tagTemplates,
  templatesBranchByHand,
  templatesReleaseArgs,
  templatesReleaseCommand,
  templatesTagByHand,
  waitForTarballs,
} from "./steps.mjs";

const REGISTRY = "https://registry.test/";
const PACKAGES = [
  { name: "@x/core", version: "2.0.0" },
  { name: "@x/micro", version: "2.0.0" },
  { name: "boost", version: "1.3.0" }, // its own version, never tagged
];
const LOCKED = ["@x/core", "@x/micro"];
const LINE = releaseLine({ version: "2.0.0", tags: { latest: "1.0.0" } });
const TAGS = ["v2.0.0", "@x/core@2.0.0", "@x/micro@2.0.0"];

const folders = [];
after(() =>
  folders.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })),
);

/** A release commit for 2.0.0 that is not pushed; 1.0.0 is released. */
function world() {
  // A shell would expand `$HOME` and split at the spaces.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "release $HOME test-"));
  folders.push(root);
  const work = path.join(root, "work");
  const templatesRepo = path.join(root, "templates.git");
  const releases = new Set();
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: path.join(root, "none"),
    GIT_CONFIG_NOSYSTEM: "1",
  };
  for (const who of ["AUTHOR", "COMMITTER"]) {
    env[`GIT_${who}_NAME`] = "test";
    env[`GIT_${who}_EMAIL`] = "test@example.com";
  }

  const run = (program, args, { cwd = work } = {}) => {
    if (program === "gh") {
      const [, action, tag, ...rest] = args;
      const at = rest.indexOf("--repo");
      const id = `${at < 0 ? "here" : rest[at + 1]} ${tag}`;
      if (action === "create") releases.add(id);
      else if (!releases.has(id))
        throw Object.assign(new Error("failed"), {
          stderr: "release not found",
        });
      return "";
    }
    assert.equal(program, "git", "only git runs for real");
    return execFileSync("git", args, {
      cwd,
      env,
      encoding: "utf8",
      stdio: "pipe",
    }).trim();
  };
  const git = (...args) => run("git", args);
  const gitIn = (cwd, ...args) => run("git", args, { cwd });
  /** What a person does with a printed command: a shell runs it. */
  const paste = (command, cwd = work) => {
    for (const part of command.split(" && ")) assert.match(part, /^git /);
    execSync(command, { cwd, env, stdio: "pipe" });
  };
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(work, file)), { recursive: true });
    fs.writeFileSync(path.join(work, file), text);
  };
  const commit = (message) => {
    git("add", "-A");
    git("commit", "-q", "-m", message);
    return git("rev-parse", "HEAD");
  };
  const core = (version) =>
    write(
      "packages/core/package.json",
      JSON.stringify({ name: "@x/core", version }, null, 2),
    );

  for (const repo of ["origin.git", "templates.git"])
    gitIn(root, "init", "-q", "--bare", "-b", "main", repo);
  gitIn(root, "clone", "-q", "origin.git", "work");
  git("checkout", "-q", "-b", "main");
  core("1.0.0");
  write("templates/app/package.json", "1.0.0");
  commit("one");
  git("tag", "-a", "v1.0.0", "-m", "1");
  git("push", "-q", "-u", "origin", "main", "--follow-tags");
  // The templates repository has a file that the new content drops.
  const seed = path.join(root, "seed");
  gitIn(root, "clone", "-q", "templates.git", "seed");
  fs.writeFileSync(path.join(seed, "old.txt"), "old");
  gitIn(seed, "add", "-A");
  gitIn(seed, "commit", "-q", "-m", "one");
  gitIn(seed, "push", "-q", "origin", "HEAD:main");

  core("2.0.0");
  write("templates/app/package.json", "2.0.0");
  const release = commit("chore(release): v2.0.0");

  const published = new Set(["boost@1.3.0"]);
  const w = { root, work, env, run, git, gitIn, paste, write, commit, release };
  w.templatesRepo = templatesRepo;
  w.fetch = registry(published);
  w.tagTemplates = (line = LINE) => tagTemplates({ line, templatesRepo, run });
  w.moveBranch = (line = LINE) =>
    moveTemplatesBranch({ line, templatesRepo, run });
  /** Both steps; a release publishes between them. Returns what each did. */
  w.sync = (line = LINE) => [w.tagTemplates(line), w.moveBranch(line)];
  /** Ref -> commit or tag object, of the templates repository. */
  w.templatesRefs = () =>
    Object.fromEntries(
      git("ls-remote", templatesRepo)
        .split("\n")
        .map((line) => line.split("\t").reverse()),
    );
  w.templatesFile = (ref, file = "app/package.json") =>
    gitIn(templatesRepo, "show", `${ref}:${file}`);
  w.tag = (line = LINE) => pushTags({ line, lockedNames: LOCKED, run });
  w.plan = (options) =>
    planResume({
      version: "2.0.0",
      packages: PACKAGES,
      lockedNames: LOCKED,
      pendingChangesets: [],
      registry: REGISTRY,
      templatesRepo,
      templatesBranch: LINE.templatesBranch,
      run,
      fetch: w.fetch,
      ...options,
    });
  w.missing = async (options) =>
    (await w.plan(options)).steps
      .filter(({ done }) => !done)
      .map(({ name }) => name);
  w.publish = (...names) =>
    PACKAGES.filter(({ name }) => names.includes(name)).forEach((p) =>
      published.add(`${p.name}@${p.version}`),
    );
  w.complete = () => {
    w.publish(...LOCKED);
    w.sync();
    run("gh", templatesReleaseArgs(LINE));
    w.tag();
    run("gh", releaseArgs(LINE, "1.0.0"));
  };
  return w;
}

/** npm: `published` is in the metadata, `held` are files that answer 404. */
function registry(published, held = new Set()) {
  return async (url) => {
    if (url.startsWith("https://files.test/")) {
      const id = url.slice("https://files.test/".length);
      return new Response("", { status: held.has(id) ? 404 : 200 });
    }
    assert.ok(url.startsWith(REGISTRY), url);
    const name = decodeURIComponent(url.slice(REGISTRY.length));
    const versions = {};
    for (const id of published) {
      const at = id.lastIndexOf("@");
      if (id.slice(0, at) === name)
        versions[id.slice(at + 1)] = {
          dist: { tarball: `https://files.test/${id}` },
        };
    }
    return Object.keys(versions).length
      ? Response.json({ versions })
      : new Response("", { status: 404 });
  };
}

const refused = (message, fix) => (err) => {
  assert.match(err.message, message);
  assert.match(err.fix, fix);
  return true;
};

const FROM_TEMPLATES = [
  "tag v2.0.0 in expressots/templates",
  "branch main in expressots/templates",
  "GitHub release v2.0.0 in expressots/templates",
];
const HERE = [...TAGS.map((t) => `tag ${t}`), "GitHub release v2.0.0"];

// ----------------------------------------------------------- where it stopped
test("stopped before publishing: everything is missing", async () => {
  const w = world();
  assert.deepEqual(await w.missing(), [
    "npm @x/core@2.0.0",
    "npm @x/micro@2.0.0",
    ...FROM_TEMPLATES,
    ...HERE,
  ]);
  assert.deepEqual((await w.plan()).unpublished, LOCKED);
});

test("stopped after some packages: only the others are published", async () => {
  const w = world();
  w.publish("@x/core");
  assert.deepEqual((await w.plan()).unpublished, ["@x/micro"]);
});

test("stopped after all packages: the package tags it lost are made", async () => {
  const w = world();
  w.publish(...LOCKED);
  w.git("tag", "@x/core@2.0.0", "-m", "by changesets");
  const plan = await w.plan();
  assert.deepEqual(plan.unpublished, []);
  assert.deepEqual(await w.missing(), [...FROM_TEMPLATES, ...HERE]);

  assert.deepEqual(w.tag(), TAGS);
  const origin = w.git("ls-remote", "origin");
  for (const tag of TAGS)
    assert.match(origin, new RegExp(`${w.release}\trefs/tags/${tag}\\^{}`));
  assert.match(origin, new RegExp(`${w.release}\trefs/heads/main`));
});

test("the templates tag goes first, and the branch stays until the publish", async () => {
  const w = world();
  const main = w.templatesRefs()["refs/heads/main"];
  assert.equal(w.tagTemplates(), "content updated");
  assert.equal(w.templatesFile("v2.0.0"), "2.0.0");
  assert.throws(() => w.templatesFile("v2.0.0", "old.txt"));
  assert.equal(w.templatesRefs()["refs/heads/main"], main);
  assert.deepEqual((await w.plan()).unpublished, LOCKED);

  // The publish stops after core. The next run finds the tag.
  w.publish("@x/core");
  assert.deepEqual(await w.missing(), [
    "npm @x/micro@2.0.0",
    ...FROM_TEMPLATES.slice(1),
    ...HERE,
  ]);
  const before = w.templatesRefs();
  assert.equal(w.tagTemplates(), "the tag exists already");
  assert.deepEqual(w.templatesRefs(), before);

  w.publish("@x/micro");
  assert.equal(w.moveBranch(), "main is on the tag");
  assert.equal(
    w.templatesRefs()["refs/heads/main"],
    before["refs/tags/v2.0.0^{}"],
  );
  assert.deepEqual(await w.missing(), [FROM_TEMPLATES[2], ...HERE]);
  assert.equal(w.moveBranch(), "main has it already");
});

test("content that is there already gets only the tag", () => {
  const w = world();
  w.sync();
  w.git("push", "-q", w.templatesRepo, ":refs/tags/v2.0.0");
  assert.equal(w.tagTemplates(), "no content changes, tag only");
});

test("files that git ignores do not make another tag", async () => {
  const w = world();
  w.write(".git/info/exclude", "*.log\n");
  w.write("templates/app/build.log", "of the tests");
  w.tagTemplates();
  assert.equal(w.tagTemplates(), "the tag exists already");
  assert.throws(() => w.templatesFile("v2.0.0", "app/build.log"));
});

test("a branch that moved after the tag is merged, not forced", async () => {
  const w = world();
  w.tagTemplates();
  const seed = path.join(w.root, "seed");
  w.gitIn(seed, "commit", "-q", "--allow-empty", "-m", "by a person");
  w.gitIn(seed, "push", "-q", "origin", "HEAD:main");
  const theirs = w.gitIn(seed, "rev-parse", "HEAD");

  assert.equal(w.moveBranch(), "main had other commits, merged");
  assert.equal(w.templatesFile("main"), "2.0.0");
  w.gitIn(w.templatesRepo, "merge-base", "--is-ancestor", theirs, "main");
  assert.ok(!(await w.missing()).includes(FROM_TEMPLATES[1]));

  // A finished release stays finished when the branch goes on.
  w.gitIn(seed, "pull", "-q", "origin", "main");
  w.gitIn(seed, "commit", "-q", "--allow-empty", "-m", "later");
  w.gitIn(seed, "push", "-q", "origin", "HEAD:main");
  assert.equal(w.moveBranch(), "main has it already");
});

test("a templates repository that can only be read is refused", () => {
  const w = world();
  const { templatesRepo, run } = w;
  const before = w.templatesRefs();
  assertTemplatesPushable({ templatesRepo, run });
  assert.deepEqual(w.templatesRefs(), before);

  const pushUrl = `url.${path.join(w.root, "refused")}.pushInsteadOf`;
  w.git("config", pushUrl, templatesRepo);
  assert.deepEqual(w.templatesRefs(), before);
  assert.throws(
    () => assertTemplatesPushable({ templatesRepo, run }),
    refused(/Cannot push to .*templates\.git/, /SSH key/),
  );
});

test("stopped after the tag here: only the GitHub release", async () => {
  const w = world();
  w.publish(...LOCKED);
  w.sync();
  w.run("gh", templatesReleaseArgs(LINE));
  w.tag();
  assert.deepEqual(await w.missing(), ["GitHub release v2.0.0"]);
  assert.deepEqual(w.tag(), []);
  assert.equal(previousVersion({ version: "2.0.0", run: w.run }), "1.0.0");
});

test("tags that were made but not pushed are pushed, lightweight or not", async () => {
  const w = world();
  w.git("tag", "v2.0.0");
  assert.ok((await w.missing()).includes("tag v2.0.0"));
  assert.deepEqual(w.tag(), TAGS);
  assert.match(w.git("ls-remote", "origin"), /refs\/tags\/v2\.0\.0$/m);
});

test("complete: refuses, also when other folders changed since", async () => {
  const w = world();
  w.complete();
  await assert.rejects(w.plan(), refused(/is complete/, /pnpm release$/));
  w.write("scripts/fix.mjs", "");
  w.commit("fix the script");
  await assert.rejects(w.plan(), refused(/is complete/, /pnpm release$/));
});

test("--skip-templates leaves the templates out", async () => {
  const w = world();
  w.publish(...LOCKED);
  assert.deepEqual(await w.missing({ templatesRepo: undefined }), HERE);
});

// ---------------------------------------------------------------- refusals
test("refuses pending changesets and a tree that was never bumped", async () => {
  const w = world();
  await assert.rejects(
    w.plan({ pendingChangesets: ["new.md"] }),
    refused(/pending \(new\.md\)/, /^pnpm release$/),
  );
  w.write("packages/core/index.js", "");
  w.commit("feat: more");
  await assert.rejects(
    w.plan(),
    refused(/not bumped.*packages\/core\/index\.js/, new RegExp(w.release)),
  );
});

test("a tag on another commit is an error, and is not moved", async () => {
  const w = world();
  w.tag();
  w.write("scripts/fix.mjs", "");
  w.commit("fix the script");
  const before = w.git("ls-remote", "origin");
  const error = refused(
    /Tag v2\.0\.0 is on/,
    new RegExp(`git switch --detach ${w.release}[^]*git tag -d v2\\.0\\.0`),
  );
  await assert.rejects(w.plan(), error);
  assert.throws(() => w.tag(), error);
  assert.equal(w.git("ls-remote", "origin"), before);

  // The first fix it prints works.
  w.git("switch", "-q", "--detach", w.release);
  assert.ok(!(await w.missing()).includes("tag v2.0.0"));
  assert.deepEqual(w.tag(), []);
});

test("a detached commit that origin does not have is not tagged", () => {
  const w = world();
  w.git("switch", "-q", "--detach");
  assert.throws(
    () => w.tag(),
    refused(/no branch of origin/, /origin HEAD:main &&/),
  );
  assert.doesNotMatch(w.git("ls-remote", "origin"), /v2\.0\.0/);
});

test("the hint names the branch of this repository, not of the templates", () => {
  // As 4.x while it is npm's latest: its templates go to main.
  assert.equal(LINE.templatesBranch, "main");
  const w = world();
  const main = w.git("ls-remote", "origin", "refs/heads/main");
  w.git("branch", "-q", "-m", "maintenance");
  w.git("push", "-q", "origin", "v1.0.0^{commit}:refs/heads/1.x");
  w.git("branch", "-q", "--set-upstream-to=origin/1.x");
  w.git("switch", "-q", "--detach");

  let fix;
  assert.throws(
    () => w.tag(),
    (err) =>
      (fix = err.fix) && refused(/no branch/, /origin HEAD:1\.x &&/)(err),
  );
  w.paste(fix.replace(/ && pnpm .*/, ""));
  assert.deepEqual(w.tag(), TAGS);
  assert.equal(w.git("ls-remote", "origin", "refs/heads/main"), main);
});

test("a hint that cannot know the branch says how to find it", () => {
  const w = world();
  w.git("switch", "-q", "--detach");
  const fixes = [];
  const unknown = (err) => fixes.push(err.fix) && /<branch>/.test(err.fix);

  // Two branches have the commit, and then none.
  w.git("push", "-q", "origin", "v1.0.0^{commit}:refs/heads/1.x");
  w.git("branch", "-q", "other");
  w.git("branch", "-q", "--set-upstream-to=origin/1.x", "other");
  assert.throws(() => w.tag(), unknown);
  w.git("branch", "-q", "-D", "main", "other");
  assert.throws(() => w.tag(), unknown);

  for (const fix of fixes) {
    assert.doesNotMatch(fix, /HEAD:(main|1\.x)/);
    const [, find] = fix.match(/: (git branch .*)$/m);
    assert.match(w.git(...find.split(" ").slice(1)), /origin\/1\.x/);
  }
});

test("a templates tag with other content is an error, and is not moved", async () => {
  const w = world();
  w.git("push", "-q", w.templatesRepo, "v1.0.0:refs/tags/v2.0.0");
  const before = w.git("ls-remote", w.templatesRepo);
  const error = refused(
    /other content/,
    /--skip-templates[^]*npm has no[^]*:refs\/tags[^]*pnpm release$/,
  );
  await assert.rejects(w.plan(), error);
  assert.throws(() => w.tagTemplates(), error);
  assert.equal(w.git("ls-remote", w.templatesRepo), before);
});

test("no answer from npm or GitHub is not taken for missing", async () => {
  const w = world();
  await assert.rejects(
    w.plan({ fetch: async () => new Response("", { status: 503 }) }),
    refused(/Cannot ask npm for @x\/core.*503/, /--publish-only/),
  );
  const run = () => {
    throw Object.assign(new Error("failed"), { stderr: "HTTP 401" });
  };
  assert.throws(
    () => hasRelease({ version: "2.0.0", run }),
    refused(/HTTP 401/, /gh auth login/),
  );
});

// ----------------------------------------------------------- release lines
/** A registry with these dist-tags. A package that is not named answers 404. */
const tagged = (packages) => async (url) => {
  const tags = packages[decodeURIComponent(url.slice(REGISTRY.length))];
  return tags
    ? Response.json({ "dist-tags": tags })
    : new Response("", { status: 404 });
};
const ask = (fetch) =>
  distTags({
    names: LOCKED,
    registry: REGISTRY,
    fetch,
    again: "pnpm release --yes",
  });

test("the version and npm's latest decide where a release goes", () => {
  const line = (version, tags) => describeLine(releaseLine({ version, tags }));
  // 4.6 is the newest line: as before there were two, also while 5.0 has
  // candidates.
  assert.equal(
    line("4.6.2", { latest: "4.6.1", next: "5.0.0-rc.1" }),
    "v4.6.2 | npm dist-tag latest | templates to branch main and tag v4.6.2 | GitHub release: latest",
  );
  assert.equal(
    line("5.0.0-rc.1", { latest: "4.6.2", next: "4.0.0-preview.3.4" }),
    "v5.0.0-rc.1 | npm dist-tag next | templates to no branch, only tag v5.0.0-rc.1 | GitHub release: pre-release",
  );
  assert.equal(
    line("5.0.0", { latest: "4.6.2", next: "5.0.0-rc.2" }),
    "v5.0.0 | npm dist-tag latest | templates to branch main and tag v5.0.0 | GitHub release: latest",
  );
  assert.equal(
    line("4.6.3", { latest: "5.0.0" }),
    "v4.6.3 | npm dist-tag latest-4 | templates to branch 4.x and tag v4.6.3 | GitHub release: not latest",
  );
  // --publish-only: some packages have it already.
  assert.match(line("5.0.0", { latest: "5.0.0" }), /dist-tag latest \|/);
  assert.match(
    line("4.6.3", { latest: "5.0.0", "latest-4": "4.6.3" }),
    /dist-tag latest-4 .* branch 4\.x/,
  );
  assert.match(
    describeLine(LINE, { skipTemplates: true }),
    /\| templates skipped \|/,
  );
});

test("a dist-tag and a templates branch do not go back", () => {
  const tags = { latest: "5.0.0", next: "5.1.0-rc.2", "latest-4": "4.6.4" };
  const old = releaseLine({ version: "4.6.3", tags });
  assert.throws(
    () => assertNotBehind(old),
    refused(/latest-4 is v4\.6\.4/, /above v4\.6\.4/),
  );
  assert.equal(old.templatesBranch, undefined);
  assert.throws(() =>
    assertNotBehind(releaseLine({ version: "5.1.0-rc.1", tags })),
  );
  assertNotBehind(releaseLine({ version: "5.1.0-rc.3", tags }));
  assertNotBehind(releaseLine({ version: "4.6.4", tags }));
});

test("npm's tags: the newest over the packages, without a new one's candidate", async () => {
  // 5.0.0 stopped half way: core is not published yet.
  assert.deepEqual(
    await ask(
      tagged({
        "@x/core": { latest: "4.6.2", next: "5.0.0-rc.2" },
        "@x/micro": { latest: "5.0.0", next: "5.0.0-rc.10" },
      }),
    ),
    { latest: "5.0.0", next: "5.0.0-rc.10" },
  );
  // npm sets `latest` on the first version there is of a package.
  const fresh = { latest: "5.0.0-rc.1", next: "5.0.0-rc.1" };
  const tags = await ask(
    tagged({ "@x/core": { latest: "4.6.2" }, "@x/micro": fresh }),
  );
  assert.equal(tags.latest, "4.6.2");
  assert.equal(releaseLine({ version: "4.6.3", tags }).distTag, "latest");
  assert.deepEqual(await ask(tagged({ "@x/core": { latest: "1.0.0" } })), {
    latest: "1.0.0",
  });
});

test("npm is asked over a connection that is not kept", async () => {
  const headers = [];
  await ask(async (url, options) => {
    headers.push(options.headers.connection);
    return Response.json({ "dist-tags": { latest: "1.0.0" } });
  });
  assert.deepEqual(headers, ["close", "close"]);
});

test("npm that cannot be asked stops the release", async () => {
  const fix = /npm config get registry[^]*pnpm release --yes$/;
  for (const [fetch, why] of [
    [async () => new Response("", { status: 503 }), /@x\/core: .*503/],
    [async () => Promise.reject(new Error("offline")), /offline/],
    [async () => new Response("<html>"), /@x\/core: /],
    [tagged({ "@x/core": {} }), /@x\/core has no latest/],
    [tagged({}), /no release of any package/],
  ])
    await assert.rejects(ask(fetch), refused(why, fix));
});

test("versions are ordered as semver does", () => {
  const sorted = [
    ...["4.6.2", "4.10.0", "5.0.0-preview.9", "5.0.0-rc", "5.0.0-rc.2"],
    ...["5.0.0-rc.10", "5.0.0-rc.x", "5.0.0", "5.0.1"],
  ];
  assert.deepEqual(sorted.toReversed().sort(compareVersions), sorted);
  assert.equal(compareVersions("5.0.0-rc.1", "5.0.0-rc.1"), 0);
});

test("the next version, from a release and from a candidate", () => {
  for (const [current, step, final, candidate] of [
    ["4.6.1", "patch", "4.6.2", "4.6.2-rc.1"],
    ["4.6.1", "minor", "4.7.0", "4.7.0-rc.1"],
    ["4.6.1", "major", "5.0.0", "5.0.0-rc.1"],
    ["5.0.0-rc.1", "patch", "5.0.0", "5.0.0-rc.2"],
    ["5.0.0-rc.9", "major", "5.0.0", "5.0.0-rc.10"],
    ["4.7.0-rc.1", "minor", "4.7.0", "4.7.0-rc.2"],
    ["4.7.0-rc.1", "major", "5.0.0", "5.0.0-rc.2"],
    ["4.6.2-rc.1", "minor", "4.7.0", "4.7.0-rc.2"],
  ]) {
    assert.equal(nextVersion(current, step), final);
    assert.equal(nextVersion(current, step, true), candidate);
  }
});

test("a maintenance line proposes patch, and more has to be typed", () => {
  const step = (options) =>
    chooseStep({ current: "4.6.1", scanned: "minor", ...options });
  assert.equal(step({}), "minor");
  assert.equal(step({ maintenance: true }), "patch");
  assert.equal(step({ maintenance: true, typed: "minor" }), "minor");

  // changesets would take the bigger step, whatever was typed.
  const pending = { step: "major", file: "big.md" };
  assert.equal(step({ pending }), "major");
  assert.equal(step({ pending, typed: "patch" }), "major");
  const big = refused(
    /big\.md asks for a major version: this would be v5\.0\.0, not v4\.6\.2/,
    /write "patch"[^]*without --yes and type major/,
  );
  assert.throws(() => step({ maintenance: true, pending }), big);
  assert.equal(step({ maintenance: true, pending, typed: "major" }), "major");
  // 5.0.0-rc.1 covers a major step.
  const current = "5.0.0-rc.1";
  assert.equal(step({ maintenance: true, pending, current }), "patch");
});

test("the biggest step of the pending changesets, of the release's packages", () => {
  const file = (name, ...lines) => ({
    file: name,
    text: `---\n${lines.join("\n")}\n---\n\n"@x/core": major\n`,
  });
  const files = [
    file("a.md", '"@x/core": patch', "'@x/micro': minor"),
    file("b.md", '"boost": major', '"@x/core": patch'),
    { file: "empty.md", text: "---\n---\n" },
  ];
  assert.deepEqual(pendingStep(files, LOCKED), { step: "minor", file: "a.md" });
  assert.equal(pendingStep(files.slice(2), LOCKED), undefined);
});

test("templates: an older line gets its branch, a candidate only its tag", () => {
  const w = world();
  const { templatesRefs: refs, templatesFile: file } = w;
  const main = refs()["refs/heads/main"];
  const release = (version, latest) => {
    w.write("templates/app/package.json", version);
    w.commit(version);
    return w.sync(releaseLine({ version, tags: { latest } }));
  };

  assert.deepEqual(release("3.0.0-rc.1", "2.0.0"), [
    "content updated",
    "no branch, only the tag",
  ]);
  assert.equal(file("v3.0.0-rc.1"), "3.0.0-rc.1");
  assert.equal(refs()["refs/heads/main"], main);

  release("3.0.0", "2.0.0");
  assert.equal(file("main"), "3.0.0");
  const newest = refs()["refs/heads/main"];

  // The first makes the branch, the second goes on from it.
  release("2.0.1", "3.0.0");
  const first = refs()["refs/heads/2.x"];
  release("2.0.2", "3.0.0");
  assert.equal(file("2.x"), "2.0.2");
  assert.equal(file("v2.0.2"), "2.0.2");
  assert.equal(refs()["refs/heads/main"], newest);
  w.gitIn(
    path.join(w.root, "templates.git"),
    ...["merge-base", "--is-ancestor", first, "2.x"],
  );

  // By hand the same, in a clone of the branch that the script names.
  for (const [version, latest, from] of [
    ["2.0.3", "3.0.0", "2.x"],
    ["4.0.0-rc.1", "3.0.0", "main"],
  ]) {
    w.gitIn(w.root, "clone", "-q", "-b", from, "templates.git", version);
    const line = releaseLine({ version, tags: { latest } });
    w.paste(templatesTagByHand(line), path.join(w.root, version));
    if (line.templatesBranch)
      w.paste(templatesBranchByHand(line), path.join(w.root, version));
    assert.ok(refs()[`refs/tags/v${version}`]);
    assert.equal(refs()["refs/heads/main"], newest);
  }
  assert.equal(refs()["refs/heads/2.x"], refs()["refs/tags/v2.0.3^{}"]);
});

test("GitHub: only the newest line is latest, a candidate is a pre-release", () => {
  const older = releaseLine({ version: "4.6.3", tags: { latest: "5.0.0" } });
  const rc = releaseLine({ version: "5.0.0-rc.1", tags: { latest: "4.6.2" } });
  for (const command of [releaseCommand, templatesReleaseCommand]) {
    assert.doesNotMatch(command(LINE), /--latest|--prerelease/);
    assert.match(command(older), / --latest=false$/);
    assert.match(command(rc), / --prerelease$/);
  }
});

test("release notes: a final version starts before its candidates", () => {
  const w = world();
  const tag = (version) => {
    w.git("commit", "-q", "--allow-empty", "-m", version);
    w.git("tag", "-a", `v${version}`, "-m", version);
  };
  const before = (version) => previousVersion({ version, run: w.run });
  tag("2.0.0-rc.1");
  tag("2.0.0-rc.2");
  assert.equal(before("2.0.0-rc.2"), "2.0.0-rc.1");
  assert.equal(before("2.0.0-rc.1"), "2.0.0-rc.2"); // HEAD is after it
  tag("2.0.0");
  assert.equal(before("2.0.0"), "1.0.0");
});

test("--publish-only finishes an older line and a candidate", async () => {
  for (const latest of ["3.0.0", undefined]) {
    const w = world();
    const version = latest ? "2.0.0" : "2.0.0-rc.1";
    const line = releaseLine({ version, tags: { latest: latest ?? "1.0.0" } });
    const packages = LOCKED.map((name) => ({ name, version }));
    const state = {
      version,
      packages,
      templatesBranch: line.templatesBranch,
      fetch: registry(new Set(packages.map((p) => `${p.name}@${version}`))),
    };
    w.sync(line);
    assert.deepEqual(await w.missing(state), [
      `GitHub release v${version} in expressots/templates`,
      ...[`v${version}`, ...LOCKED.map((name) => `${name}@${version}`)].map(
        (tag) => `tag ${tag}`,
      ),
      `GitHub release v${version}`,
    ]);
    w.run("gh", templatesReleaseArgs(line));
    w.tag(line);
    w.run("gh", releaseArgs(line));
    await assert.rejects(w.plan(state), refused(/is complete/, /release$/));
  }
});

test("candidates and the final version, with the real changesets", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "release-changesets-"));
  folders.push(root);
  const file = (name) => path.join(root, name);
  const read = (name) => fs.readFileSync(file(name), "utf8");
  const write = (name, value) => {
    fs.mkdirSync(path.dirname(file(name)), { recursive: true });
    fs.writeFileSync(
      file(name),
      typeof value === "string" ? value : JSON.stringify(value, null, 2),
    );
  };
  const names = ["@x/core", "@x/compat", "@x/auth"]; // compat was never published
  write("package.json", { name: "root", private: true });
  write("pnpm-workspace.yaml", "packages: [packages/*]\n");
  write("pnpm-lock.yaml", "");
  const config = fs.readFileSync(
    new URL("../../.changeset/config.json", import.meta.url),
    "utf8",
  );
  write(".changeset/config.json", { ...JSON.parse(config), fixed: [names] });
  write(".changeset/README.md", "");
  write("packages/core/package.json", { name: names[0], version: "4.6.2" });
  write("packages/compat/package.json", {
    name: names[1],
    version: "4.6.2",
    dependencies: { "@x/core": "workspace:*" },
  });
  // A private package of the group keeps its version too.
  write("packages/auth/package.json", {
    name: names[2],
    version: "4.6.2",
    private: true,
  });
  write("packages/boost/package.json", { name: "boost", version: "1.3.0" });
  execFileSync("git", ["init", "-q"], { cwd: root });

  const bin = fileURLToPath(
    new URL("../../node_modules/@changesets/cli/bin.js", import.meta.url),
  );
  const note = (id, step, text, name = names[0]) =>
    write(`.changeset/${id}.md`, `---\n"${name}": ${step}\n---\n\n${text}\n`);
  const release = (version, step) => {
    note(`release-${version}`, step, `Release v${version}`);
    applyChangesets({
      root,
      candidate: version.includes("-"),
      manifest: file("packages/core/package.json"),
      changeset: (...args) =>
        execFileSync(process.execPath, [bin, ...args], {
          cwd: root,
          stdio: "pipe",
        }),
    });
    for (const name of ["core", "compat", "auth"])
      assert.equal(
        JSON.parse(read(`packages/${name}/package.json`)).version,
        version,
      );
    // Else `changeset publish` refuses --tag.
    if (version.includes("-"))
      assert.equal(JSON.parse(read(".changeset/pre.json")).mode, "exit");
    assert.deepEqual(pendingChangesets(root), []);
  };

  note("one", "patch", "The first change.");
  assert.deepEqual(pendingChangesets(root), ["one.md"]);
  release("5.0.0-rc.1", "major");
  // As changesets 2 left 5.0.0-rc.1: listed in pre.json, and not moved.
  const used = fs.readdirSync(file(".changeset/pre"));
  assert.deepEqual(used, ["one.md", "release-5.0.0-rc.1.md"]);
  for (const name of used)
    fs.renameSync(file(`.changeset/pre/${name}`), file(`.changeset/${name}`));
  write(".changeset/pre.json", {
    ...JSON.parse(read(".changeset/pre.json")),
    initialVersions: Object.fromEntries(names.map((name) => [name, "4.6.2"])),
    changesets: used.map((name) => name.slice(0, -".md".length)),
  });
  assert.deepEqual(pendingChangesets(root), []);
  note("two", "major", "The second change.");
  note("three", "minor", "Of boost.", "boost");
  assert.deepEqual(pendingChangesets(root), ["three.md", "two.md"]);
  release("5.0.0-rc.2", "patch");
  note("four", "minor", "The last change.");
  release("5.0.0", "patch");

  // changesets leaves the empty folder pre/, which git does not see.
  assert.deepEqual(
    fs
      .readdirSync(file(".changeset"), { recursive: true })
      .filter((name) => name !== "pre")
      .sort(),
    ["README.md", "config.json"],
  );
  const [, final, rc2, rc1] = read("packages/core/CHANGELOG.md").split(/^## /m);
  assert.match(final, /^5\.0\.0\n/);
  for (const text of ["first", "second", "last"])
    assert.match(final, new RegExp(`The ${text} change`));
  assert.doesNotMatch(final, /Release v5\.0\.0-rc/);
  assert.match(rc2, /^5\.0\.0-rc\.2\n[^]*second/);
  assert.doesNotMatch(rc2, /first/);
  assert.match(rc1, /^5\.0\.0-rc\.1\n[^]*first/);
  assert.equal(
    JSON.parse(read("packages/boost/package.json")).version,
    "1.4.0",
  );
});

test("a new package of the group: its minor is everyone's, and no major", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "release-new-package-"));
  folders.push(root);
  const write = (name, value) => {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      typeof value === "string" ? value : JSON.stringify(value, null, 2),
    );
  };
  const manifest = (name) => path.join(root, `packages/${name}/package.json`);
  write("package.json", { name: "root", private: true });
  write("pnpm-workspace.yaml", "packages: [packages/*]\n");
  write("pnpm-lock.yaml", "");
  const config = fs.readFileSync(
    new URL("../../.changeset/config.json", import.meta.url),
    "utf8",
  );
  const fixed = [["@x/core", "@x/auth"]];
  write(".changeset/config.json", { ...JSON.parse(config), fixed });
  write("packages/core/package.json", { name: "@x/core", version: "5.0.1" });
  // As @expressots/auth: core is a peer, and a changed peer is a major.
  write("packages/auth/package.json", {
    name: "@x/auth",
    version: "5.0.1",
    peerDependencies: { "@x/core": "workspace:^" },
  });
  write(".changeset/new.md", '---\n"@x/auth": minor\n---\n\nNew package.\n');
  execFileSync("git", ["init", "-q"], { cwd: root });

  const bin = fileURLToPath(
    new URL("../../node_modules/@changesets/cli/bin.js", import.meta.url),
  );
  applyChangesets({
    root,
    candidate: false,
    manifest: manifest("core"),
    changeset: (...args) =>
      execFileSync(process.execPath, [bin, ...args], {
        cwd: root,
        stdio: "pipe",
      }),
  });
  for (const name of ["core", "auth"])
    assert.equal(
      JSON.parse(fs.readFileSync(manifest(name), "utf8")).version,
      "5.1.0",
      name,
    );
});

// ----------------------------------------------------------------- waiting
/** A clock that only `sleep` moves. */
function clock(onSleep = () => {}) {
  let time = 0;
  return {
    now: () => time,
    sleep: async (ms) => {
      time += ms;
      onSleep(time);
    },
  };
}

test("waits until the file of every package answers 200", async () => {
  const published = new Set(["@x/core@2.0.0", "boost@1.3.0"]);
  const held = new Set(["@x/core@2.0.0"]);
  const lines = [];
  const time = clock((ms) => {
    if (ms === 60_000) published.add("@x/micro@2.0.0");
    if (ms === 9 * 60_000) held.clear();
  });
  await waitForTarballs({
    packages: PACKAGES,
    registry: REGISTRY,
    fetch: registry(published, held),
    log: (line) => lines.push(line),
    ...time,
  });
  assert.equal(time.now(), 9 * 60_000);
  assert.match(lines[0], /@x\/core@2\.0\.0 \(the file answers 404\)/);
  assert.match(lines[0], /@x\/micro@2\.0\.0 \(not in the registry's metadata/);
  assert.doesNotMatch(lines.join(), /boost/);
  assert.doesNotMatch(lines.at(-1), /micro/);
  assert.ok(lines.length <= 11, "one line a minute, not one per question");
});

test("stops at the limit with the command that resumes", async () => {
  const time = clock();
  let asked = 0;
  await assert.rejects(
    waitForTarballs({
      packages: PACKAGES.slice(0, 1),
      registry: REGISTRY,
      fetch: async () => {
        asked++;
        throw new Error("offline");
      },
      log: () => {},
      limitMs: 120_000,
      ...time,
    }),
    refused(/@x\/core@2\.0\.0 \(offline\)/, /pnpm release --publish-only/),
  );
  assert.ok(time.now() <= 120_000);
  assert.equal(asked, 9);
});

// ------------------------------------------------------------ built files
const ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);

/** The scripts that `pnpm publish` runs, in its order (10.14, publish.js). */
const PUBLISH_SCRIPTS = [
  "prepublishOnly",
  "prepublish",
  "prepack",
  "prepare",
  "postpack",
  "publish",
  "postpublish",
];

test(
  "publishing the packages runs the guard, and leaves what is built untouched",
  { skip: process.platform === "win32" && "the stand-in is no .exe file" },
  () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "release-publish-"));
    folders.push(root);
    // `npm run build` begins with `clean`, and `npm pack` writes a file.
    const bin = path.join(root, "bin");
    fs.mkdirSync(bin);
    const npm = `#!${process.execPath}
const fs = require("node:fs");
if (process.argv[2] === "pack") fs.writeFileSync("package.tgz", "");
else {
  fs.rmSync("built", { recursive: true });
  fs.mkdirSync("built");
  fs.writeFileSync("built/index.js", "another build");
}`;
    fs.writeFileSync(path.join(bin, "npm"), npm, { mode: 0o755 });
    const env = {
      ...process.env,
      PATH: `${bin}${path.delimiter}${process.env.PATH}`,
    };

    const packages = [];
    for (const group of ["packages", "apps"])
      for (const name of fs.readdirSync(path.join(ROOT, group))) {
        const from = path.join(ROOT, group, name);
        const dir = path.join(root, group, name);
        if (!fs.existsSync(path.join(from, "package.json"))) continue;
        fs.mkdirSync(path.join(dir, "built"), { recursive: true });
        fs.copyFileSync(
          path.join(from, "package.json"),
          path.join(dir, "package.json"),
        );
        const scripts = path.join("scripts", "release");
        if (fs.existsSync(path.join(from, scripts)))
          fs.cpSync(path.join(from, scripts), path.join(dir, scripts), {
            recursive: true,
          });
        fs.writeFileSync(path.join(dir, "built/index.js"), "the tested build");
        const manifest = path.join(dir, "package.json");
        const pkg = JSON.parse(fs.readFileSync(manifest, "utf8"));
        if (!pkg.private) packages.push({ name, dir, manifest, pkg });
      }
    assert.ok(packages.length > 8);

    /** What is in a folder, with the times. */
    const seen = (dir) =>
      fs
        .readdirSync(dir, { recursive: true })
        .toSorted()
        .map((file) => {
          const { ino, mtimeNs } = fs.statSync(path.join(dir, file), {
            bigint: true,
          });
          return `${file} ${ino} ${mtimeNs}`;
        });
    const publish = ({ dir, pkg }) =>
      PUBLISH_SCRIPTS.filter((script) => pkg.scripts[script])
        .map((script) =>
          execSync(pkg.scripts[script], { cwd: dir, env, stdio: "pipe" }),
        )
        .join("");

    const before = packages.map(({ dir }) => seen(dir));
    for (const one of packages)
      assert.match(publish(one), /\[guard\] No file: dep/, one.name);
    assert.deepEqual(
      packages.map(({ dir }) => seen(dir)),
      before,
    );

    for (const one of packages) {
      const dependencies = { x: "file:../x" };
      fs.writeFileSync(
        one.manifest,
        JSON.stringify({ ...one.pkg, dependencies }),
      );
      assert.throws(() => publish(one), /PUBLISH BLOCKED/, one.name);
    }
  },
);

test("a package that is not built, or for another version, is refused", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "release-built-"));
  folders.push(dir);
  const pkg = {
    name: "@x/core",
    version: "2.0.0",
    main: "./lib/index.js",
    bin: { x: "bin/x.js" },
    exports: {
      ".": { import: { types: "./lib/index.d.ts" } },
      "./sub/*": "./lib/sub/*.js",
      "./package.json": "./package.json",
    },
  };
  const write = (file, text = "") => {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  };
  const refuses = (message) =>
    assert.throws(
      () => assertBuilt([{ dir, pkg }]),
      refused(message, /^pnpm build --force && pnpm release --publish-only$/),
    );
  write("package.json", JSON.stringify(pkg));
  refuses(/@x\/core has no lib\/index\.js/);
  write("lib/index.js");
  refuses(/has no bin\/x\.js/);
  write("bin/x.js");
  refuses(/has no lib\/index\.d\.ts/);
  write("lib/index.d.ts");
  assertBuilt([{ dir, pkg }]);
  write("lib/package.json", JSON.stringify({ ...pkg, version: "1.9.0" }));
  refuses(/@x\/core\/lib was built as v1\.9\.0, not v2\.0\.0/);
  write("lib/package.json", JSON.stringify(pkg));
  assertBuilt([{ dir, pkg }]);
});

// -------------------------------------------------------- the whole script
/**
 * What npm, pnpm and gh do in script(). They write down the calls that change
 * something, and pnpm also which refs the templates have when it publishes,
 * and for which versions the packages were built.
 */
const STAND_IN = `#!${process.execPath}
const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const [program, args] = [path.basename(process.argv[1]), process.argv.slice(2)];
const { STATE, REGISTRY_URL, STOP_AFTER, NOT_BUILT, HANG } = process.env;
const file = path.join(STATE, "state.json");
const state = JSON.parse(fs.readFileSync(file, "utf8"));
const call = args.slice(0, 2).join(" ");
const manifests = ["core", "micro"].map((dir) => "packages/" + dir + "/package.json");
let status = 0;
if (program === "npm") console.log(call === "config get" ? REGISTRY_URL : "me");
if (program === "gh" && call === "release view" && !state.releases.includes(args.slice(2).join(" "))) {
  console.error("release not found");
  status = 1;
}
if (program === "gh" && call === "release create") {
  const repo = args.includes("--repo") ? " --repo " + args[args.indexOf("--repo") + 1] : "";
  state.releases.push(args[2] + repo);
  state.log.push("gh " + args[2] + repo);
}
if (program === "pnpm" && args[0] === "pack") console.log("package.tgz");
if (program === "pnpm" && args[0] === "build") {
  for (const name of manifests) {
    const lib = path.join(path.dirname(name), "lib");
    fs.rmSync(lib, { recursive: true, force: true });
    if (NOT_BUILT && name.includes(NOT_BUILT)) continue;
    fs.mkdirSync(lib);
    fs.writeFileSync(path.join(lib, "index.js"), "");
    fs.copyFileSync(name, path.join(lib, "package.json"));
  }
}
if (program === "pnpm" && call === "changeset version") {
  const note = fs.readdirSync(".changeset").find((name) => name.startsWith("release-"));
  const version = note.slice("release-".length, -".md".length);
  fs.rmSync(".changeset/" + note);
  for (const name of manifests)
    fs.writeFileSync(name, JSON.stringify({ ...JSON.parse(fs.readFileSync(name)), version }, null, 2));
}
if (program === "pnpm" && call === "changeset publish") {
  if (HANG) {
    console.log("publishing");
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20_000);
  }
  state.code = process.env.NPM_CONFIG_OTP;
  const refs = execFileSync("git", ["ls-remote", path.join(STATE, "templates.git")], { encoding: "utf8" });
  state.log.push("publish " + args.slice(2).join(" "));
  state.refsAtPublish.push(refs.trim());
  state.builtAtPublish = manifests.map((name) =>
    JSON.parse(fs.readFileSync(name.replace("package.json", "lib/package.json"))).version);
  for (const name of manifests.slice(0, STOP_AFTER || undefined)) {
    const pkg = JSON.parse(fs.readFileSync(name));
    state.published.push(pkg.name + "@" + pkg.version);
  }
  status = STOP_AFTER ? 1 : 0;
}
fs.writeFileSync(file, JSON.stringify(state));
process.exit(status);
`;

/**
 * index.mjs itself, in the repository of world(). git sends the address of
 * the real templates repository to the local one, and may not use a network.
 */
async function script(t, { latest = "1.0.0", branch = "main" } = {}) {
  const w = world();
  const state = path.join(w.root, "state.json");
  const read = () => JSON.parse(fs.readFileSync(state, "utf8"));
  fs.writeFileSync(
    state,
    JSON.stringify({ log: [], releases: [], published: [], refsAtPublish: [] }),
  );
  const bin = path.join(w.root, "bin");
  fs.mkdirSync(bin);
  for (const name of ["npm", "pnpm", "gh"])
    fs.writeFileSync(path.join(bin, name), STAND_IN, { mode: 0o755 });
  const config = path.join(w.root, "gitconfig");
  fs.writeFileSync(config, "");
  const real = "git@github.com:expressots/templates.git";
  const instead = (key, to) =>
    w.git("config", "--file", config, `url.${to}.${key}`, real);
  instead("insteadOf", w.templatesRepo);

  const here = path.dirname(fileURLToPath(import.meta.url));
  const files = fs.readdirSync(here).filter((name) => /^\w+\.mjs$/.test(name));
  for (const name of files)
    w.write(
      `scripts/release/${name}`,
      fs.readFileSync(path.join(here, name), "utf8"),
    );
  w.write(".gitignore", ".release-reports\nlib\n");
  w.write(".changeset/config.json", JSON.stringify({ fixed: [LOCKED] }));
  w.write("apps/.keep", "");
  w.write("examples/.keep", "");
  for (const name of ["core", "micro"]) {
    const pkg = { name: `@x/${name}`, version: "2.0.0", main: "lib/index.js" };
    w.write(`packages/${name}/package.json`, JSON.stringify(pkg, null, 2));
  }
  w.write(
    "templates/app/package.json",
    JSON.stringify({ dependencies: { "@x/core": "2.0.0" } }),
  );
  w.commit("chore: the rest of the repository");
  if (branch !== "main") w.git("switch", "-q", "-c", branch);
  w.git("push", "-q", "-u", "origin", branch);

  const server = http.createServer((req, res) => {
    const name = decodeURIComponent(req.url.slice(1));
    if (name.startsWith("files/")) return res.end();
    const versions = {};
    for (const id of read().published) {
      const at = id.lastIndexOf("@");
      const tarball = `http://${req.headers.host}/files/${id}`;
      if (id.slice(0, at) === name)
        versions[id.slice(at + 1)] = { dist: { tarball } };
    }
    res.end(JSON.stringify({ versions, "dist-tags": { latest } }));
  });
  await once(server.listen(0, "127.0.0.1"), "listening");
  t.after(() => server.close());

  const env = {
    ...w.env,
    GIT_CONFIG_GLOBAL: config,
    GIT_ALLOW_PROTOCOL: "file",
    PATH: `${bin}${path.delimiter}${process.env.PATH}`,
    STATE: w.root,
    REGISTRY_URL: `http://127.0.0.1:${server.address().port}/`,
  };
  const release = async (args, stopAfter = "", notBuilt = "") => {
    const file = path.join(w.work, "scripts/release/index.mjs");
    const child = spawn(
      process.execPath,
      [file, "--yes", "--skip-smoke", ...args],
      {
        cwd: w.work,
        env: { ...env, STOP_AFTER: stopAfter, NOT_BUILT: notBuilt },
      },
    );
    let output = "";
    child.stdout.on("data", (data) => (output += data));
    child.stderr.on("data", (data) => (output += data));
    const [status] = await once(child, "close");
    return { status, output };
  };
  /** In a process group of its own, for Ctrl-C, and without --yes. */
  const start = (args, more = {}) => {
    const file = path.join(w.work, "scripts/release/index.mjs");
    const child = spawn(process.execPath, [file, "--skip-smoke", ...args], {
      cwd: w.work,
      env: { ...env, ...more },
      detached: true,
    });
    const run = { child, output: "" };
    const listen = (data) => {
      run.output += data;
      run.seen?.();
    };
    child.stdout.on("data", listen);
    child.stderr.on("data", listen);
    run.until = (text) =>
      new Promise((resolve, reject) => {
        run.seen = () => run.output.includes(text) && resolve();
        child.once("close", () => reject(new Error(run.output)));
        run.seen();
      });
    run.closed = once(child, "close");
    return run;
  };
  return { ...w, read, release, start, instead };
}

const POSIX = {
  skip: process.platform === "win32" && "the stand-ins are no .exe files",
};

const LINES = [
  {
    name: "the newest line",
    version: "2.0.1",
    distTag: "latest",
    branch: "main",
  },
  {
    name: "a candidate",
    args: ["--candidate"],
    version: "2.0.1-rc.1",
    distTag: "next",
  },
  {
    name: "an older line",
    options: { latest: "3.0.0", branch: "2.x" },
    version: "2.0.1",
    distTag: "latest-2",
    branch: "2.x",
  },
];
test(
  "the script: the templates tag, a publish that stops, the rest",
  { ...POSIX, concurrency: true },
  (t) =>
    Promise.all(
      LINES.map(({ name, options, args, version, distTag, branch }) =>
        t.test(name, async (t) => {
          const w = await script(t, options);
          const before = w.templatesRefs();
          const tag = `refs/tags/v${version}`;

          const first = await w.release(args ?? [], "1");
          assert.equal(first.status, 1, first.output);
          assert.match(
            first.output,
            /finish with: pnpm release --publish-only/,
          );
          const tagged = w.templatesRefs();
          assert.ok(tagged[tag], first.output);
          assert.match(
            w.templatesFile(`v${version}`),
            new RegExp(`"${version}"`),
          );
          // Only the tag is new, and it was there when the publish began.
          const { [tag]: _, [`${tag}^{}`]: commit, ...others } = tagged;
          assert.deepEqual(others, before);
          assert.match(w.read().refsAtPublish[0], new RegExp(`${tag}$`, "m"));
          assert.deepEqual(w.read().published, [`@x/core@${version}`]);
          assert.deepEqual(w.read().builtAtPublish, [version, version]);
          assert.doesNotMatch(w.git("ls-remote", "origin"), new RegExp(tag));

          const second = await w.release(["--publish-only"]);
          assert.equal(second.status, 0, second.output);
          assert.match(second.output, /the tag exists already/);
          assert.deepEqual(w.templatesRefs(), {
            ...tagged,
            ...(branch && { HEAD: branch === "main" ? commit : before.HEAD }),
            ...(branch && { [`refs/heads/${branch}`]: commit }),
          });
          assert.match(
            w.git("ls-remote", "origin"),
            new RegExp(`${tag}$`, "m"),
          );
          assert.deepEqual(w.read().log, [
            `publish --tag ${distTag}`,
            `publish --tag ${distTag}`,
            `gh v${version} --repo expressots/templates`,
            `gh v${version}`,
          ]);

          const third = await w.release(["--publish-only"]);
          assert.equal(third.status, 1);
          assert.match(third.output, /is complete/);
        }),
      ),
    ),
);

test(
  "the script publishes nothing when the templates tag is another or cannot be pushed",
  POSIX,
  async (t) => {
    const w = await script(t);
    w.instead("pushInsteadOf", path.join(w.root, "refused"));
    const before = w.templatesRefs();
    const readOnly = await w.release([]);
    assert.equal(readOnly.status, 1);
    assert.match(readOnly.output, /Cannot push to git@github\.com/);
    assert.deepEqual(w.templatesRefs(), before);
    assert.equal(w.git("status", "--porcelain"), "");
    assert.equal(w.git("log", "-1", "--format=%s").includes("v2.0.1"), false);

    const other = await script(t);
    other.git("push", "-q", other.templatesRepo, "v1.0.0:refs/tags/v2.0.1");
    const refs = other.templatesRefs();
    for (const args of [[], ["--publish-only"]]) {
      const { status, output } = await other.release(args);
      assert.equal(status, 1);
      assert.match(output, /Tag v2\.0\.1 in expressots\/templates has other/);
    }
    assert.deepEqual(other.templatesRefs(), refs);
    assert.deepEqual([...w.read().log, ...other.read().log], []);
  },
);

test(
  "the script puts nothing online when a package is not built",
  POSIX,
  async (t) => {
    const w = await script(t);
    const refs = () => [w.templatesRefs(), w.git("ls-remote", "origin")];
    const before = refs();
    for (const args of [[], ["--publish-only"]]) {
      const { status, output } = await w.release(args, "", "micro");
      assert.equal(status, 1, output);
      assert.match(output, /@x\/micro has no lib\/index\.js/);
      assert.match(output, /Fix: pnpm build --force && pnpm release --publish/);
      assert.deepEqual(refs(), before);
      assert.deepEqual(w.read().log, []);
    }
    const { status, output } = await w.release(["--publish-only"]);
    assert.equal(status, 0, output);
  },
);

// ------------------------------------------------- smoke test and commands
test("the smoke test overrides every packed package and keeps its own", () => {
  const linked = linkTarballs(
    {
      name: "app",
      dependencies: { "@x/core": "2.0.0", express: "5.2.1" },
      overrides: { glob: "^14.0.7" },
    },
    { "@x/core": "/t/core.tgz", "@x/micro": "/t/micro.tgz" },
  );
  assert.deepEqual(linked, {
    name: "app",
    dependencies: { "@x/core": "file:/t/core.tgz", express: "5.2.1" },
    overrides: {
      glob: "^14.0.7",
      "@x/core": "file:/t/core.tgz",
      "@x/micro": "file:/t/micro.tgz",
    },
  });
});

test("a v4 project keeps v4's core, under core's name", () => {
  const spec = "npm:@expressots/compat@4.6.2";
  assert.equal(pinned(spec, "5.0.0"), "npm:@expressots/compat@5.0.0");
  assert.equal(pinned("4.6.2", "5.0.0"), "5.0.0");

  const tarballs = {
    "@expressots/core": "/t/core.tgz",
    "@expressots/compat": "/t/compat.tgz",
  };
  const v4 = linkTarballs(
    { dependencies: { "@expressots/core": spec } },
    tarballs,
  );
  assert.equal(v4.dependencies["@expressots/core"], "file:/t/compat.tgz");
  assert.equal(v4.overrides["@expressots/core"], "file:/t/compat.tgz");
  assert.equal(v4.overrides["@expressots/core-v5"], "file:/t/core.tgz");
  // Also a project that lists 4.x itself, and one that is linked again.
  const linked = "file:/t/expressots-compat-5.0.0-linked-a8d8d5a0.tgz";
  for (const spec of ["4.6.5", "^4.6.5", linked])
    assert.equal(
      linkTarballs({ dependencies: { "@expressots/core": spec } }, tarballs)
        .dependencies["@expressots/core"],
      "file:/t/compat.tgz",
      spec,
    );
  const v5 = linkTarballs(
    { dependencies: { "@expressots/core": "5.0.0" } },
    tarballs,
  );
  assert.equal(v5.dependencies["@expressots/core"], "file:/t/core.tgz");
});

test(
  "npm's code is asked once, and goes to the publish",
  { ...POSIX, timeout: 60_000 },
  async (t) => {
    const w = await script(t);
    assert.equal((await w.release([], "1")).status, 1);
    // As if npm had taken neither of the two.
    const state = path.join(w.root, "state.json");
    fs.writeFileSync(state, JSON.stringify({ ...w.read(), published: [] }));
    const run = w.start(["--publish-only"]);
    await run.until("[y/N]");
    run.child.stdin.write("y\n");
    await run.until("one-time code, for all 2 packages");
    run.child.stdin.write("123456\n");
    await run.closed;
    assert.equal(w.read().code, "123456");
    assert.equal(run.output.split("one-time code").length, 2, run.output);
    assert.equal(run.output.includes("123456"), false);
  },
);

test(
  "Ctrl-C while it publishes names the command that resumes",
  { ...POSIX, timeout: 60_000 },
  async (t) => {
    const w = await script(t);
    const run = w.start(["--yes"], { HANG: "1" });
    await run.until("publishing");
    process.kill(-run.child.pid, "SIGINT");
    const [status] = await run.closed;
    assert.notEqual(status, 0);
    assert.match(run.output, /pnpm release --publish-only/);
    assert.deepEqual(w.read().published, []);
  },
);

test("the commands it prints push the tags", () => {
  const w = world();
  w.paste(tagByHand("2.0.0"));
  assert.match(w.git("ls-remote", "origin"), /refs\/tags\/v2\.0\.0\^{}/);

  // Also when the content is there already and only the tag is missing.
  w.sync();
  w.git("push", "-q", w.templatesRepo, ":refs/tags/v2.0.0");
  w.gitIn(w.root, "clone", "-q", "--no-tags", "templates.git", "by-hand");
  w.paste(templatesTagByHand(LINE), path.join(w.root, "by-hand"));
  assert.match(w.git("ls-remote", w.templatesRepo), /refs\/tags\/v2\.0\.0\^{}/);

  assert.equal(
    releaseCommand(LINE, "1.0.0"),
    'gh release create v2.0.0 --title "ExpressoTS 2.0.0" --generate-notes --notes-start-tag v1.0.0',
  );
  assert.doesNotMatch(releaseCommand(LINE), /notes-start-tag/);
  assert.equal(
    templatesReleaseCommand(LINE),
    'gh release create v2.0.0 --repo expressots/templates --title "ExpressoTS Templates 2.0.0" --generate-notes',
  );
});

test("Windows: npm and pnpm start without their .cmd files", () => {
  const windows = (program, execpath) =>
    programFile(program, { platform: "win32", node: "/n/node.exe", execpath });
  const script = "C:\\my $tools\\pnpm\\bin\\pnpm.cjs";
  assert.deepEqual(windows("pnpm", script), ["/n/node.exe", script]);
  assert.deepEqual(windows("pnpm", "C:\\pnpm.exe"), ["C:\\pnpm.exe"]);
  assert.deepEqual(windows("npm", script), [
    "/n/node.exe",
    path.join("/n", "node_modules/npm/bin/npm-cli.js"),
  ]);
  assert.deepEqual(windows("git", script), ["git"]);
  // Started by npm, or by node itself: the message says what to do.
  for (const other of ["", "C:\\npm\\bin\\npm-cli.js"])
    assert.throws(() => windows("pnpm", other), /pnpm release$/);

  for (const program of ["npm", "pnpm", "yarn", "bun", "git"])
    assert.deepEqual(programFile(program, { platform: "linux" }), [program]);
});

test("Windows: yarn and bun are found on PATH, and start without their .cmd files", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "with space "));
  try {
    const write = (file, text = "") => {
      fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      fs.writeFileSync(path.join(root, file), text);
    };
    const windows = (program, ...dirs) =>
      programFile(program, {
        platform: "win32",
        node: "/n/node.exe",
        searchPath: ["", ...dirs.map((dir) => path.join(root, dir))].join(
          path.delimiter,
        ),
      });
    // The lines that matter of the files that npm and corepack write.
    const npm = (file) =>
      `@ECHO off\r\nSET dp0=%~dp0\r\n  SET "_prog=%dp0%\\node.exe"\r\nendLocal & "%_prog%"  "%dp0%\\${file}" %*\r\n`;
    write("npm/yarn.cmd", npm("node_modules\\yarn\\bin\\yarn.js"));
    write(
      "npm/bun.cmd",
      npm("node_modules\\bun\\bin\\bun.exe").replace('"%_prog%"  ', ""),
    );
    write(
      "corepack/yarn.cmd",
      '@IF EXIST "%~dp0\\node.exe" (\r\n  "%~dp0\\node.exe"  "%~dp0\\..\\dist\\yarn.js" %*\r\n)\r\n',
    );
    write("exe/bun.exe");
    write("other/yarn.cmd", "@mise x -- yarn %*\r\n");

    const yarn = path.join(root, "npm/node_modules/yarn/bin/yarn.js");
    assert.deepEqual(windows("yarn", "npm"), ["/n/node.exe", yarn]);
    assert.deepEqual(windows("yarn", "corepack", "npm"), [
      "/n/node.exe",
      path.join(root, "dist/yarn.js"),
    ]);
    assert.deepEqual(windows("bun", "npm", "exe"), [
      path.join(root, "npm/node_modules/bun/bin/bun.exe"),
    ]);
    assert.deepEqual(windows("bun", "exe", "npm"), [
      path.join(root, "exe/bun.exe"),
    ]);
    // A .cmd file that does something else needs a shell: the next one is used.
    assert.deepEqual(windows("yarn", "other", "npm"), ["/n/node.exe", yarn]);
    assert.throws(
      () => windows("yarn", "other", "exe"),
      /npm install --global yarn$/,
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ------------------------------------------------- output of a program
const node = (script, options) =>
  exec("node", ["-e", script], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    ...options,
  });
const failed = (...args) => {
  try {
    node(...args);
  } catch (error) {
    return failure(error);
  }
  return assert.fail("it did not fail");
};

test("a program can write more than the 1 MiB that Node collects by default", () => {
  const size = 3 * 2 ** 20;
  assert.equal(node(`console.log("x".repeat(${size}))`).length, size + 1);
});

test("the report says why Node stopped a program, and shows its last lines", () => {
  const log = "for (let i = 1; i <= 20; i++) console.log('line ' + i);";
  const full = failed(log, { maxBuffer: 100 });
  assert.match(full.detail, /^ENOBUFS: /);
  assert.match(full.tail, /^line \d+$/m);

  const late = failed(`${log} setInterval(() => {}, 1000)`, { timeout: 2000 });
  assert.match(late.detail, /^ETIMEDOUT: /);
  assert.match(late.tail, /^line 6\n[^]*\nline 20$/);

  assert.match(failed("", { cwd: "/no/such/folder" }).detail, /^ENOENT: /);
  assert.equal(
    failure({ status: null, signal: "SIGKILL", stdout: "a line" }).detail,
    "ended by SIGKILL",
  );

  // The program itself failed: its output says why.
  assert.deepEqual(failed("console.error('no'); process.exitCode = 1"), {
    detail: "no",
    tail: "no",
  });
});

// ------------------------------------------------- pack:local and try-v5
/** A checkout with two packages, where npm, npx and pnpm write down a call. */
function checkout() {
  const root = fs.realpathSync.native(
    fs.mkdtempSync(path.join(os.tmpdir(), "local $HOME test-")),
  );
  folders.push(root);
  const write = (file, text, mode) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text, { mode });
  };
  for (const file of [
    "pack-local.mjs",
    "try-v5.mjs",
    "release/exec.mjs",
    "release/steps.mjs",
  ])
    write(
      `work/scripts/${file}`,
      fs.readFileSync(new URL(`../${file}`, import.meta.url), "utf8"),
    );
  for (const name of ["cli", "core"])
    write(
      `work/packages/${name}/package.json`,
      JSON.stringify({
        name: `@expressots/${name}`,
        version: "1.0.0",
        main: "bin/cli.js",
      }),
    );
  write("work/packages/core/bin/cli.js", "");
  // new <name> -p <pm> -d <folder>
  write(
    "work/packages/cli/bin/cli.js",
    `const fs = require("node:fs"), path = require("node:path");
const [, name, , , , dir] = process.argv.slice(2);
fs.mkdirSync(path.join(dir, name));
fs.writeFileSync(path.join(dir, name, "package.json"), '{"dependencies":{"@expressots/core":"1.0.0"}}');`,
  );
  const log = path.join(root, "calls");
  for (const program of ["npm", "npx", "pnpm"]) {
    const text = `#!/usr/bin/env node
const fs = require("node:fs"), path = require("node:path");
const args = process.argv.slice(2);
if (args[0] === "pack")
  fs.writeFileSync(path.join(args[2], "expressots-" + path.basename(process.cwd()) + "-1.0.0.tgz"), "");
fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify({ program: "${program}", cwd: process.cwd(), args }) + "\\n");`;
    write(`bin/${program}`, text, 0o755);
    write(`bin/${program}.cjs`, text);
  }

  const env = {
    ...process.env,
    INIT_CWD: root,
    npm_execpath: path.join(root, "bin/pnpm.cjs"),
  };
  const windows = process.platform === "win32";
  if (!windows)
    env.PATH = [
      path.join(root, "bin"),
      path.dirname(process.execPath),
      env.PATH,
    ].join(path.delimiter);
  const start = (script, ...args) =>
    spawnSync(
      process.execPath,
      [path.join(root, "work/scripts", script), ...args],
      { cwd: root, env, encoding: "utf8" },
    );
  /** What a person does: the lines go into a shell. Returns the calls. */
  const paste = (...lines) => {
    fs.rmSync(log, { force: true });
    if (windows) {
      const stubs = ["npm", "npx", "pnpm"].map(
        (p) =>
          `function ${p} { & '${process.execPath}' '${path.join(root, "bin", p)}.cjs' @args }`,
      );
      write("paste.ps1", [...stubs, ...lines].join("\r\n"));
      execFileSync(
        "powershell",
        [
          ...["-NoProfile", "-ExecutionPolicy", "Bypass"],
          ...["-File", path.join(root, "paste.ps1")],
        ],
        { cwd: root, env, stdio: "pipe" },
      );
    } else execSync(lines.join("\n"), { cwd: root, env, stdio: "pipe" });
    return fs
      .readFileSync(log, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
  };
  return { root, start, paste };
}

/** The one printed line that starts with a command. */
function printed(text, command) {
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith(command));
  assert.equal(lines.length, 1, `${command} in:\n${text}`);
  return lines[0];
}

test("the commands pack:local prints work from a folder with a space", () => {
  const { root, start, paste } = checkout();
  const { status, stdout, stderr } = start("pack-local.mjs");
  assert.equal(status, 0, stderr);
  const [cli, core] = ["cli", "core"].map((name) =>
    path.join(root, "work/.local-packs", `expressots-${name}-1.0.0.tgz`),
  );

  const [install] = paste(printed(stdout, "npm install"));
  assert.deepEqual(install.args, ["install", cli, core]);

  const [scaffold] = paste(printed(stdout, "pnpm try-v5"));
  assert.deepEqual(scaffold.args, ["try-v5", "../my-v5-app"]);
  // `new` of the packed CLI would copy the published templates.
  assert.doesNotMatch(stdout, /EXPRESSOTS_TEMPLATE_REF|expressots new/);
});

test("the commands try-v5 prints work from a folder with a space", () => {
  const { root, start, paste } = checkout();
  const app = path.join(root, "app");
  const made = start("try-v5.mjs", "app", "--pm", "pnpm");
  assert.equal(made.status, 0, made.stderr);

  const [dev] = paste(
    printed(made.stdout, "cd "),
    printed(made.stdout, "pnpm run dev"),
  );
  assert.deepEqual(dev.args, ["run", "dev"]);
  assert.equal(fs.realpathSync.native(dev.cwd), app);

  const again = start("try-v5.mjs", "app");
  assert.equal(again.status, 1);
  for (const text of [made.stdout, again.stderr]) {
    const [link] = paste(printed(text, "pnpm pack:local"));
    assert.deepEqual(link.args, ["pack:local", "--link", app]);
  }
});

test("a quoted path stays as it is in the shell that takes it", () => {
  assert.equal(quotePath('/a b/$x`"\\', "linux"), '"/a b/\\$x\\`\\"\\\\"');
  assert.equal(quotePath("C:\\a b\\$x`", "win32"), '"C:\\a b\\`$x``"');
});

// ------------------------------------------------ the smoke test's server
test("stopTree ends a process and what it started", async (t) => {
  // `close` comes when nobody holds stdout any more: the inner one does too.
  const inner = "console.log('up'); setInterval(() => {}, 1000)";
  const outer = `require("node:child_process").spawn(process.execPath, ["-e", ${JSON.stringify(inner)}], { stdio: "inherit" }); setInterval(() => {}, 1000)`;
  const child = spawn(process.execPath, ["-e", outer], {
    detached: true,
    stdio: ["ignore", "pipe", "inherit"],
  });
  t.after(() => stopTree(child));
  await once(child.stdout, "data");
  const closed = once(child, "close", { signal: AbortSignal.timeout(20_000) });
  assert.equal(stopTree(child), undefined);
  await closed;
  assert.equal(stopTree(child), undefined);
});

test("Windows: stopTree ends only the process it is given, or says why not", () => {
  const calls = [];
  const stop = (child, error) =>
    stopTree(
      { pid: 42, exitCode: null, signalCode: null, ...child },
      {
        platform: "win32",
        run: (program, args) => {
          calls.push([program, ...args]);
          if (error) throw Object.assign(new Error("failed"), error);
        },
      },
    );
  assert.equal(stop(), undefined);
  assert.deepEqual(calls.splice(0), [["taskkill", "/pid", "42", "/T", "/F"]]);

  // Its number can belong to another process by now.
  stop({ exitCode: 1 });
  stop({ signalCode: "SIGTERM" });
  stop({ pid: undefined });
  assert.deepEqual(calls, []);

  assert.equal(stop({}, { status: 128, stderr: "not found" }), undefined);
  assert.equal(
    stop({}, { status: 1, stderr: "ERROR: no.\r\nAccess is denied.\r\n" }),
    "ERROR: no. Access is denied.",
  );
  assert.equal(stop({}, { code: "ENOENT" }), "failed");
});
