"use strict";
// synchronous utility for filtering entries and calculating subwalks
var _a;
Object.defineProperty(exports, "__esModule", { value: true });
exports.EntryResults = exports.Processor = exports.SubWalks = exports.MatchRecord = exports.HasWalkedCache = void 0;
const minimatch_1 = require("minimatch");
/**
 * A cache of which patterns have been processed for a given Path, in
 * this walk step and the steps that led to it.
 *
 * A step only adds to it before it makes the caches for the next
 * steps, so a copy can look up the chain of caches before it, in
 * place of copying their entries. A pattern for a path that a cache
 * up the chain has already seen is added to that cache's set, so that
 * the other steps that share it see it too. Paths are keyed by their
 * full path, because path-scurry can make a new Path object for the
 * same path once its cache of children is full.
 *
 * A `**` that is the first portion of its pattern has the same glob
 * string as one that is not, but only the second one follows a
 * symbolic link. The cache does not store the first kind, and a lookup
 * is always for a pattern that comes after another portion.
 *
 * {@link Processor.processPatterns} only looks up a pattern that comes
 * after a string portion of one of the walk's patterns, so only those
 * patterns are stored. A walk of patterns like `**\/*.js` stores
 * nothing, and all of its steps use the same cache object.
 */
class HasWalkedCache {
    parent;
    store;
    // the glob strings of the patterns that can be looked up
    #lookups;
    /**
     * @param from All of the patterns that the walk starts with, or the
     * cache of the step that led to this one.
     */
    constructor(from) {
        if (from instanceof HasWalkedCache) {
            this.parent = from;
            this.#lookups = from.#lookups;
            return;
        }
        this.#lookups = new Set();
        for (const pattern of from) {
            let p = pattern;
            let rest;
            while (p && (rest = p.rest())) {
                if (p.isString())
                    this.#lookups.add(rest.globString());
                p = rest;
            }
        }
    }
    /**
     * True if {@link HasWalkedCache.storeWalked} stores the pattern.
     */
    stores(pattern) {
        return (this.#lookups.size !== 0 &&
            this.#lookups.has(pattern.globString()) &&
            !(pattern.isGlobstar() && !pattern.checkFollowGlobstar()));
    }
    copy() {
        return this.#lookups.size ? new HasWalkedCache(this) : this;
    }
    // the set for the path in this cache, or the closest one before it
    #find(fullpath) {
        const set = this.store?.get(fullpath);
        return set || !this.parent ? set : this.parent.#find(fullpath);
    }
    hasWalked(target, pattern) {
        return !!this.#find(target.fullpath())?.has(pattern.globString());
    }
    storeWalked(target, pattern) {
        if (!this.stores(pattern))
            return;
        const g = pattern.globString();
        const fullpath = target.fullpath();
        const cached = this.#find(fullpath);
        if (cached)
            cached.add(g);
        else
            (this.store ??= new Map()).set(fullpath, new Set([g]));
    }
}
exports.HasWalkedCache = HasWalkedCache;
/**
 * A record of which paths have been matched in a given walk step,
 * and whether they only are considered a match if they are a directory,
 * and whether their absolute or relative path should be returned.
 * `flags[i]` has the {@link MatchRecord.ABSOLUTE} and
 * {@link MatchRecord.IF_DIR} flags of `paths[i]`.
 */
class MatchRecord {
    static ABSOLUTE = 2;
    static IF_DIR = 1;
    paths = [];
    flags = [];
    // the position of each path, made when add() needs it
    #index;
    /**
     * Add a match that can be anywhere in the record already.
     */
    add(target, absolute, ifDir) {
        const { paths } = this;
        let i = paths.length - 1;
        if (i >= 0 && paths[i] !== target) {
            this.#index ??= new Map(paths.map((p, i) => [p, i]));
            i = this.#index.get(target) ?? -1;
        }
        if (i === -1)
            this.#index?.set(target, paths.length);
        this.#set(i, target, absolute, ifDir);
    }
    #set(i, target, absolute, ifDir) {
        const n = (absolute ? _a.ABSOLUTE : 0) |
            (ifDir ? _a.IF_DIR : 0);
        if (i === -1) {
            this.paths.push(target);
            this.flags.push(n);
        }
        else {
            this.flags[i] = n & this.flags[i];
        }
    }
}
exports.MatchRecord = MatchRecord;
_a = MatchRecord;
/**
 * A collection of patterns that must be processed in a subsequent step
 * for a given path. `patterns[i]` has the patterns for `targets[i]`.
 */
