import type { Path } from 'path-scurry';
import type { GlobOptions, GlobOptionsWithFileTypesFalse, GlobOptionsWithFileTypesTrue, GlobOptionsWithFileTypesUnset } from './glob.js';
import { Glob } from './glob.js';
import { hasMagic } from './has-magic.js';
export { escape, unescape } from 'minimatch';
export type { Form } from 'minimatch';
export type { FSOption, Path, WalkOptions, WalkOptionsWithFileTypesTrue, WalkOptionsWithFileTypesUnset, } from 'path-scurry';
export { Glob } from './glob.js';
export type { GlobOptions, GlobOptionsWithFileTypesFalse, GlobOptionsWithFileTypesTrue, GlobOptionsWithFileTypesUnset, } from './glob.js';
export { hasMagic } from './has-magic.js';
export { Ignore } from './ignore.js';
export type { IgnoreLike } from './ignore.js';
/**
 * Synchronous form of {@link glob}
 */
export declare function globSync(pattern: string | string[], options: GlobOptionsWithFileTypesFalse): string[];
export declare function globSync(pattern: string | string[], options: GlobOptionsWithFileTypesTrue): Path[];
export declare function globSync(pattern: string | string[], options?: GlobOptionsWithFileTypesUnset | undefined): string[];
export declare function globSync(pattern: string | string[], options: GlobOptions): Path[] | string[];
/**
 * Perform an asynchronous glob search for the pattern(s) specified. Returns
 * [Path](https://isaacs.github.io/path-scurry/classes/PathBase) objects if the
 * {@link GlobOptions.withFileTypes | withFileTypes} option is set to `true`.
 * See {@link GlobOptions} for full option descriptions.
 */
declare function glob_(pattern: string | string[], options?: GlobOptionsWithFileTypesUnset | undefined): Promise<string[]>;
declare function glob_(pattern: string | string[], options: GlobOptionsWithFileTypesTrue): Promise<Path[]>;
declare function glob_(pattern: string | string[], options: GlobOptionsWithFileTypesFalse): Promise<string[]>;
declare function glob_(pattern: string | string[], options: GlobOptions): Promise<Path[] | string[]>;
/**
 * Return a sync iterator for walking glob pattern matches.
 */
export declare function globIterateSync(pattern: string | string[], options?: GlobOptionsWithFileTypesUnset | undefined): IterableIterator<string>;
export declare function globIterateSync(pattern: string | string[], options: GlobOptionsWithFileTypesTrue): IterableIterator<Path>;
export declare function globIterateSync(pattern: string | string[], options: GlobOptionsWithFileTypesFalse): IterableIterator<string>;
export declare function globIterateSync(pattern: string | string[], options: GlobOptions): IterableIterator<Path> | IterableIterator<string>;
/**
 * Return an async iterator for walking glob pattern matches.
 */
export declare function globIterate(pattern: string | string[], options?: GlobOptionsWithFileTypesUnset | undefined): AsyncIterableIterator<string>;
export declare function globIterate(pattern: string | string[], options: GlobOptionsWithFileTypesTrue): AsyncIterableIterator<Path>;
export declare function globIterate(pattern: string | string[], options: GlobOptionsWithFileTypesFalse): AsyncIterableIterator<string>;
export declare function globIterate(pattern: string | string[], options: GlobOptions): AsyncIterableIterator<Path> | AsyncIterableIterator<string>;
export declare const iterateSync: typeof globIterateSync;
export declare const iterate: typeof globIterate & {
    sync: typeof globIterateSync;
};
export declare const sync: typeof globSync & {
    iterate: typeof globIterateSync;
};
export declare const glob: typeof glob_ & {
    glob: typeof glob_;
    globSync: typeof globSync;
    sync: typeof globSync & {
        iterate: typeof globIterateSync;
    };
    globIterate: typeof globIterate;
    iterate: typeof globIterate & {
        sync: typeof globIterateSync;
    };
    globIterateSync: typeof globIterateSync;
    iterateSync: typeof globIterateSync;
    Glob: typeof Glob;
    hasMagic: typeof hasMagic;
    escape: (s: string, { windowsPathsNoEscape: wpne, allowWindowsEscape, magicalBraces, }?: Pick<import("minimatch").MinimatchOptions, 'windowsPathsNoEscape' | 'allowWindowsEscape' | 'magicalBraces'>) => string;
    unescape: (s: string, { windowsPathsNoEscape: wpne, allowWindowsEscape, magicalBraces, }?: Pick<import("minimatch").MinimatchOptions, 'windowsPathsNoEscape' | 'allowWindowsEscape' | 'magicalBraces'>) => string;
};
//# sourceMappingURL=index.d.ts.map