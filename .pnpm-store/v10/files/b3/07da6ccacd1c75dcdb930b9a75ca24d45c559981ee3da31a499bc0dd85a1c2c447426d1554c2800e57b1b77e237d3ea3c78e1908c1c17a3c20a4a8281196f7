"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.GlobWalker = void 0;
const minimatch_1 = require("minimatch");
const path_scurry_1 = require("path-scurry");
const ignore_js_1 = require("./ignore.js");
const processor_js_1 = require("./processor.js");
const { ABSOLUTE, IF_DIR } = processor_js_1.MatchRecord;
const makeIgnore = (ignore, opts, cwd) => typeof ignore === 'string'
    ? new ignore_js_1.Ignore([ignore], opts, cwd)
    : Array.isArray(ignore)
        ? new ignore_js_1.Ignore(ignore, opts, cwd)
        : ignore;
// True if a walk of the patterns does not have to keep the paths that
// it has seen, because it adds each Path no more than one time.
//
// In such a walk, each step only reads the directory that it starts
// at, so each directory is read one time. That is true when each
// portion is `**` or has magic. A string portion can start a step at a
// directory that another step also reads. But the patterns can all
// start with the same string portions, because then the first step
// takes all of them to the same directory.
//
// All matches are then entries of a directory that was read, except
// that a pattern that ends in `**` also matches the directory that a
// step starts at. The walk does not add that match if the directory
// was a match when its parent was read.
const matchEachPathOnce = (patterns) => {
    let prefix;
    for (const pattern of patterns) {
        let p = pattern;
        let pre = '';
        for (; p?.isString(); p = p.rest())
            pre += `${p.globString()}\n`;
        if (!p || (prefix !== undefined && pre !== prefix))
            return false;
        prefix = pre;
        for (; p; p = p.rest()) {
            if (p.isString())
                return false;
        }
    }
    return true;
};
const DONE = {
    value: undefined,
    done: true,
};
/**
 * Walks the file system for the matches of a set of patterns.
 *
 * Use each object for one call to one of {@link GlobWalker.walk},
 * {@link GlobWalker.walkSync}, {@link GlobWalker.iterate}, or
 * {@link GlobWalker.iterateSync}.
 */