class SubWalks {
    targets = [];
    patterns = [];
    // the position of each target, made when add() needs it
    #index;
    /**
     * Add a pattern for a target that can be anywhere in the collection
     * already.
     */
    add(target, pattern) {
        const { targets } = this;
        let i = targets.length - 1;
        if (i >= 0 && targets[i] !== target) {
            this.#index ??= new Map(targets.map((t, i) => [t, i]));
            i = this.#index.get(target) ?? -1;
        }
        this.#set(i, target, pattern);
    }
    /**
     * Add a pattern for a target that {@link SubWalks.add} did not add,
     * and that is not in the collection unless it is the last one added
     * with this method. This is faster than {@link SubWalks.add}.
     */
    addEntry(target, pattern) {
        if (this.#index)
            return this.add(target, pattern);
        const i = this.targets.length - 1;
        this.#set(i >= 0 && this.targets[i] === target ? i : -1, target, pattern);
    }
    #set(i, target, pattern) {
        if (!target.canReaddir()) {
            return;
        }
        if (i >= 0) {
            const subs = this.patterns[i];
            const g = pattern.globString();
            // Two patterns with the same glob string do the same walk,
            // unless only one of them is a `**` that follows a symbolic link.
            const follow = pattern.checkFollowGlobstar();
            for (const p of subs) {
                if (p === pattern ||
                    (p.globString() === g && p.checkFollowGlobstar() === follow)) {
                    return;
                }
            }
            subs.push(pattern);
        }
        else {
            this.#index?.set(target, this.targets.length);
            this.targets.push(target);
            this.patterns.push([pattern]);
        }
    }
}
exports.SubWalks = SubWalks;
/**
 * The class that processes patterns for a given path.
 *
 * Handles child entry filtering, and determining whether a path's
 * directory contents must be read.
 */
class Processor {
    hasWalkedCache;
    matches = new MatchRecord();
    subwalks = new SubWalks();
    patterns;
    follow;
    dot;
    opts;
    constructor(opts, hasWalkedCache) {
        this.opts = opts;
        this.follow = !!opts.follow;
        this.dot = !!opts.dot;
        this.hasWalkedCache = hasWalkedCache;
    }
    processPatterns(target, patterns) {
        this.patterns = patterns;
        for (let pattern of patterns) {
            let t = target;
            this.hasWalkedCache.storeWalked(t, pattern);
            const root = pattern.root();
            const absolute = pattern.isAbsolute() && this.opts.absolute !== false;
            // start absolute patterns at root
            if (root) {
                t = t.resolve(root === '/' && this.opts.root !== undefined
                    ? this.opts.root
                    : root);
                const rest = pattern.rest();
                if (!rest) {
                    this.matches.add(t, true, false);
                    continue;
                }
                else {
                    pattern = rest;
                }
            }
            if (t.isENOENT())
                continue;
            let p;
            let rest;
            let changed = false;
            while (typeof (p = pattern.pattern()) === 'string' &&
                (rest = pattern.rest())) {
                const c = t.resolve(p);
                t = c;
                pattern = rest;
                changed = true;
            }
            p = pattern.pattern();
            rest = pattern.rest();
            if (changed) {
                if (this.hasWalkedCache.hasWalked(t, pattern))
                    continue;
                this.hasWalkedCache.storeWalked(t, pattern);
            }
            // now we have either a final string for a known entry,
            // more strings for an unknown entry,
            // or a pattern starting with magic, mounted on t.
            if (typeof p === 'string') {
                // must not be final entry, otherwise we would have
                // concatenated it earlier.
                const ifDir = p === '..' || p === '' || p === '.';
                this.matches.add(t.resolve(p), absolute, ifDir);
                continue;
            }
            else if (p === minimatch_1.GLOBSTAR) {
                // if no rest, match and subwalk pattern
                // if rest, process rest and subwalk pattern
                // If it's a symlink, then we didn't get here by way of a
                // globstar match, because a globstar does not walk a symlink
                // with the same pattern. So the globstar starts here, and it
                // follows this one symlink.
                if (!t.isSymbolicLink() ||
                    this.follow ||
                    pattern.checkFollowGlobstar()) {
                    this.subwalks.add(t, pattern);
                }
                const rp = rest?.pattern();
                const rrest = rest?.rest();
                if (!rest || ((rp === '' || rp === '.') && !rrest)) {
                    // only HAS to be a dir if it ends in **/ or **/.
                    // but ending in ** will match files as well.
                    this.matches.add(t, absolute, rp === '' || rp === '.');
                }
                else {
                    if (rp === '..') {
                        // this would mean you're matching **/.. at the fs root,
                        // and no thanks, I'm not gonna test that specific case.
                        // ubq: not measured: **/.. at the fs root
                        const tp = t.parent || t;
                        if (!rrest)
                            this.matches.add(tp, absolute, true);
                        else if (!this.hasWalkedCache.hasWalked(tp, rrest)) {
                            this.subwalks.add(tp, rrest);
                        }
                    }
                }
            }
            else if (typeof p === 'object') {
                this.subwalks.add(t, pattern);
            }
        }
        return this;
    }
    child() {
        return new Processor(this.opts, this.hasWalkedCache.copy());
    }
    // Test each entry of a directory against the subwalk patterns of
    // the directory. Only processPatterns() adds to the hasWalkedCache,
    // so the steps for the results get a copy of the one that this
    // Processor has.
    filterEntries(patterns, entries) {
        const results = new EntryResults(entries, this.dot, this.follow);
        const { matches, matched, subwalks } = results;
        const { targets } = subwalks;
        for (let i = 0; i < entries.length; i++) {
            const m = matches.length;
            for (const pattern of patterns) {
                const absolute = pattern.isAbsolute();
                const p = pattern.pattern();
                const rest = pattern.rest();
                if (p === minimatch_1.GLOBSTAR) {
                    results.testGlobstar(i, pattern, rest, absolute);
                }
                else if (typeof p === 'object') {
                    results.testMatcher(i, p, rest, absolute);
                }
                else {
                    results.testString(i, p, rest, absolute);
                }
            }
            while (matched.length < targets.length) {
                matched.push(matches.length > m);
            }
        }
        return results;
    }
}
exports.Processor = Processor;
/**
 * The matches and the subwalks that {@link Processor.filterEntries}
 * found in the entries of a directory.
 *
 * The test methods test entry `i`. They make the Path object of the
 * entry only if a later step must walk it.
 */
