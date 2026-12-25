export type Pattern = string | RegExp;
export declare function patternMatches(patterns: Pattern | Pattern[], value: string): boolean;
/**
 * Turns a regex literal string, such as `"/^Foo/u"` in rule options, into a `RegExp`.
 * Type, value and package names can't start with `/`, so other strings are kept as is.
 */
export declare function parsePattern(pattern: Pattern): Pattern;
