/**
 * Single-use utility class to provide functionality to the
 * {@link glob!Glob | Glob} methods.
 *
 * @module
 */
import type { Form } from 'minimatch';
import type { Path } from 'path-scurry';
import type { IgnoreLike } from './ignore.js';
import type { Pattern } from './pattern.js';
export interface GlobWalkerOpts {
    absolute?: boolean;
    allowWindowsEscape?: boolean;
    braceExpandMax?: number;
    cwd?: string | URL;
    dot?: boolean;
    dotRelative?: boolean;
    follow?: boolean;
    ignore?: string | string[] | IgnoreLike | ReadonlyArray<string>;
    mark?: boolean;
    matchBase?: boolean;
    maxDepth?: number;
    nobrace?: boolean;
    nocase?: boolean;
    nodir?: boolean;
    noext?: boolean;
    noglobstar?: boolean;
    normalize?: boolean | Form;
    platform?: NodeJS.Platform;
    posix?: boolean;
    realpath?: boolean;
    root?: string;
    stat?: boolean;
    signal?: AbortSignal;
    windowsPathsNoEscape?: boolean;
    withFileTypes?: boolean;
    includeChildMatches?: boolean;
}
export type GWOFileTypesTrue = GlobWalkerOpts & {
    withFileTypes: true;
};
export type GWOFileTypesFalse = GlobWalkerOpts & {
    withFileTypes: false;
};
export type GWOFileTypesUnset = GlobWalkerOpts & {
    withFileTypes?: undefined;
};
export type Result<O extends GlobWalkerOpts> = O extends GWOFileTypesTrue ? Path : O extends GWOFileTypesFalse ? string : O extends GWOFileTypesUnset ? string : Path | string;
export type Matches<O extends GlobWalkerOpts> = O extends GWOFileTypesTrue ? Path[] : O extends GWOFileTypesFalse ? string[] : O extends GWOFileTypesUnset ? string[] : (Path | string)[];
/**
 * Walks the file system for the matches of a set of patterns.
 *
 * Use each object for one call to one of {@link GlobWalker.walk},
 * {@link GlobWalker.walkSync}, {@link GlobWalker.iterate}, or
 * {@link GlobWalker.iterateSync}.
 */
export declare class GlobWalker<O extends GlobWalkerOpts = GlobWalkerOpts> {
    #private;
    path: Path;
    patterns: Pattern[];
    opts: O;
    /**
     * The paths that are in the results, if the patterns can match the
     * same path more than one time. It stays empty if they can not.
     */
    seen: Set<Path>;
    matches: Result<O>[];
    signal?: AbortSignal;
    maxDepth: number;
    includeChildMatches: boolean;
    constructor(patterns: Pattern[], path: Path, opts: O);
    matchCheck(inPath: Path, ifDir: boolean): Promise<Path | undefined>;
    matchCheckTest(e: Path | undefined, ifDir: boolean): Path | undefined;
    matchCheckSync(inPath: Path, ifDir: boolean): Path | undefined;
    matchFinish(e: Path, absolute: boolean): void;
    match(e: Path, absolute: boolean, ifDir: boolean): Promise<void>;
    matchSync(e: Path, absolute: boolean, ifDir: boolean): void;
    /**
     * Walk the patterns, and return a Promise for all of the matches.
     */
    walk(): Promise<Result<O>[]>;
    /**
     * Synchronous {@link GlobWalker.walk}
     */
    walkSync(): Result<O>[];
    /**
     * Walk the patterns, and give each match when it is found.
     *
     * The walk starts on the first call to `next()`. It reads directories
     * ahead of the consumer, and waits when it holds `ITERATE_BUFFER`
     * (from path-scurry) matches that the consumer has not taken yet.
     *
     * After the signal aborts, `next()` rejects with the reason.
     */
    iterate(): AsyncIterableIterator<Result<O>>;
    /**
     * Synchronous {@link GlobWalker.iterate}
     *
     * The walk starts on the first call to `next()`, and reads the file
     * system only when it has no more matches to give.
     *
     * After the signal aborts, `next()` throws the reason.
     */
    iterateSync(): IterableIterator<Result<O>>;
}
//# sourceMappingURL=walker.d.ts.map