class EntryResults {
    entries;
    /**
     * The numbers of the entries that match, in ascending order.
     */
    matches = [];
    /**
     * `absolute[k]` is true if the result for `matches[k]` is an
     * absolute path.
     */
    absolute = [];
    subwalks = new SubWalks();
    /**
     * `matched[k]` is true if `subwalks.targets[k]` is an entry that is
     * also one of the matches.
     */
    matched = [];
    dot;
    follow;
    constructor(entries, dot, follow) {
        this.entries = entries;
        this.dot = dot;
        this.follow = follow;
    }
    // Add entry i, which is not in the matches unless it is the last one.
    // The result is absolute only if all of its matches are absolute.
    #match(i, absolute) {
        const k = this.matches.length - 1;
        if (k >= 0 && this.matches[k] === i) {
            if (!absolute)
                this.absolute[k] = false;
        }
        else {
            this.matches.push(i);
            this.absolute.push(absolute);
        }
    }
    testGlobstar(i, pattern, rest, absolute) {
        const e = this.entries;
        if (this.dot || !e.name(i).startsWith('.')) {
            if (!pattern.hasMore()) {
                this.#match(i, absolute);
            }
            if (e.canReaddir(i)) {
                // If we're in follow mode or it's not a symlink, just keep
                // testing the same pattern. A globstar follows at most ONE
                // symlink, so the walk of a symlink does not get the globstar.
                // If there's more after the globstar, then this symlink
                // consumes the globstar, and the walk gets the rest. If not,
                // then there is nothing to walk.
                if (this.follow || !e.isSymbolicLink(i)) {
                    this.subwalks.addEntry(e.path(i), pattern);
                }
                else if (rest && pattern.checkFollowGlobstar()) {
                    this.subwalks.addEntry(e.path(i), rest);
                }
            }
        }
        // if the NEXT thing matches this entry, then also add
        // the rest.
        if (rest) {
            const rp = rest.pattern();
            if (typeof rp === 'string' &&
                // dots and empty were handled already
                rp !== '..' &&
                rp !== '' &&
                rp !== '.') {
                this.testString(i, rp, rest.rest(), absolute);
            }
            else if (rp === '..') {
                this.subwalks.add(e.dir, rest);
            }
            else if (typeof rp === 'object') {
                this.testMatcher(i, rp, rest.rest(), absolute);
            }
        }
    }
    testMatcher(i, p, rest, absolute) {
        const e = this.entries;
        // an entry name is one path portion, with no `/`
        if (!p.testUnchecked(e.name(i)))
            return;
        if (!rest) {
            this.#match(i, absolute);
        }
        else if (e.canReaddir(i)) {
            this.subwalks.addEntry(e.path(i), rest);
        }
    }
    testString(i, p, rest, absolute) {
        const e = this.entries;
        // Most entries do not have the name. Two names that start with
        // different ASCII characters, in any case, are not the same, and
        // unicode normalization does not change that. This test is much
        // faster than isNamed().
        const a = p.charCodeAt(0);
        const b = e.name(i).charCodeAt(0);
        if (a < 128 && b < 128 && (a | 32) !== (b | 32))
            return;
        if (!e.isNamed(i, p))
            return;
        if (!rest) {
            this.#match(i, absolute);
        }
        else if (e.canReaddir(i)) {
            this.subwalks.addEntry(e.path(i), rest);
        }
    }
}
exports.EntryResults = EntryResults;
//# sourceMappingURL=processor.js.map