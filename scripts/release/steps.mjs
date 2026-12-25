/**
 * What a release consists of: what is done, what is missing, what to wait for.
 *
 * Every function takes `run(program, args, { cwd })` and `fetch` as arguments, so
 * steps.test.mjs can run a whole release against a local bare repository.
 * `run` returns the trimmed output and throws when the program fails.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const RESUME = "pnpm release --publish-only";

/** Packages whose content is released; a change here needs a new version. */
const RELEASED_FOLDERS = ["packages", "apps", "templates"];

/** An error that names its fix. index.mjs prints `message`, then `fix`. */
export class ReleaseError extends Error {
  constructor(message, fix) {
    super(message);
    this.fix = fix;
  }
}

const short = (commit) => commit.slice(0, 8);

// ------------------------------------------------------------- smoke test
/**
 * Point a project at the packed tarballs. The overrides reach the packages it
 * does not list (core depends on compat and micro): right after the version bump their
 * version is on no registry. npm refuses an override that differs from a
 * direct dependency, so both get the same `file:` address.
 */
export function linkTarballs(pkg, tarballs) {
  const files = Object.fromEntries(
    Object.entries(tarballs).map(([name, file]) => [name, `file:${file}`]),
  );
  const linked = { ...pkg, overrides: { ...pkg.overrides, ...files } };
  for (const section of ["dependencies", "devDependencies"]) {
    if (!pkg[section]) continue;
    linked[section] = Object.fromEntries(
      Object.entries(pkg[section]).map(([name, spec]) => [
        name,
        files[name] ?? spec,
      ]),
    );
  }
  return linked;
}

// --------------------------------------------------------------------- git
/** Tag name -> commit, from `git show-ref --tags -d` or `git ls-remote`. */
function parseTags(output) {
  const tags = new Map();
  for (const line of output.split("\n")) {
    const [, sha, name, peeled] =
      line.match(/^(\w+)\s+refs\/tags\/(.+?)(\^\{\})?$/) ?? [];
    // An annotated tag has a second line, `^{}`, with the commit it is on.
    if (name && (peeled || !tags.has(name))) tags.set(name, sha);
  }
  return tags;
}

const remoteTags = (run, remote) =>
  parseTags(run("git", ["ls-remote", "--tags", remote]));

function localTags(run) {
  try {
    return parseTags(run("git", ["show-ref", "--tags", "-d"]));
  } catch {
    return new Map(); // git exits 1 when there is no tag at all
  }
}

/** The tags of a release in this repository: vX.Y.Z and one per package. */
export const releaseTags = (version, lockedNames) => [
  `v${version}`,
  ...lockedNames.map((name) => `${name}@${version}`),
];

/** For each tag: the commits it is on, here and on origin. */
function readTags({ names, run }) {
  const local = localTags(run);
  const remote = remoteTags(run, "origin");
  return names.map((name) => ({
    name,
    local: local.get(name),
    remote: remote.get(name),
  }));
}

function assertTagsAt(tags, head) {
  for (const { name, local, remote } of tags) {
    const other = [remote, local].find((commit) => commit && commit !== head);
    if (!other) continue;
    const remove = [
      local && local !== head && `git tag -d ${name}`,
      remote && remote !== head && `git push origin :refs/tags/${name}`,
    ].filter(Boolean);
    throw new ReleaseError(
      `Tag ${name} is on ${short(other)}, but this tree is ${short(head)}. The release does not move a tag.`,
      `If ${short(other)} is the release commit: git switch --detach ${other} && ${RESUME}\n` +
        `If the tag is wrong, delete it: ${remove.join(" && ")}`,
    );
  }
}

