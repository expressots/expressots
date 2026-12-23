/**
 * node --test scripts/release/steps.test.mjs   (first part of `pnpm test`)
 *
 * Runs releases against local bare repositories. npm and gh are stand-ins, and
 * `run` refuses every other command, so nothing leaves this machine.
 */
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import {
  hasRelease,
  linkTarballs,
  planResume,
  previousVersion,
  pushTags,
  releaseCommand,
  syncTemplates,
  tagByHand,
  templatesByHand,
  waitForTarballs,
} from "./steps.mjs";

const REGISTRY = "https://registry.test/";
const PACKAGES = [
  { name: "@x/core", version: "2.0.0" },
  { name: "@x/micro", version: "2.0.0" },
  { name: "boost", version: "1.3.0" }, // its own version, never tagged
];
const LOCKED = ["@x/core", "@x/micro"];
const TAGS = ["v2.0.0", "@x/core@2.0.0", "@x/micro@2.0.0"];

const folders = [];
after(() =>
  folders.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })),
);

/** A release commit for 2.0.0 that is not pushed; 1.0.0 is released. */
function world() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "release-test-"));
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

  const run = (command, { cwd = work } = {}) => {
    const gh = command.match(/^gh release (view|create) (\S+)(.*)$/);
    if (gh) {
      const [, action, tag, rest] = gh;
      const id = `${rest.match(/--repo (\S+)/)?.[1] ?? "here"} ${tag}`;
      if (action === "create") releases.add(id);
      else if (!releases.has(id))
        throw Object.assign(new Error("failed"), {
          stderr: "release not found",
        });
      return "";
    }
    assert.match(command, /^git /, "only git runs for real");
    return execSync(command, {
      cwd,
      env,
      encoding: "utf8",
      stdio: "pipe",
    }).trim();
  };
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(work, file)), { recursive: true });
    fs.writeFileSync(path.join(work, file), text);
  };
  const commit = (message) => {
    run("git add -A");
    run(`git commit -q -m "${message}"`);
    return run("git rev-parse HEAD");
  };
  const core = (version) =>
    write(
      "packages/core/package.json",
      JSON.stringify({ name: "@x/core", version }, null, 2),
    );

  for (const repo of ["origin.git", "templates.git"])
    run(`git init -q --bare -b main ${repo}`, { cwd: root });
  run("git clone -q origin.git work", { cwd: root });
  run("git checkout -q -b main");
  core("1.0.0");
  write("templates/app/package.json", "1.0.0");
  commit("one");
  run('git tag -a v1.0.0 -m "1"');
  run("git push -q -u origin main --follow-tags");
  // The templates repository has a file that the new content drops.
  const seed = path.join(root, "seed");
  run("git clone -q templates.git seed", { cwd: root });
  fs.writeFileSync(path.join(seed, "old.txt"), "old");
  run("git add -A", { cwd: seed });
  run('git commit -q -m "one"', { cwd: seed });
  run("git push -q origin HEAD:main", { cwd: seed });

  core("2.0.0");
  write("templates/app/package.json", "2.0.0");
  const release = commit("chore(release): v2.0.0");

  const published = new Set(["boost@1.3.0"]);
  const w = { root, work, run, write, commit, release, releases, published };
  w.templatesRepo = templatesRepo;
  w.fetch = registry(published);
  w.sync = () =>
    syncTemplates({
      version: "2.0.0",
      templatesRepo,
      templatesDir: path.join(work, "templates"),
      run,
    });
  w.tag = () => pushTags({ version: "2.0.0", lockedNames: LOCKED, run });
  w.plan = (options) =>
    planResume({
      version: "2.0.0",
      packages: PACKAGES,
      lockedNames: LOCKED,
      pendingChangesets: [],
      registry: REGISTRY,
      templatesRepo,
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
    run("gh release create v2.0.0 --repo expressots/templates");
    w.tag();
    run("gh release create v2.0.0");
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
  w.run('git tag "@x/core@2.0.0" -m "by changesets"');
  const plan = await w.plan();
  assert.deepEqual(plan.unpublished, []);
  assert.deepEqual(await w.missing(), [...FROM_TEMPLATES, ...HERE]);

  assert.deepEqual(w.tag(), TAGS);
  const origin = w.run("git ls-remote origin");
  for (const tag of TAGS)
    assert.match(origin, new RegExp(`${w.release}\trefs/tags/${tag}\\^{}`));
  assert.match(origin, new RegExp(`${w.release}\trefs/heads/main`));
});

