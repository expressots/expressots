"use strict";
// give it a pattern, and it'll be able to tell you if
// a given path should be ignored.
// Ignoring a path ignores its children if the pattern ends in /**
// Ignores are always parsed in dot:true mode
Object.defineProperty(exports, "__esModule", { value: true });
exports.Ignore = void 0;
const minimatch_1 = require("minimatch");
const pattern_js_1 = require("./pattern.js");
const defaultPlatform = typeof process === 'object' &&
    process &&
    typeof process.platform === 'string'
    ? process.platform
    : 'linux';
/**
 * Class used to process ignored patterns
 */
class Ignore {
    relative;
    relativeChildren;
    absolute;
    absoluteChildren;
    platform;
    mmopts;
    /**
     * The escaped glob for the directory that a pattern starting with
     * `/` is rooted at, with no trailing `/`.
     */
    slashRoot;
    /**
     * Patterns that start with `/` (but not drive letters or UNC paths
     * on Windows) start at the `root` option if it is set, or else at
     * the root of `cwd`, the same as non-ignored patterns. If `cwd` is
     * not provided, they start at `/`.
     */
    constructor(ignored, { nobrace, nocase, noext, noglobstar, normalize, platform = defaultPlatform, root, windowsPathsNoEscape, allowWindowsEscape, braceExpandMax = 10_000, }, cwd) {
        this.relative = [];
        this.absolute = [];
        this.relativeChildren = [];
        this.absoluteChildren = [];
        this.platform = platform;
        windowsPathsNoEscape =
            !!windowsPathsNoEscape || allowWindowsEscape === false;
        this.mmopts = {
            braceExpandMax,
            dot: true,
            nobrace,
            nocase,
            noext,
            noglobstar,
            normalize,
            optimizationLevel: 2,
            platform,
            nocomment: true,
            nonegate: true,
            windowsPathsNoEscape,
        };
        const fullRoot = cwd?.resolve(root ?? '/').fullpath() ?? '/';
        // `\` is a path separator on Windows only. On other platforms it
        // is a normal character in a file name.
        const slashRoot = platform === 'win32' ? fullRoot.replace(/\\/g, '/') : fullRoot;
        // Escape with `\`, because the `[]` form that
        // `windowsPathsNoEscape` uses cannot write a literal `\`.
        this.slashRoot = (0, minimatch_1.escape)(slashRoot.replace(/\/$/, ''), {
            magicalBraces: true,
        });
        for (const ign of ignored)
            this.add(ign);
    }
    add(ign) {
        // this is a little weird, but it gives us a clean set of optimized
        // minimatch matchers, without getting tripped up if one of them
        // ends in /** inside a brace section, and it's only inefficient at
        // the start of the walk, not along it.
        // It'd be nice if the Pattern class just had a .test() method, but
        // handling globstars is a bit of a pita, and that code already lives
        // in minimatch anyway.
        // Another way would be if maybe Minimatch could take its set/globParts
        // as an option, and then we could at least just use Pattern to test
        // for absolute-ness.
        // Yet another way, Minimatch could take an array of glob strings, and
        // a cwd option, and do the right thing.
        const mm = new minimatch_1.Minimatch(ign, this.mmopts);
        for (let i = 0; i < mm.set.length; i++) {
            const parsed = mm.set[i];
            const globParts = mm.globParts[i];
            // ubq: not measured: minimatch gives a globParts row for each set row
            if (!parsed || !globParts) {
                throw new Error('invalid pattern object');
            }
            // strip off leading ./ portions
            // https://github.com/isaacs/node-glob/issues/570
            // A pattern of only `.` or `./` is the cwd, so that one stays.
            while (parsed[0] === '.' &&
                globParts[0] === '.' &&
                parsed.length > 1 &&
                parsed[1] !== '') {
                parsed.shift();
                globParts.shift();
            }
            const p = new pattern_js_1.Pattern(parsed, globParts, 0, this.platform);
            const glob = p.root() === '/'
                ? `${this.slashRoot}/${p.rest()?.globString() ?? ''}`
                : p.globString();
            // With `windowsPathsNoEscape`, the first parse changed each `\`
            // path separator to `/`. A `\` in this glob is always an escape.
            // The first parse expanded the braces, so a `{` that is left
            // was escaped in the pattern, as in `x\{a,b\}`, and is a
            // literal character. Expand no braces in this parse, or the
            // pattern matches `xa` and `xb` in place of `x{a,b}`.
            const m = new minimatch_1.Minimatch(glob, {
                ...this.mmopts,
                windowsPathsNoEscape: false,
                nobrace: true,
            });
            const children = globParts[globParts.length - 1] === '**';
            const absolute = p.isAbsolute();
            if (absolute)
                this.absolute.push(m);
            else
                this.relative.push(m);
            if (children) {
                if (absolute)
                    this.absoluteChildren.push(m);
                else
                    this.relativeChildren.push(m);
            }
        }
    }
    ignored(p) {
        return this.ignoredPath(this.relative.length ? p.relative() : '', this.absolute.length ? p.fullpath() : '');
    }
    /**
     * The same as {@link Ignore.ignored}, for a path that has no Path
     * object.
     *
     * @param relative The string that `Path#relative()` gives for the
     * path. Only used if there are relative patterns.
     * @param fullpath The string that `Path#fullpath()` gives for the
     * path. Only used if there are absolute patterns.
     */
    ignoredPath(relative, fullpath) {
        if (this.relative.length) {
            relative ||= '.';
            const relatives = `${relative}/`;
            for (const m of this.relative) {
                if (m.match(relative) || m.match(relatives))
                    return true;
            }
        }
        if (this.absolute.length) {
            const fullpaths = `${fullpath}/`;
            for (const m of this.absolute) {
                if (m.match(fullpath) || m.match(fullpaths))
                    return true;
            }
        }
        return false;
    }
    childrenIgnored(p) {
        if (this.relativeChildren.length) {
            const relative = `${p.relative() || '.'}/`;
            for (const m of this.relativeChildren) {
                if (m.match(relative))
                    return true;
            }
        }
        if (this.absoluteChildren.length) {
            const fullpath = `${p.fullpath()}/`;
            for (const m of this.absoluteChildren) {
                if (m.match(fullpath))
                    return true;
            }
        }
        return false;
    }
}
exports.Ignore = Ignore;
//# sourceMappingURL=ignore.js.map