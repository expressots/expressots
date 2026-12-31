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
/** A v4 project has v4's core, @expressots/compat, under core's name. */
const ALIAS = "npm:@expressots/compat@";
const SECTIONS = ["dependencies", "devDependencies", "peerDependencies"];

/** The same dependency at another version: an alias stays an alias. */
export const pinned = (spec, version) =>
  spec.startsWith(ALIAS) ? `${ALIAS}${version}` : version;

/** What core's name stands for in a project of 4.x: `4.6.5`, `^4.0.0`, `4.x`. */
const V4_VERSION =
  /^(npm:@expressots\/core@)?(latest-4$|[\^~=v ]*4(\.|$)|>=? *4\b.*< *5\b)/;
/** And in a v4 project that is linked to the tarballs already. */
const V4_TARBALL = /^file:.*expressots-compat-[^/\\]*\.tgz$/;

/** Does core's name stand for v4 in this project: 4.x, or compat? */
export const hasV4Core = (pkg) =>
  SECTIONS.some((section) => {
    const spec = pkg[section]?.["@expressots/core"] ?? "";
    return (
      spec.startsWith(ALIAS) || V4_VERSION.test(spec) || V4_TARBALL.test(spec)
    );
  });

/**
 * Where a project finds each package, from the addresses of the tarballs. In a
 * v4 project core's name is compat's, and compat has v5 as @expressots/core-v5.
 */
export function addressesFor(pkg, files) {
  const v5 = files["@expressots/core"];
  return {
    ...files,
    ...(hasV4Core(pkg) && { "@expressots/core": files["@expressots/compat"] }),
    ...(v5 && { "@expressots/core-v5": v5 }),
  };
}

/**
 * Point a project at the packed tarballs. The overrides reach the packages it
 * does not list (core depends on micro, and compat on core): right after the
 * version bump their version is on no registry. npm refuses an override that
 * differs from a direct dependency, so both get the same `file:` address.
 */