class GlobWalker {
    path;
    patterns;
    opts;
    /**
     * The paths that are in the results, if the patterns can match the
     * same path more than one time. It stays empty if they can not.
     */
    seen = new Set();
    // each Path is only added once, so the results do not need to be
    // deduped
    matches = [];
    // false if the patterns can not match the same path two times
    #dedupe;
    // true if the walk can make the result for a directory entry from
    // its name and type, with no Path object
    #strings;
    #ignore;
    // The ignore object, if the walk can test a directory entry with
    // Ignore#ignoredPath(), with no Path object.
    #ignoreStrings;
    #sep;
    signal;
    maxDepth;
    includeChildMatches;
    // the directory of the last relative match, and the string to put
    // before the name of an entry in it, if that gives its relative path
    #relParent;
    #relPrefix;
    // the directory of the last absolute match of a directory entry, and
    // the string to put before the name of an entry in it
    #absParent;
    #absPrefix = '';
    // an iterator gives matches[#taken] next
    #taken = 0;
    // The walk steps that have not started. Step i is #targets[i],
    // #patterns[i], and #processors[i]. #matched[i] is true if the walk
    // does not dedupe, and the target was a match when its parent was
    // read.
    #targets = [];
    #patterns = [];
    #processors = [];
    #matched = [];
    // #reads[i] is true if step i only reads its target, see
    // #onlyReads(). Then #processors[i] is the Processor of the step
    // that found the target.
    #reads = [];
    // the async walk does not start a step while it holds this many
    // matches that the iterator has not given yet
    #limit = Infinity;
    // count of async readdir and match calls in flight
    #pending = 0;
    #pumping = false;
    #ended = false;
    #failure;
    #onEnd;
    // next() calls that wait for a match
    #waiting = [];
    constructor(patterns, path, opts) {
        this.patterns = patterns;
        this.path = path;
        this.opts = opts;
        this.#sep = !opts.posix && opts.platform === 'win32' ? '\\' : '/';
        this.includeChildMatches = opts.includeChildMatches !== false;
        if (opts.ignore || !this.includeChildMatches) {
            this.#ignore = makeIgnore(opts.ignore ?? [], opts, path);
            if (!this.includeChildMatches &&
                typeof this.#ignore.add !== 'function') {
                const m = 'cannot ignore child matches, ignore lacks add() method.';
                throw new Error(m);
            }
        }
        // ignore, always set with maxDepth, but it's optional on the
        // GlobOptions type
        this.maxDepth = opts.maxDepth ?? Infinity;
        this.signal = opts.signal;
        this.#dedupe = !!opts.realpath || !matchEachPathOnce(patterns);
        // The walk makes the strings for ignoredPath() in the same way as
        // the results. With the posix option, those are only the same as
        // Path#relative() and Path#fullpath() if the separator is `/`.
        // A walk that does not include child matches adds ignore patterns
        // from Path objects.
        if (this.includeChildMatches &&
            this.#ignore instanceof ignore_js_1.Ignore &&
            this.#ignore !== opts.ignore &&
            (!opts.posix || path.sep === '/')) {
            this.#ignoreStrings = this.#ignore;
        }
        this.#strings = !(this.#dedupe ||
            (this.#ignore && !this.#ignoreStrings) ||
            opts.withFileTypes ||
            opts.stat);
    }
    #ignored(path) {
        return this.seen.has(path) || this.#isIgnored(path);
    }
    // Ignore#ignoredPath() gets the relative path that the walk makes
    // from the directory prefix, which is faster than Path#relative().
    #isIgnored(path) {
        const ignore = this.#ignoreStrings;
        return ignore
            ? ignore.ignoredPath(ignore.relative.length ? this.#relative(path) : '', ignore.absolute.length ? path.fullpath() : '')
            : !!this.#ignore?.ignored?.(path);
    }
    #childrenIgnored(path) {
        return !!this.#ignore?.childrenIgnored?.(path);
    }
    // do the requisite realpath/stat checking, and return the path
    // to add or undefined to filter it out.
    async matchCheck(inPath, ifDir) {
        if (ifDir && this.opts.nodir)
            return undefined;
        let rpc;
        let e;
        if (this.opts.realpath) {
            rpc = inPath.realpathCached() || (await inPath.realpath());
            if (!rpc)
                return undefined;
            e = rpc;
        }
        else {
            e = inPath;
        }
        const needStat = e.isUnknown() || this.opts.stat;
        const s = needStat ? await e.lstat() : e;
        if (this.opts.follow && this.opts.nodir && s?.isSymbolicLink()) {
            const target = await s.realpath();
            // ubq: not measured: target can be known already, by walk order
            if (target && (target.isUnknown() || this.opts.stat)) {
                await target.lstat();
            }
        }
        return this.matchCheckTest(s, ifDir);
    }
    matchCheckTest(e, ifDir) {
        return e &&
            (this.maxDepth === Infinity || e.depth() <= this.maxDepth) &&
            (!ifDir || e.canReaddir()) &&
            (!this.opts.nodir || !e.isDirectory()) &&
            (!this.opts.nodir ||
                !this.opts.follow ||
                !e.isSymbolicLink() ||
                !e.realpathCached()?.isDirectory()) &&
            !this.#isIgnored(e)
            ? e
            : undefined;
    }
    matchCheckSync(inPath, ifDir) {
        if (ifDir && this.opts.nodir)
            return undefined;
        let rpc;
        let e;
        if (this.opts.realpath) {
            rpc = inPath.realpathCached() || inPath.realpathSync();
            if (!rpc)
                return undefined;
            e = rpc;
        }
        else {
            e = inPath;
        }
        const needStat = e.isUnknown() || this.opts.stat;
        const s = needStat ? e.lstatSync() : e;
        if (this.opts.follow && this.opts.nodir && s?.isSymbolicLink()) {
            const target = s.realpathSync();
            if (target && (target?.isUnknown() || this.opts.stat)) {
                target.lstatSync();
            }
        }
        return this.matchCheckTest(s, ifDir);
    }
    matchFinish(e, absolute) {
        if (this.#isIgnored(e))
            return;
        this.#matchEmit(e, absolute);
    }
    // add a match that is known to not be ignored, if it is not seen yet
    #matchEmit(e, absolute) {
        if (this.#dedupe) {
            const { seen } = this;
            const size = seen.size;
            seen.add(e);
            if (seen.size === size)
                return;
        }
        // we know we have an ignore if this is false, but TS doesn't
        if (!this.includeChildMatches && this.#ignore?.add) {
            // The path is a literal string, not a pattern.
            const { windowsPathsNoEscape, allowWindowsEscape } = this.opts;
            const ign = (0, minimatch_1.escape)(e.relativePosix(), {
                windowsPathsNoEscape: !!windowsPathsNoEscape || allowWindowsEscape === false,
                magicalBraces: true,
            });
            this.#ignore.add(`${ign}/**`);
        }
        const abs = this.opts.absolute === undefined ? absolute : this.opts.absolute;
        const mark = this.opts.mark && e.isDirectory() ? this.#sep : '';
        // ok, we have what we need!
        const matches = this.matches;
        if (this.opts.withFileTypes) {
            matches.push(e);
        }
        else if (abs) {
            const abs = this.opts.posix ? e.fullpathPosix() : e.fullpath();
            matches.push(abs + mark);
        }
        else {
            const rel = this.#relative(e);
            const pre = this.opts.dotRelative && !rel.startsWith(`..${this.#sep}`)
                ? `.${this.#sep}`
                : '';
            matches.push(!rel ? `.${mark}` : pre + rel + mark);
        }
    }
    // The same string as e.relative(), or e.relativePosix() with the
    // posix option. Matches come in groups from the same directory, so
    // this keeps the relative path of the last directory.
    #relative(e) {
        const p = e.parent;
        const pre = p && this.#relativePrefix(p);
        return pre !== undefined
            ? pre + e.name
            : this.opts.posix
                ? e.relativePosix()
                : e.relative();
    }
    // The string to put before the name of an entry of p, to make the
    // relative path of the entry. This is undefined if that does not
    // give the relative path.
    #relativePrefix(p) {
        if (p !== this.#relParent) {
            const posix = this.opts.posix;
            const pv = posix ? p.relativePosix() : p.relative();
            this.#relParent = p;
            // path-scurry sets the relative path of the cwd and of each
            // directory above it, so those are not made from their parent.
            // Their parent is a root, or has a relative path of `..` parts.
            this.#relPrefix =
                !p.parent || pv.endsWith('..')
                    ? undefined
                    : pv
                        ? pv + (posix ? '/' : p.sep)
                        : '';
        }
        return this.#relPrefix;
    }
    // Add the match of entry i, if the result is a string that the walk
    // can make with no Path object for the entry. Return false if the
    // match needs the Path object.
    #matchEntry(entries, i, absolute) {
        const { opts } = this;
        if (!this.#strings ||
            entries.cached(i) ||
            entries.isUnknown(i) ||
            (opts.follow && opts.nodir && entries.isSymbolicLink(i))) {
            return false;
        }
        const isDir = entries.isDirectory(i);
        if (isDir && opts.nodir)
            return true;
        const mark = isDir && opts.mark ? this.#sep : '';
        const { dir } = entries;
        const ignore = this.#ignoreStrings;
        const abs = opts.absolute ?? absolute;
        let full = '';
        if (abs || ignore?.absolute.length) {
            if (dir !== this.#absParent) {
                this.#absParent = dir;
                this.#absPrefix = opts.posix
                    ? dir.fullpathPosix() + (dir.parent ? '/' : '')
                    : dir.fullpath() + (dir.parent ? dir.sep : '');
            }
            full = this.#absPrefix + entries.name(i);
        }
        let rel = '';
        if (!abs || ignore?.relative.length) {
            const pre = this.#relativePrefix(dir);
            if (pre === undefined)
                return false;
            rel = pre + entries.name(i);
        }
        if (ignore?.ignoredPath(rel, full))
            return true;
        if (abs) {
            this.matches.push((full + mark));
            return true;
        }
        const dot = opts.dotRelative && !rel.startsWith(`..${this.#sep}`)
            ? `.${this.#sep}`
            : '';
        this.matches.push((dot + rel + mark));
        return true;
    }
    async match(e, absolute, ifDir) {
        const p = await this.matchCheck(e, ifDir);
        if (p)
            this.matchFinish(p, absolute);
    }
    matchSync(e, absolute, ifDir) {
        const p = this.matchCheckSync(e, ifDir);
        if (p)
            this.#matchEmit(p, absolute);
    }
    #push(target, patterns, processor, matched, reads) {
        this.#targets.push(target);
        this.#patterns.push(patterns);
        this.#processors.push(processor);
        this.#matched.push(matched);
        this.#reads.push(reads);
    }
    // add the matches that the processor found, other than `skip`
    #matchAll(processor, sync, skip) {
        const { paths, flags } = processor.matches;
        for (let i = 0; i < paths.length; i++) {
            const m = paths[i];
            if (m === skip)
                continue;
            const n = flags[i];
            this.#matchOne(m, !!(n & ABSOLUTE), !!(n & IF_DIR), sync);
        }
    }
    #matchOne(m, absolute, ifDir, sync) {
        const { realpath, stat, follow, nodir } = this.opts;
        if (sync ||
            !(realpath ||
                stat ||
                m.isUnknown() ||
                (follow && nodir && m.isSymbolicLink()))) {
            // matchSync makes no async file system call. It tests that the
            // path it adds is not ignored, which is m without realpath.
            if (realpath && this.#ignored(m))
                return;
            this.matchSync(m, absolute, ifDir);
        }
        else {
            if (this.#ignored(m))
                return;
            this.#pending++;
            this.match(m, absolute, ifDir).then(this.#onMatch, this.#fail);
        }
    }
    // filter the entries of a directory, and add the steps to walk them
    #entries(entries, patterns, processor, sync) {
        const proc = processor.filterEntries(patterns, entries);
        const { matches, absolute, matched } = proc;
        for (let k = 0; k < matches.length; k++) {
            const i = matches[k];
            const abs = absolute[k];
            if (!this.#matchEntry(entries, i, abs)) {
                this.#matchOne(entries.path(i), abs, false, sync);
            }
        }
        const { targets, patterns: subs } = proc.subwalks;
        // Without dedupe, the step for a target that is a match does not
        // add it again.
        const track = !this.#dedupe;
        for (let i = 0; i < targets.length; i++) {
            const t = targets[i];
            // a match can find out that the target is not a directory
            if (t.canReaddir()) {
                const p = subs[i];
                const m = track && matched[i];
                const reads = this.#onlyReads(t, p, m, processor);
                this.#push(t, p, reads ? processor : processor.child(), m, reads);
            }
        }
    }
    // True if the step for a target with these patterns does nothing
    // but read the target, and test its entries against the same
    // patterns. Such a step needs no Processor of its own. That is the
    // case if each pattern starts with a portion that has magic, or
    // with a `**` that adds no match at the target, and the
    // HasWalkedCache does not store it.
    #onlyReads(t, patterns, matched, processor) {
        if (t.isSymbolicLink() && !this.opts.follow)
            return false;
        const cache = processor.hasWalkedCache;
        for (const p of patterns) {
            if (cache.stores(p))
                return false;
            if (p.isMatcher())
                continue;
            if (!p.isGlobstar())
                return false;
            const rest = p.rest();
            if (!rest) {
                // the step adds the target, unless it is a match already
                if (!matched)
                    return false;
                continue;
            }
            const rp = rest.pattern();
            if (rp === '' || rp === '.' || rp === '..')
                return false;
        }
        return true;
    }
    // Run the next step, up to the point where it reads directories.
    // Return false when there are no more steps.
    #step(sync) {
        const target = this.#targets.pop();
        if (!target)
            return false;
        const patterns = this.#patterns.pop();
        const processor = this.#processors.pop();
        const matched = this.#matched.pop();
        const reads = this.#reads.pop();
        if (this.#childrenIgnored(target))
            return true;
        if (reads) {
            this.#read(target, patterns, processor, sync);
            return true;
        }
        processor.processPatterns(target, patterns);
        this.#matchAll(processor, sync, matched ? target : undefined);
        const { targets, patterns: subs } = processor.subwalks;
        for (let i = 0; i < targets.length; i++) {
            this.#read(targets[i], subs[i], processor, sync);
        }
        return true;
    }
    // read a directory, and filter its entries
    #read(t, patterns, processor, sync) {
        if (!this.#shouldRead(t))
            return;
        if (sync) {
            this.#entries(t.readdirLazySync(), patterns, processor, true);
        }
        else {
            this.#pending++;
            t.readdirLazyCB(entries => this.#onReaddir(entries, patterns, processor), true);
        }
    }
    // true if the walk must read the directory
    #shouldRead(t) {
        return (t.canReaddir() &&
            (this.maxDepth === Infinity || t.depth() < this.maxDepth));
    }
    #start() {
        this.#push(this.path, this.patterns, new processor_js_1.Processor(this.opts, new processor_js_1.HasWalkedCache(this.patterns)), false, false);
    }
    // run one step, return false when there are no more steps
    #stepSync() {
        if (this.signal?.aborted)
            throw this.signal.reason;
        return this.#step(true);
    }
    #startSync() {
        if (this.path.isUnknown()) {
            this.path.lstatSync();
        }
        this.#start();
    }
    #startAsync() {
        if (this.signal?.aborted)
            return this.#fail(this.signal.reason);
        if (this.path.isUnknown()) {
            this.#pending++;
            void this.path.lstat().then(() => {
                this.#pending--;
                this.#start();
                this.#pump();
            });
        }
        else {
            this.#start();
            this.#pump();
        }
    }
    #take() {
        const value = this.matches[this.#taken++];
        if (this.#taken === this.matches.length) {
            this.matches = [];
            this.#taken = 0;
        }
        else if (this.#taken >= path_scurry_1.ITERATE_BUFFER &&
            this.#taken * 2 >= this.matches.length) {
            this.matches = this.matches.slice(this.#taken);
            this.#taken = 0;
        }
        return { value, done: false };
    }
    #end() {
        this.#ended = true;
        this.#targets = [];
        this.#patterns = [];
        this.#processors = [];
        this.#matched = [];
        this.#reads = [];
        this.#onEnd?.();
        for (const w of this.#waiting.splice(0)) {
            if (this.#failure) {
                w.reject(this.#failure.er);
                this.#failure = undefined;
            }
            else {
                w.resolve(DONE);
            }
        }
    }
    #fail = (er) => {
        if (this.#ended)
            return;
        this.#failure = { er };
        this.matches = [];
        this.#taken = 0;
        this.#end();
    };
    #onMatch = () => {
        this.#pending--;
        this.#pump();
    };
    #onReaddir(entries, patterns, processor) {
        this.#pending--;
        if (this.#ended)
            return;
        try {
            this.#entries(entries, patterns, processor, false);
        }
        catch (er) {
            return this.#fail(er);
        }
        this.#pump();
    }
    // Give matches to the next() calls that wait for them, and run steps
    // until the buffer is full. A cached readdirCB() calls back before it
    // returns, and that call to #pump() does nothing, because this loop
    // is still in progress.
    #pump() {
        if (this.#pumping || this.#ended)
            return;
        this.#pumping = true;
        try {
            while (!this.#ended) {
                if (this.signal?.aborted) {
                    this.#fail(this.signal.reason);
                    break;
                }
                while (this.#waiting.length && this.#taken < this.matches.length) {
                    this.#waiting.shift()?.resolve(this.#take());
                }
                if (this.matches.length - this.#taken >= this.#limit)
                    break;
                if (!this.#step(false))
                    break;
            }
        }
        catch (er) {
            this.#fail(er);
        }
        this.#pumping = false;
        if (!this.#ended && this.#pending === 0 && !this.#targets.length) {
            this.#end();
        }
    }
    /**
     * Walk the patterns, and return a Promise for all of the matches.
     */
    walk() {
        return new Promise((res, rej) => {
            this.#onEnd = () => this.#failure ? rej(this.#failure.er) : res(this.matches);
            this.#startAsync();
        });
    }
    /**
     * Synchronous {@link GlobWalker.walk}
     */
    walkSync() {
        if (this.signal?.aborted)
            throw this.signal.reason;
        this.#startSync();
        while (this.#stepSync())
            ;
        return this.matches;
    }
    /**
     * Walk the patterns, and give each match when it is found.
     *
     * The walk starts on the first call to `next()`. It reads directories
     * ahead of the consumer, and waits when it holds `ITERATE_BUFFER`
     * (from path-scurry) matches that the consumer has not taken yet.
     *
     * After the signal aborts, `next()` rejects with the reason.
     */
    iterate() {
        this.#limit = path_scurry_1.ITERATE_BUFFER;
        let started = false;
        return {
            next: () => {
                if (!started) {
                    started = true;
                    this.#startAsync();
                }
                if (this.signal?.aborted) {
                    this.#fail(this.signal.reason);
                    this.matches = [];
                    this.#taken = 0;
                    this.#failure = undefined;
                    return Promise.reject(this.signal.reason);
                }
                if (this.#taken < this.matches.length) {
                    const result = this.#take();
                    this.#pump();
                    return Promise.resolve(result);
                }
                if (this.#failure) {
                    const { er } = this.#failure;
                    this.#failure = undefined;
                    return Promise.reject(er);
                }
                if (this.#ended)
                    return Promise.resolve(DONE);
                return new Promise((resolve, reject) => {
                    this.#waiting.push({ resolve, reject });
                    this.#pump();
                });
            },
            return: () => {
                this.matches = [];
                this.#taken = 0;
                this.#end();
                return Promise.resolve(DONE);
            },
            [Symbol.asyncIterator]() {
                return this;
            },
        };
    }
    /**
     * Synchronous {@link GlobWalker.iterate}
     *
     * The walk starts on the first call to `next()`, and reads the file
     * system only when it has no more matches to give.
     *
     * After the signal aborts, `next()` throws the reason.
     */
    iterateSync() {
        let started = false;
        return {
            next: () => {
                if (this.signal?.aborted)
                    throw this.signal.reason;
                if (!started) {
                    started = true;
                    this.#startSync();
                }
                while (this.#taken === this.matches.length) {
                    this.matches = [];
                    this.#taken = 0;
                    if (!this.#stepSync())
                        return DONE;
                }
                return {
                    value: this.matches[this.#taken++],
                    done: false,
                };
            },
            [Symbol.iterator]() {
                return this;
            },
        };
    }
}
exports.GlobWalker = GlobWalker;
//# sourceMappingURL=walker.js.map