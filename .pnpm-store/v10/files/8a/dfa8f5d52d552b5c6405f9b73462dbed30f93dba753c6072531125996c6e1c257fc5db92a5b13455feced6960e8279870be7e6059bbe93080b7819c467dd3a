import type { DirEntries, Path } from 'path-scurry';
import type { MMMatcher, Pattern } from './pattern.js';
import type { GlobWalkerOpts } from './walker.js';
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
export declare class HasWalkedCache {
    #private;
    parent?: HasWalkedCache;
    store?: Map<string, Set<string>>;
    /**
     * @param from All of the patterns that the walk starts with, or the
     * cache of the step that led to this one.
     */
    constructor(from: Pattern[] | HasWalkedCache);
    /**
     * True if {@link HasWalkedCache.storeWalked} stores the pattern.
     */
    stores(pattern: Pattern): boolean;
    copy(): HasWalkedCache;
    hasWalked(target: Path, pattern: Pattern): boolean;
    storeWalked(target: Path, pattern: Pattern): void;
}
/**
 * A record of which paths have been matched in a given walk step,
 * and whether they only are considered a match if they are a directory,
 * and whether their absolute or relative path should be returned.
 * `flags[i]` has the {@link MatchRecord.ABSOLUTE} and
 * {@link MatchRecord.IF_DIR} flags of `paths[i]`.
 */
export declare class MatchRecord {
    #private;
    static readonly ABSOLUTE = 2;
    static readonly IF_DIR = 1;
    paths: Path[];
    flags: number[];
    /**
     * Add a match that can be anywhere in the record already.
     */
    add(target: Path, absolute: boolean, ifDir: boolean): void;
}
/**
 * A collection of patterns that must be processed in a subsequent step
 * for a given path. `patterns[i]` has the patterns for `targets[i]`.
 */
export declare class SubWalks {
    #private;
    targets: Path[];
    patterns: Pattern[][];
    /**
     * Add a pattern for a target that can be anywhere in the collection
     * already.
     */
    add(target: Path, pattern: Pattern): void;
    /**
     * Add a pattern for a target that {@link SubWalks.add} did not add,
     * and that is not in the collection unless it is the last one added
     * with this method. This is faster than {@link SubWalks.add}.
     */
    addEntry(target: Path, pattern: Pattern): void;
}
/**
 * The class that processes patterns for a given path.
 *
 * Handles child entry filtering, and determining whether a path's
 * directory contents must be read.
 */
export declare class Processor {
    hasWalkedCache: HasWalkedCache;
    matches: MatchRecord;
    subwalks: SubWalks;
    patterns?: Pattern[];
    follow: boolean;
    dot: boolean;
    opts: GlobWalkerOpts;
    constructor(opts: GlobWalkerOpts, hasWalkedCache: HasWalkedCache);
    processPatterns(target: Path, patterns: Pattern[]): this;
    child(): Processor;
    filterEntries(patterns: Pattern[], entries: DirEntries): EntryResults;
}
/**
 * The matches and the subwalks that {@link Processor.filterEntries}
 * found in the entries of a directory.
 *
 * The test methods test entry `i`. They make the Path object of the
 * entry only if a later step must walk it.
 */
export declare class EntryResults {
    #private;
    entries: DirEntries;
    /**
     * The numbers of the entries that match, in ascending order.
     */
    matches: number[];
    /**
     * `absolute[k]` is true if the result for `matches[k]` is an
     * absolute path.
     */
    absolute: boolean[];
    subwalks: SubWalks;
    /**
     * `matched[k]` is true if `subwalks.targets[k]` is an entry that is
     * also one of the matches.
     */
    matched: boolean[];
    dot: boolean;
    follow: boolean;
    constructor(entries: DirEntries, dot: boolean, follow: boolean);
    testGlobstar(i: number, pattern: Pattern, rest: Pattern | null, absolute: boolean): void;
    testMatcher(i: number, p: MMMatcher, rest: Pattern | null, absolute: boolean): void;
    testString(i: number, p: string, rest: Pattern | null, absolute: boolean): void;
}
//# sourceMappingURL=processor.d.ts.map