/** Create and push the tags that are missing. Returns the ones it pushed. */
export function pushTags({ version, lockedNames, run }) {
  const names = releaseTags(version, lockedNames);
  const head = run("git", ["rev-parse", "HEAD"]);
  const tags = readTags({ names, run });
  assertTagsAt(tags, head);

  const branch = run("git", ["branch", "--show-current"]);
  if (!branch && !run("git", ["branch", "-r", "--contains", "HEAD"])) {
    throw new ReleaseError(
      `The release commit ${short(head)} is on no branch of origin.`,
      `git push origin HEAD:main && ${RESUME}`,
    );
  }

  // Annotated: `git push --follow-tags` leaves lightweight tags behind.
  for (const { name, local, remote } of tags) {
    if (local || remote) continue;
    const message = name === `v${version}` ? `ExpressoTS ${version}` : name;
    run("git", ["tag", "-a", name, "-m", message]);
  }
  if (branch) run("git", ["push", "--follow-tags"]);

  // By name: also a lightweight tag, or one on a commit that was pushed from
  // elsewhere, has to arrive.
  const after = remoteTags(run, "origin");
  const left = names.filter((name) => !after.has(name));
  if (left.length)
    run("git", ["push", "origin", ...left.map((name) => `refs/tags/${name}`)]);
  return tags.filter(({ remote }) => !remote).map(({ name }) => name);
}

// -------------------------------------------------------- expressots/templates
/**
 * Is vX.Y.Z in the templates repository? Its commits are its own, so what is
 * compared is the content: the tag's tree against templates/ here.
 */