export function linkTarballs(pkg, tarballs) {
  const files = addressesFor(
    pkg,
    Object.fromEntries(
      Object.entries(tarballs).map(([name, file]) => [name, `file:${file}`]),
    ),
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

// ------------------------------------------------------------ built files
/** The files a package.json points at: `main`, `types`, `bin`, `exports`. */
function entryFiles({ main, module, types, bin, exports }) {
  const paths = (value) =>
    value && typeof value === "object"
      ? Object.values(value).flatMap(paths)
      : typeof value === "string" && !value.includes("*")
        ? [path.posix.normalize(value)]
        : [];
  return [...new Set(paths([main, module, types, bin, exports]))];
}

/**
 * Publishing builds nothing, and `pnpm publish` leaves out what is not there
 * without a word. So this comes before anything goes online: every file that a
 * package points at exists, and the copy of package.json that some builds put
 * next to them has the version of this release.
 *
 * @param packages `{ dir, pkg }`, the folder and its package.json
 */
export function assertBuilt(packages) {
  const problems = [];
  for (const { dir, pkg } of packages) {
    const files = entryFiles(pkg);
    const missing = files.find((file) => !fs.existsSync(path.join(dir, file)));
    if (missing) {
      problems.push(`${pkg.name} has no ${missing}`);
      continue;
    }
    const folders = files
      .filter((file) => file.includes("/"))
      .map((file) => file.split("/")[0]);
    for (const folder of new Set(folders)) {
      const copy = path.join(dir, folder, "package.json");
      if (!fs.existsSync(copy)) continue;
      const { version } = JSON.parse(fs.readFileSync(copy, "utf8"));
      if (version && version !== pkg.version)
        problems.push(
          `${pkg.name}/${folder} was built as v${version}, not v${pkg.version}`,
        );
    }
  }
  if (!problems.length) return;
  throw new ReleaseError(
    `Not built for this release: ${problems.join(", ")}. Nothing went online.`,
    `pnpm build --force && ${RESUME}`,
  );
}

// --------------------------------------------------------------- versions
/** 5.0.0-rc.1 -> { base: [5, 0, 0], pre: ["rc", "1"] } */
function parseVersion(version) {
  const [base, ...pre] = version.split("-");
  return {
    base: base.split(".").map(Number),
    pre: pre.length ? pre.join("-").split(".") : [],
  };
}

export const isCandidate = (version) => parseVersion(version).pre.length > 0;

/** For `sort`: semver's order, where 5.0.0-rc.10 comes before 5.0.0. */
export function compareVersions(a, b) {
  const [x, y] = [parseVersion(a), parseVersion(b)];
  const at = x.base.findIndex((n, i) => n !== y.base[i]);
  if (at >= 0) return x.base[at] - y.base[at];
  if (!x.pre.length || !y.pre.length) return y.pre.length - x.pre.length;
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const [m, n] = [x.pre[i], y.pre[i]];
    if (m === n) continue;
    if (m === undefined) return -1;
    if (n === undefined) return 1;
    const [numM, numN] = [m, n].map((id) => /^\d+$/.test(id));
    if (numM && numN) return m - n;
    if (numM !== numN) return numM ? -1 : 1;
    return m < n ? -1 : 1;
  }
  return 0;
}

const newest = (versions) => versions.toSorted(compareVersions).at(-1);

/**
 * The version changesets makes of `current`. A step from a candidate that it
 * covers already ends at the candidate's own version: 5.0.0-rc.2 -> 5.0.0.
 */
export function nextVersion(current, step, candidate = false) {
  const { base, pre } = parseVersion(current);
  const [major, minor, patch] = base;
  const next = {
    major: !pre.length || minor || patch ? [major + 1, 0, 0] : base,
    minor: !pre.length || patch ? [major, minor + 1, 0] : base,
    patch: pre.length ? base : [major, minor, patch + 1],
  }[step].join(".");
  return candidate ? `${next}-rc.${Number(pre[1] ?? 0) + 1}` : next;
}

// ------------------------------------------------------------- changesets
/**
 * What `changeset pre` remembers between candidates; undefined without one.
 * A candidate keeps its changesets in `.changeset/pre/`, so that the final
 * version's changelog has them all. changesets 2 left them where they were and
 * listed them here, in `changesets`; 3 moves those with the next version.
 */
function preState(root) {
  const file = path.join(root, ".changeset/pre.json");
  if (!fs.existsSync(file)) return undefined;
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

/** The changesets that no version has yet, not even a candidate. */
export function pendingChangesets(root) {
  const used = new Set(preState(root)?.changesets);
  return fs
    .readdirSync(path.join(root, ".changeset"))
    .filter((file) => file.endsWith(".md") && file !== "README.md")
    .filter((file) => !used.has(file.slice(0, -".md".length)));
}

/**
 * `changeset version`, for a candidate or not.
 *
 * A candidate is versioned in changesets' pre mode and left out of it again:
 * in pre mode `changeset publish` takes the word in the version (`rc`) as
 * dist-tag, and `latest` for a package that only ever had candidates. Out of
 * it, it takes --tag for every package. pre.json stays until the final
 * version, which removes it together with the changesets.
 *
 * @param manifest package.json of one package that carries the release version
 * @param changeset runs `changeset` with these arguments
 */
export function applyChangesets({ root, candidate, manifest, changeset }) {
  const before = preState(root);
  if (before?.mode === "pre") changeset("pre", "exit");

  if (!candidate) {
    // The release's own say only "Release v5.0.0-rc.1". changesets 3 keeps
    // what candidates have used in pre/, 2 left it where it was.
    for (const dir of [".changeset", ".changeset/pre"]) {
      if (!before || !fs.existsSync(path.join(root, dir))) continue;
      for (const file of fs.readdirSync(path.join(root, dir)))
        if (/^release-.*-rc\.\d+\.md$/.test(file))
          fs.rmSync(path.join(root, dir, file));
    }
    changeset("version");
    return;
  }

  changeset("pre", "enter", "rc");
  const text = fs.readFileSync(manifest, "utf8");
  const { version } = JSON.parse(text);
  if (!isCandidate(version)) {
    // changesets counts on from the highest candidate in the `fixed` group,
    // and would start at rc.0. It writes the real version over this one.
    fs.writeFileSync(
      manifest,
      text.replace(`"version": "${version}"`, '"version": "0.0.0-rc.0"'),
    );
  }
  changeset("version");
  changeset("pre", "exit");
}

const STEPS = ["patch", "minor", "major"];

/** The biggest step the changesets ask of the packages in `names`. */
export function pendingStep(changesets, names) {
  let biggest;
  for (const { file, text } of changesets) {
    const [, head = ""] = text.match(/^---\r?\n([^]*?)\r?\n---/) ?? [];
    for (const [, name, step] of head.matchAll(
      /^\s*["']?([^"'\s:]+)["']?\s*:\s*(\w+)\s*$/gm,
    )) {
      if (
        names.includes(name) &&
        STEPS.indexOf(step) > STEPS.indexOf(biggest?.step)
      )
        biggest = { step, file };
    }
  }
  return biggest;
}

/**
 * The step to release with. `typed` is the person's answer, `scanned` what the
 * commits ask for, `pending` what a changeset asks for: changesets takes the
 * biggest, whatever was typed. On a maintenance line the commits are no
 * reason, and a changeset that asks for more than was typed is an error.
 */
export function chooseStep({
  current,
  candidate,
  maintenance,
  scanned,
  pending,
  typed,
}) {
  const step = typed ?? (maintenance ? "patch" : scanned);
  if (!pending) return step;
  const version = nextVersion(current, step, candidate);
  const forced = nextVersion(current, pending.step, candidate);
  if (compareVersions(forced, version) <= 0) return step;
  if (!maintenance) return pending.step;
  throw new ReleaseError(
    `.changeset/${pending.file} asks for a ${pending.step} version: this would be v${forced}, not v${version}.`,
    `For v${version}: write "patch" in that changeset and commit it\n` +
      `For v${forced}: run without --yes and type ${pending.step}`,
  );
}

// ----------------------------------------------------------- release line
/**
 * Where a version goes. Only its number and what npm has decide that, so a
 * branch cannot be mistaken for another one.
 *
 *   newest       latest    templates: main and tag   GitHub: latest
 *   older        latest-4  templates: 4.x and tag    GitHub: not latest
 *   candidate    next      templates: only the tag   GitHub: pre-release
 *
 * The tag is not `v4`: npm refuses a dist-tag that is a version range.
 * `behind` is the newer version that the dist-tag is on already.
 *
 * @param tags from distTags()
 */
export function releaseLine({ version, tags }) {
  const [major] = parseVersion(version).base;
  const candidate = isCandidate(version);
  const older = tags.latest && compareVersions(version, tags.latest) < 0;
  const distTag = candidate ? "next" : older ? `latest-${major}` : "latest";
  const has = tags[distTag];
  const behind = has && compareVersions(version, has) < 0 ? has : undefined;
  const branch = older ? `${major}.x` : "main";
  return {
    version,
    distTag,
    behind,
    templatesBranch: candidate || behind ? undefined : branch,
    github: candidate ? "pre-release" : older ? "not latest" : "latest",
  };
}

/** One line for a person: everything releaseLine() decided. */
export const describeLine = (line, { skipTemplates = false } = {}) =>
  [
    `v${line.version}`,
    `npm dist-tag ${line.distTag}`,
    skipTemplates
      ? "templates skipped"
      : `templates to ${line.templatesBranch ? `branch ${line.templatesBranch} and ` : "no branch, only "}tag v${line.version}`,
    `GitHub release: ${line.github}`,
  ].join(" | ");

/** Publishing may not move a dist-tag back to an older version. */
export function assertNotBehind({ version, distTag, behind }) {
  if (!behind) return;
  throw new ReleaseError(
    `npm's ${distTag} is v${behind}. Publishing v${version} would move it back.`,
    `Release a version above v${behind}`,
  );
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

/**
 * The branch of origin that the release commit belongs on; undefined when that
 * is not certain. The version does not say it: while 4.x is npm's `latest`,
 * the templates of a 4.6 go to `main`, but its commit belongs on `4.x`. A
 * local branch that has the commit knows where it is pushed to.
 */
function branchOfCommit(run) {
  const upstreams = run("git", [
    "for-each-ref",
    "--contains=HEAD",
    "--format=%(upstream)",
    "refs/heads",
  ]);
  const prefix = "refs/remotes/origin/";
  const names = upstreams.split("\n").filter((ref) => ref.startsWith(prefix));
  const [name, ...others] = new Set(names);
  return others.length ? undefined : name?.slice(prefix.length);
}

/** Create and push the tags that are missing. Returns the ones it pushed. */
export function pushTags({ line, lockedNames, run }) {
  const { version } = line;
  const names = releaseTags(version, lockedNames);
  const head = run("git", ["rev-parse", "HEAD"]);
  const tags = readTags({ names, run });
  assertTagsAt(tags, head);

  const branch = run("git", ["branch", "--show-current"]);
  if (!branch && !run("git", ["branch", "-r", "--contains", "HEAD"])) {
    const target = branchOfCommit(run);
    throw new ReleaseError(
      `The release commit ${short(head)} is on no branch of origin. Push it to the branch it was made on.`,
      target
        ? `git push origin HEAD:${target} && ${RESUME}`
        : `Find that branch, it has the commit before this one: git branch -r --contains HEAD~1\n` +
            `Push to it: git push origin HEAD:<branch> && ${RESUME}`,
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
 * Two steps, with the publish between them. The tag goes first: `new` of a
 * published CLI downloads it, and before the publish nobody asks for it. The
 * branch goes last: people see it at once, and its package.json files name
 * versions that npm has to have.
 */

/** Can this machine push there? Reading works for everybody, so that says nothing. */
export function assertTemplatesPushable({ templatesRepo, run }) {
  try {
    // The server checks the permission before it is told what to push. A
    // dry run ends there. --no-verify: this repository's hooks are not for it.
    const probe = "HEAD:refs/heads/release-preflight";
    run("git", ["push", "--dry-run", "--no-verify", templatesRepo, probe]);
  } catch (err) {
    const why = `${err.stderr || err.message}`.trim().split("\n")[0];
    throw new ReleaseError(
      `Cannot push to ${templatesRepo}: ${why}`,
      "Use an SSH key of an account that can write to expressots/templates (ssh -T git@github.com names the account)",
    );
  }
}

/** Calls `use(git)` in a temporary repository with the branches of the templates. */
function withTemplates({ templatesRepo, run }, use) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-templates-"));
  const git = (...args) => run("git", args, { cwd });
  try {
    git("init", "-q");
    const branches = "+refs/heads/*:refs/remotes/origin/*";
    git("fetch", "-q", "--no-tags", templatesRepo, branches);
    return use(git);
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
}

const fetchTemplatesTag = (git, templatesRepo, version) => {
  const ref = `refs/tags/v${version}`;
  git("fetch", "-q", "--no-tags", templatesRepo, `${ref}:${ref}`);
};

/** The commit a branch of the templates is on; undefined without that branch. */
const templatesTip = (git, branch) =>
  git(
    "for-each-ref",
    "--format=%(objectname)",
    `refs/remotes/origin/${branch}`,
  ) || undefined;

/** Is commit `a` in the history of `b`? */
const isIn = (git, a, b) => git("rev-list", "--count", a, `^${b}`) === "0";

/**
 * Is vX.Y.Z in the templates repository? Its commits are its own, so what is
 * compared is the content: the tag's tree against templates/ here.
 */
function templatesTagged({ version, templatesRepo, run }) {
  const tag = `v${version}`;
  if (!remoteTags(run, templatesRepo).has(tag)) return false;

  const tagged = withTemplates({ templatesRepo, run }, (git) => {
    fetchTemplatesTag(git, templatesRepo, version);
    return git("rev-parse", `${tag}^{tree}`);
  });
  if (tagged !== run("git", ["rev-parse", "HEAD:templates"])) {
    throw new ReleaseError(
      `Tag ${tag} in expressots/templates has other content than templates/ here. The release does not move a tag.`,
      `If the tag is right: ${RESUME} --skip-templates\n` +
        `If it is wrong and npm has no package of ${tag} yet, delete it by hand and resume: git push ${templatesRepo} :refs/tags/${tag} && ${RESUME}\n` +
        `If npm has ${tag} already, leave the tag and release the next version: pnpm release`,
    );
  }
  return true;
}

/** Has the branch of the line this version? A candidate has no branch. */
const templatesBranchDone = ({
  version,
  templatesBranch,
  templatesRepo,
  run,
}) =>
  withTemplates({ templatesRepo, run }, (git) => {
    const tip = templatesTip(git, templatesBranch);
    if (!tip) return false;
    fetchTemplatesTag(git, templatesRepo, version);
    return isIn(git, `v${version}^{commit}`, tip);
  });

/**
 * Before the publish: push the tag vX.Y.Z with the committed templates/, and
 * nothing else. Returns what it did.
 */
export function tagTemplates({ line, templatesRepo, run }) {
  const { version, templatesBranch } = line;
  if (templatesTagged({ version, templatesRepo, run }))
    return "the tag exists already";

  const root = run("git", ["rev-parse", "--show-toplevel"]);
  return withTemplates({ templatesRepo, run }, (git) => {
    // The first release of an older line starts from main.
    const base =
      (templatesBranch && templatesTip(git, templatesBranch)) ??
      git("rev-parse", "refs/remotes/origin/main");
    // The tree itself, not a copy of the files: the next run compares it, and
    // files that git ignores must not make a difference.
    git("fetch", "-q", "--no-tags", "--depth", "1", root, "HEAD");
    const tree = git("rev-parse", "FETCH_HEAD:templates");
    const changed = tree !== git("rev-parse", `${base}^{tree}`);
    const message = `chore(release): sync from expressots/expressots v${version}`;
    const commit = changed
      ? git("commit-tree", tree, "-p", base, "-m", message)
      : base;
    const title = `ExpressoTS templates ${version}`;
    git("tag", "-a", `v${version}`, "-m", title, commit);
    git("push", templatesRepo, `refs/tags/v${version}`);
    return changed ? "content updated" : "no content changes, tag only";
  });
}

/**
 * After the publish: move the branch of the line to the tag. Somebody can have
 * pushed to it since the tag was made; then it gets a merge with the content
 * of the tag, so that nothing is forced. Returns what it did.
 */
export function moveTemplatesBranch({ line, templatesRepo, run }) {
  const { version, templatesBranch } = line;
  if (!templatesBranch) return "no branch, only the tag";

  return withTemplates({ templatesRepo, run }, (git) => {
    fetchTemplatesTag(git, templatesRepo, version);
    const tagged = git("rev-parse", `v${version}^{commit}`);
    const tip = templatesTip(git, templatesBranch);
    if (tip && isIn(git, tagged, tip))
      return `${templatesBranch} has it already`;

    const forward = !tip || isIn(git, tip, tagged);
    const message = `chore(release): sync from expressots/expressots v${version}`;
    const commit = forward
      ? tagged
      : git(
          "commit-tree",
          `${tagged}^{tree}`,
          ...["-p", tip, "-p", tagged, "-m", message],
        );
    git("push", templatesRepo, `${commit}:refs/heads/${templatesBranch}`);
    return forward
      ? `${templatesBranch} is on the tag`
      : `${templatesBranch} had other commits, merged`;
  });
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
/** What the registry knows of a package; undefined when it was never there. */
async function metadata({ name, registry, fetch }) {
  const url = `${registry.replace(/\/$/, "")}/${encodeURIComponent(name)}`;
  const res = await fetch(url, {
    headers: {
      // What a package manager asks for when it installs.
      accept: "application/vnd.npm.install-v1+json",
      // The script blocks while the tests run. The registry closes a kept
      // connection meanwhile, and the next question would fail on it.
      connection: "close",
    },
    signal: AbortSignal.timeout(30_000),
  });
  if (res.status === 404) return undefined;
  if (!res.ok) throw new Error(`${url} answered ${res.status}`);
  return res.json();
}

/** The registry's own address of a tarball; undefined when not published. */
const tarballAddress = async ({ version, ...where }) =>
  (await metadata(where))?.versions?.[version]?.dist?.tarball;

/**
 * Dist-tag -> the newest version it is on, over the packages that carry the
 * release version: a release that stopped half way moved it for some only.
 *
 * npm puts `latest` on the first version of a new package, also when that is a
 * candidate. Such a `latest` says nothing about the line, so it is left out.
 *
 * Throws when npm does not answer. `again` is the command to repeat.
 */
export async function distTags({ names, registry, fetch, again }) {
  const cannot = (why) =>
    new ReleaseError(
      `Cannot ask npm which version is latest: ${why}. Without that the release could go to the wrong dist-tag.`,
      `Check the network and \`npm config get registry\` (now ${registry}), then: ${again}`,
    );
  const found = {};
  for (const name of names) {
    let known;
    try {
      known = await metadata({ name, registry, fetch });
    } catch (err) {
      throw cannot(`${name}: ${err.message}`);
    }
    if (!known) continue; // a new package
    if (!known["dist-tags"]?.latest) throw cannot(`${name} has no latest`);
    for (const [tag, version] of Object.entries(known["dist-tags"])) {
      if (tag !== "latest" || !isCandidate(version))
        (found[tag] ??= []).push(version);
    }
  }
  if (!found.latest) throw cannot("it has no release of any package");
  return Object.fromEntries(
    Object.entries(found).map(([tag, versions]) => [tag, newest(versions)]),
  );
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
        `Nothing is tagged in this repository yet. When npm serves them: ${RESUME}`,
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
  templatesBranch, // undefined: only the tag, see releaseLine()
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
    const where = { version, templatesBranch, templatesRepo, run };
    const done = templatesTagged(where);
    steps.push({ name: `tag v${version} in expressots/templates`, done });
    if (templatesBranch)
      steps.push({
        name: `branch ${templatesBranch} in expressots/templates`,
        done: done && templatesBranchDone(where),
      });
    steps.push({
      name: `GitHub release v${version} in expressots/templates`,
      done: hasRelease({ version, run, repo: "expressots/templates" }),
    });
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

/**
 * The version before this one, for the release notes; undefined if none. The
 * notes of 5.0.0 start at the version before its candidates.
 */
export function previousVersion({ version, run }) {
  try {
    return run("git", [
      "describe",
      "--tags",
      "--abbrev=0",
      "--match=v*",
      `--exclude=v${version}`,
      ...(isCandidate(version) ? [] : ["--exclude=v*-*"]),
    ]).replace(/^v/, "");
  } catch {
    return undefined;
  }
}

/** Without a flag GitHub marks the newest version as latest. */
const GITHUB_FLAGS = {
  latest: [],
  "not latest": ["--latest=false"],
  "pre-release": ["--prerelease"],
};

/** For `gh`: create the release of vX.Y.Z with generated notes. */
export const releaseArgs = ({ version, github }, previous) => [
  "release",
  "create",
  `v${version}`,
  "--title",
  `ExpressoTS ${version}`,
  "--generate-notes",
  ...(previous ? ["--notes-start-tag", `v${previous}`] : []),
  ...GITHUB_FLAGS[github],
];

/** The same for expressots/templates. */
export const templatesReleaseArgs = ({ version, github }) => [
  "release",
  "create",
  `v${version}`,
  "--repo",
  "expressots/templates",
  "--title",
  `ExpressoTS Templates ${version}`,
  "--generate-notes",
  ...GITHUB_FLAGS[github],
];

// ----------------------------------------------- commands to run by hand
// Text for a person to copy into a shell. The release runs none of it.
const printed = (program, args) =>
  [program, ...args.map((a) => (a.includes(" ") ? `"${a}"` : a))].join(" ");

const tagCommand = (name, message) => `git tag -a "${name}" -m "${message}"`;

export const releaseCommand = (line, previous) =>
  printed("gh", releaseArgs(line, previous));

export const templatesReleaseCommand = (line) =>
  printed("gh", templatesReleaseArgs(line));

/** In a clone of expressots/templates that has the new content. */
export const templatesTagByHand = ({ version }) =>
  // --allow-empty: the content can be there already, with only the tag missing.
  `git add -A && git commit --allow-empty -m "chore(release): sync v${version}" && ` +
  `${tagCommand(`v${version}`, `ExpressoTS templates ${version}`)} && git push origin refs/tags/v${version}`;

/** In a new clone of expressots/templates, which has the tag. */
export const templatesBranchByHand = ({ version, templatesBranch }) =>
  `git push origin "v${version}^{commit}:refs/heads/${templatesBranch}"`;

export const tagByHand = (version) =>
  `${tagCommand(`v${version}`, `ExpressoTS ${version}`)} && git push --follow-tags`;