test("stopped after the templates tag: it is not made again", async () => {
  const w = world();
  w.publish(...LOCKED);
  assert.equal(w.sync(), "content updated");
  assert.deepEqual(await w.missing(), [FROM_TEMPLATES[1], ...HERE]);

  const before = w.run(`git ls-remote ${w.templatesRepo}`);
  assert.equal(w.sync(), "the tag exists already");
  assert.equal(w.run(`git ls-remote ${w.templatesRepo}`), before);
});

test("stopped between the templates commit and its tag: only the tag", async () => {
  const w = world();
  w.sync();
  w.run(`git push -q ${w.templatesRepo} :refs/tags/v2.0.0`);
  assert.equal(w.sync(), "no content changes, tag only");
});

test("stopped after the tag here: only the GitHub release", async () => {
  const w = world();
  w.publish(...LOCKED);
  w.sync();
  w.run("gh release create v2.0.0 --repo expressots/templates");
  w.tag();
  assert.deepEqual(await w.missing(), ["GitHub release v2.0.0"]);
  assert.deepEqual(w.tag(), []);
  assert.equal(previousVersion({ version: "2.0.0", run: w.run }), "1.0.0");
});

test("tags that were made but not pushed are pushed, lightweight or not", async () => {
  const w = world();
  w.run("git tag v2.0.0");
  assert.ok((await w.missing()).includes("tag v2.0.0"));
  assert.deepEqual(w.tag(), TAGS);
  assert.match(w.run("git ls-remote origin"), /refs\/tags\/v2\.0\.0$/m);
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
  const before = w.run("git ls-remote origin");
  const error = refused(
    /Tag v2\.0\.0 is on/,
    new RegExp(`git switch --detach ${w.release}[^]*git tag -d v2\\.0\\.0`),
  );
  await assert.rejects(w.plan(), error);
  assert.throws(w.tag, error);
  assert.equal(w.run("git ls-remote origin"), before);

  // The first fix it prints works.
  w.run(`git switch -q --detach ${w.release}`);
  assert.ok(!(await w.missing()).includes("tag v2.0.0"));
  assert.deepEqual(w.tag(), []);
});

test("a detached commit that origin does not have is not tagged", () => {
  const w = world();
  w.run("git switch -q --detach");
  assert.throws(w.tag, refused(/no branch of origin/, /HEAD:main/));
  assert.doesNotMatch(w.run("git ls-remote origin"), /v2\.0\.0/);
});

test("a templates tag with other content is an error, and is not moved", async () => {
  const w = world();
  w.run(`git push -q ${w.templatesRepo} v1.0.0:refs/tags/v2.0.0`);
  const before = w.run(`git ls-remote ${w.templatesRepo}`);
  const error = refused(/other content/, /--skip-templates[^]*:refs\/tags/);
  await assert.rejects(w.plan(), error);
  assert.throws(w.sync, error);
  assert.equal(w.run(`git ls-remote ${w.templatesRepo}`), before);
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

/** The parts of a printed command, as a shell that knows `&&` runs them. */
const byHand = (run, command, options) =>
  command.split(" && ").forEach((part) => run(part, options));

test("the commands it prints push the tags", () => {
  const w = world();
  byHand(w.run, tagByHand("2.0.0"));
  assert.match(w.run("git ls-remote origin"), /refs\/tags\/v2\.0\.0\^{}/);

  // Also when the content is there already and only the tag is missing.
  w.sync();
  w.run(`git push -q ${w.templatesRepo} :refs/tags/v2.0.0`);
  w.run("git clone -q --no-tags templates.git by-hand", { cwd: w.root });
  byHand(w.run, templatesByHand("2.0.0"), {
    cwd: path.join(w.root, "by-hand"),
  });
  assert.match(
    w.run(`git ls-remote ${w.templatesRepo}`),
    /refs\/tags\/v2\.0\.0\^{}/,
  );

  assert.match(releaseCommand("2.0.0", "1.0.0"), /--notes-start-tag v1\.0\.0$/);
  assert.doesNotMatch(releaseCommand("2.0.0"), /notes-start-tag/);
});