function templatesTagged({ version, templatesRepo, run }) {
  const tag = `v${version}`;
  if (!remoteTags(run, templatesRepo).has(tag)) return false;

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-tag-"));
  let tagged;
  try {
    run("git", ["init", "-q"], { cwd: tmp });
    run(
      "git",
      ["fetch", "-q", "--depth", "1", templatesRepo, `refs/tags/${tag}`],
      { cwd: tmp },
    );
    tagged = run("git", ["rev-parse", "FETCH_HEAD^{tree}"], { cwd: tmp });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  if (tagged !== run("git", ["rev-parse", "HEAD:templates"])) {
    throw new ReleaseError(
      `Tag ${tag} in expressots/templates has other content than templates/ here. The release does not move a tag.`,
      `If the tag is right: ${RESUME} --skip-templates\n` +
        `If it is wrong, delete it and resume: git push ${templatesRepo} :refs/tags/${tag} && ${RESUME}`,
    );
  }
  return true;
}

/**
 * Replace the content of expressots/templates with templates/ and tag it.
 * Returns what it did.
 */
export function syncTemplates({ version, templatesRepo, templatesDir, run }) {
  if (templatesTagged({ version, templatesRepo, run }))
    return "the tag exists already";

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-templates-"));
  try {
    const cwd = path.join(tmp, "templates");
    run("git", ["clone", "--depth", "1", templatesRepo, cwd]);
    for (const entry of fs.readdirSync(cwd)) {
      if (entry !== ".git")
        fs.rmSync(path.join(cwd, entry), { recursive: true, force: true });
    }
    fs.cpSync(templatesDir, cwd, {
      recursive: true,
      filter: (src) => !src.includes("node_modules"),
    });

    const dirty = run("git", ["status", "--porcelain"], { cwd });
    if (dirty) {
      run("git", ["add", "-A"], { cwd });
      const message = `chore(release): sync from expressots/expressots v${version}`;
      run("git", ["commit", "-m", message], { cwd });
    }
    // Annotated: --follow-tags leaves a lightweight tag behind, and without
    // the tag `ex new` fails for the published CLI (degit MISSING_REF).
    const message = `ExpressoTS templates ${version}`;
    run("git", ["tag", "-a", `v${version}`, "-m", message], { cwd });
    run("git", ["push", "origin", "HEAD", "--follow-tags"], { cwd });
    return dirty ? "content updated" : "no content changes, tag only";
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// ----------------------------------------------------------------- GitHub
/** Does the GitHub release exist? `repo` is for another repository. */
export function hasRelease({ version, run, repo }) {
  try {
    const where = repo ? ["--repo", repo] : [];
    run("gh", ["release", "view", `v${version}`, ...where]);
    return true;
  } catch (err) {
    const output = `${err.stderr ?? ""}${err.message}`;
    if (/release not found/i.test(output)) return false;
    throw new ReleaseError(
      `Cannot ask GitHub for the release v${version}: ${output.trim().split("\n")[0]}`,
      `gh auth login && ${RESUME}`,
    );
  }
}

// -------------------------------------------------------------------- npm
/** The registry's own address of a tarball; undefined when not published. */
async function tarballAddress({ name, version, registry, fetch }) {
  const url = `${registry.replace(/\/$/, "")}/${encodeURIComponent(name)}`;
  const res = await fetch(url, {
    // What a package manager asks for when it installs.
    headers: { accept: "application/vnd.npm.install-v1+json" },
    signal: AbortSignal.timeout(30_000),
  });
  if (res.status === 404) return undefined;
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return (await res.json()).versions?.[version]?.dist?.tarball;
}

/** Why a package cannot be installed yet; undefined when it can. */
async function notServed(pkg, { registry, fetch }) {
  try {
    const tarball = await tarballAddress({ ...pkg, registry, fetch });
    if (!tarball) return "not in the registry's metadata";
    const res = await fetch(tarball, { signal: AbortSignal.timeout(30_000) });
    await res.body?.cancel();
    return res.status === 200 ? undefined : `the file answers ${res.status}`;
  } catch (err) {
    return err.message;
  }
}

/**
 * Wait until npm serves the file of every package. npm accepts a version
 * minutes before it serves it (nine for 4.6.0), and until then
 * `expressots new` fails.
 */
export async function waitForTarballs({
  packages,
  registry,
  fetch,
  log,
  limitMs = 30 * 60_000,
  intervalMs = 15_000,
  now = Date.now,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}) {
  const start = now();
  let waiting = packages;
  let logged = { text: "", at: 0 };
  for (;;) {
    const answers = await Promise.all(
      waiting.map(async (pkg) => ({
        pkg,
        reason: await notServed(pkg, { registry, fetch }),
      })),
    );
    const left = answers.filter(({ reason }) => reason);
    if (!left.length) return;

    waiting = left.map(({ pkg }) => pkg);
    const text = left
      .map(({ pkg, reason }) => `${pkg.name}@${pkg.version} (${reason})`)
      .join(", ");
    const elapsed = now() - start;
    if (elapsed + intervalMs > limitMs) {
      throw new ReleaseError(
        `After ${Math.round(elapsed / 60_000)} minutes npm does not serve: ${text}`,
        `Nothing is tagged yet. When npm serves them: ${RESUME}`,
      );
    }
    if (text !== logged.text || now() - logged.at >= 60_000) {
      log(`waiting for npm, ${Math.round(elapsed / 1000)}s: ${text}`);
      logged = { text, at: now() };
    }
    await sleep(intervalMs);
  }
}

// ----------------------------------------------------------------- resume
/**
 * What of this release is done and what is missing, without changing
 * anything. Throws a ReleaseError when there is nothing to resume.
 *
 * `packages` are all public packages; `lockedNames` are the ones that carry
 * the release version. boost-ts has its own version and no tag, so for it
 * only npm is asked.
 *
 * @returns {Promise<{ steps: { name: string, done: boolean }[], unpublished: string[] }>}
 */
export async function planResume({
  version,
  packages,
  lockedNames,
  pendingChangesets,
  registry,
  templatesRepo, // undefined: --skip-templates
  run,
  fetch,
}) {
  if (pendingChangesets.length) {
    throw new ReleaseError(
      `${pendingChangesets.length} changeset(s) are pending (${pendingChangesets.join(", ")}): the version bump is still owed.`,
      "pnpm release",
    );
  }

  const bump = run("git", [
    "log",
    "-1",
    "--format=%H",
    "-G",
    '^ *"version":',
    "--",
    "packages/core/package.json",
  ]);
  const changed = run("git", [
    "diff",
    "--name-only",
    bump,
    "HEAD",
    "--",
    ...RELEASED_FOLDERS,
  ]);
  if (changed) {
    const files = changed.split("\n");
    throw new ReleaseError(
      `This tree was not bumped: ${files.length} file(s) changed after ${short(bump)} set v${version} (${files[0]}${files.length > 1 ? ", …" : ""}).`,
      `To release the changes: pnpm release\n` +
        `To finish v${version}: git switch --detach ${bump} && ${RESUME}`,
    );
  }

  const steps = [];
  const unpublished = [];
  for (const pkg of packages) {
    let address;
    try {
      address = await tarballAddress({ ...pkg, registry, fetch });
    } catch (err) {
      // Not an answer. "Missing" would be a guess.
      throw new ReleaseError(
        `Cannot ask npm for ${pkg.name}: ${err.message}`,
        `Try again when the registry answers: ${RESUME}`,
      );
    }
    if (!address) unpublished.push(pkg.name);
    steps.push({ name: `npm ${pkg.name}@${pkg.version}`, done: !!address });
  }

  if (templatesRepo) {
    steps.push(
      {
        name: `tag v${version} in expressots/templates`,
        done: templatesTagged({ version, templatesRepo, run }),
      },
      {
        name: `GitHub release v${version} in expressots/templates`,
        done: hasRelease({ version, run, repo: "expressots/templates" }),
      },
    );
  }

  const tags = readTags({ names: releaseTags(version, lockedNames), run });
  for (const { name, remote } of tags)
    steps.push({ name: `tag ${name}`, done: !!remote });
  steps.push({
    name: `GitHub release v${version}`,
    done: hasRelease({ version, run }),
  });

  // A finished release stays finished when later commits touch other folders,
  // so this comes before the check that the tags are on this commit.
  const commits = new Set(
    tags.flatMap(({ local, remote }) => [remote, local ?? remote]),
  );
  if (steps.every(({ done }) => done) && commits.size === 1) {
    throw new ReleaseError(
      `v${version} is complete: there is nothing to resume.`,
      "To release what came after it: pnpm release",
    );
  }
  assertTagsAt(tags, run("git", ["rev-parse", "HEAD"]));
  return { steps, unpublished };
}

/** The version before this one, for the release notes; undefined if none. */
export function previousVersion({ version, run }) {
  try {
    return run("git", [
      "describe",
      "--tags",
      "--abbrev=0",
      "--match=v*",
      `--exclude=v${version}`,
    ]).replace(/^v/, "");
  } catch {
    return undefined;
  }
}

/** For `gh`: create the release of vX.Y.Z with generated notes. */
export const releaseArgs = (version, previous) => [
  "release",
  "create",
  `v${version}`,
  "--title",
  `ExpressoTS ${version}`,
  "--generate-notes",
  ...(previous ? ["--notes-start-tag", `v${previous}`] : []),
];

/** The same for expressots/templates. */
export const templatesReleaseArgs = (version) => [
  "release",
  "create",
  `v${version}`,
  "--repo",
  "expressots/templates",
  "--title",
  `ExpressoTS Templates ${version}`,
  "--generate-notes",
];

// ----------------------------------------------- commands to run by hand
// Text for a person to copy into a shell. The release runs none of it.
const printed = (program, args) =>
  [program, ...args.map((a) => (a.includes(" ") ? `"${a}"` : a))].join(" ");

const tagCommand = (name, message) => `git tag -a "${name}" -m "${message}"`;

export const releaseCommand = (version, previous) =>
  printed("gh", releaseArgs(version, previous));

export const templatesReleaseCommand = (version) =>
  printed("gh", templatesReleaseArgs(version));

/** In a clone of expressots/templates that has the new content. */
export const templatesByHand = (version) =>
  // --allow-empty: the content can be there already, with only the tag missing.
  `git add -A && git commit --allow-empty -m "chore(release): sync v${version}" && ` +
  `${tagCommand(`v${version}`, `ExpressoTS templates ${version}`)} && git push origin HEAD --follow-tags`;

export const tagByHand = (version) =>
  `${tagCommand(`v${version}`, `ExpressoTS ${version}`)} && git push --follow-tags`;
