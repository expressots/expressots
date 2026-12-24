import { posix, win32 } from 'node:path'

import { fileURLToPath } from 'node:url'

import {
  lstatSync,
  readdir as readdirCB,
  readdirSync,
  readlinkSync,
  realpathSync as rps,
} from 'fs'
import * as actualFS from 'node:fs'

const realpathSync = rps.native
// TODO: test perf of fs/promises realpath vs realpathCB,
// since the promises one uses realpath.native

import { lstat, readdir, readlink, realpath } from 'node:fs/promises'

import type { Dirent, Stats } from 'node:fs'

/**
 * An object that will be used to override the default `fs`
 * methods.  Any methods that are not overridden will use Node's
 * built-in implementations.
 *
 * - lstatSync
 * - readdir (callback `withFileTypes` Dirent variant, used for
 *   readdirCB and most walks)
 * - readdirSync
 * - readlinkSync
 * - realpathSync
 * - promises: Object containing the following async methods:
 *   - lstat
 *   - readdir (Dirent variant only)
 *   - readlink
 *   - realpath
 */
export interface FSOption {
  lstatSync?: (path: string) => Stats
  readdir?: (
    path: string,
    options: { withFileTypes: true },
    cb: (er: NodeJS.ErrnoException | null, entries?: Dirent[]) => unknown,
  ) => void
  readdirSync?: (
    path: string,
    options: { withFileTypes: true },
  ) => Dirent[]
  readlinkSync?: (path: string) => string
  realpathSync?: (path: string) => string
  promises?: {
    lstat?: (path: string) => Promise<Stats>
    readdir?: (
      path: string,
      options: { withFileTypes: true },
    ) => Promise<Dirent[]>
    readlink?: (path: string) => Promise<string>
    realpath?: (path: string) => Promise<string>
    [k: string]: unknown
  }
  [k: string]: unknown
}

export interface FSValue {
  lstatSync: (path: string) => Stats
  readdir: (
    path: string,
    options: { withFileTypes: true },
    cb: (er: NodeJS.ErrnoException | null, entries?: Dirent[]) => unknown,
  ) => void
  readdirSync: (path: string, options: { withFileTypes: true }) => Dirent[]
  readlinkSync: (path: string) => string
  realpathSync: (path: string) => string
  promises: {
    lstat: (path: string) => Promise<Stats>
    readdir: (
      path: string,
      options: { withFileTypes: true },
    ) => Promise<Dirent[]>
    readlink: (path: string) => Promise<string>
    realpath: (path: string) => Promise<string>
    [k: string]: unknown
  }
  [k: string]: unknown
}

const defaultFS: FSValue = {
  lstatSync,
  readdir: readdirCB,
  readdirSync,
  readlinkSync,
  realpathSync,
  promises: {
    lstat,
    readdir,
    readlink,
    realpath,
  },
}

// if they just gave us require('fs') then use our default
const fsFromOption = (fsOption?: FSOption): FSValue =>
  !fsOption || fsOption === defaultFS || fsOption === actualFS
    ? defaultFS
    : {
        ...defaultFS,
        ...fsOption,
        promises: {
          ...defaultFS.promises,
          ...fsOption.promises,
        },
      }

// turn something like //?/c:/ into c:\, and //?/UNC/host/share/ or
// //host/share into \\host\share\
const uncDriveRegexp = /^\\\\\?\\([a-z]:)\\?$/i
const uncLongRegexp = /^\\\\\?\\UNC\\([^\\]+\\[^\\]+)\\?$/i
const uncShareRegexp = /^(\\\\[^\\?]+\\[^\\]+)\\?$/
const uncToDrive = (rootPath: string): string => {
  const p = rootPath.includes('/')
    ? rootPath.replace(/\//g, '\\')
    : rootPath
  // each of the other replacements needs a leading \\
  return p.startsWith('\\\\')
    ? p
        .replace(uncDriveRegexp, '$1\\')
        .replace(uncLongRegexp, '\\\\$1\\')
        .replace(uncShareRegexp, '$1\\')
    : p
}

// path.win32.parse() only finds the //?/UNC/ of a long UNC root
const longUncRoot =
  /^[\\/]{2}\?[\\/]unc[\\/][^\\/]+[\\/][^\\/]+(?:[\\/]|$)/i

// //?/c:/x is the same path as c:/x
const longDrivePrefix = /^[\\/]{2}\?[\\/](?=[a-z]:)/i
// //?/UNC/host/share/x is the same path as //host/share/x. This
// matches up to the / after UNC, which with a \ in front of it is
// the // in front of the host.
const longUncPrefix = /^[\\/]{2}\?[\\/]unc(?=[\\/][^\\/]+[\\/][^\\/])/i

// windows paths are separated by either / or \
const eitherSep = /[\\/]/
// A drive letter without a following separator is relative to that drive.
const driveRelative = /^[a-z]:(?:$|[^\\/])/i

const UNKNOWN = 0 // may not even exist, for all we know
const IFIFO = 0b0001
const IFCHR = 0b0010
const IFDIR = 0b0100
const IFBLK = 0b0110
const IFREG = 0b1000
const IFLNK = 0b1010
const IFSOCK = 0b1100
const IFMT = 0b1111

export type Type =
  | 'Unknown'
  | 'FIFO'
  | 'CharacterDevice'
  | 'Directory'
  | 'BlockDevice'
  | 'File'
  | 'SymbolicLink'
  | 'Socket'

// mask to unset low 4 bits
const IFMT_UNKNOWN = ~IFMT

// set after successfully calling readdir() and getting entries.
const READDIR_CALLED = 0b0000_0001_0000
// set after a successful lstat()
const LSTAT_CALLED = 0b0000_0010_0000
// set if an entry (or one of its parents) is definitely not a dir
const ENOTDIR = 0b0000_0100_0000
// set if an entry (or one of its parents) does not exist
// (can also be set on lstat errors like EACCES or ENAMETOOLONG)
const ENOENT = 0b0000_1000_0000
// cannot have child entries -- also verify &IFMT is either IFDIR or IFLNK
// set if we fail to readlink
const ENOREADLINK = 0b0001_0000_0000
// set if we know realpath() will fail
const ENOREALPATH = 0b0010_0000_0000

const ENOCHILD = ENOTDIR | ENOENT | ENOREALPATH
const TYPEMASK = 0b0011_1111_1111

const entToType = (s: Dirent | Stats) =>
  s.isFile()
    ? IFREG
    : s.isDirectory()
      ? IFDIR
      : s.isSymbolicLink()
        ? IFLNK
        : s.isCharacterDevice()
          ? IFCHR
          : s.isBlockDevice()
            ? IFBLK
            : s.isSocket()
              ? IFSOCK
              : s.isFIFO()
                ? IFIFO
                : UNKNOWN

// normalize unicode path names. NFKD does not change ASCII strings.
const nonAscii = /[^\x00-\x7f]/
const normalize = (s: string) =>
  nonAscii.test(s) ? s.normalize('NFKD') : s
const normalizeNocase = (s: string) => normalize(s.toLowerCase())

/**
 * Options that may be provided to {@link PathBase.child}
 */
export interface PathOpts {
  relative?: string
  relativePosix?: string
}

/**
 * The values that all Path objects with the same root share.
 *
 * @internal
 */
export interface PathContext {
  /** the Path entry corresponding to the path root. */
  root: PathBase
  /** All roots found within the current PathScurry family */
  roots: { [k: string]: PathBase }
  /** boolean indicating whether paths are compared case-insensitively */
  nocase: boolean
  children: ChildrenCache
  fs: FSValue
}

// max count of resolve() results to keep for each PathScurry
const RESOLVE_CACHE_MAX = 256
const resolveCacheSet = (
  cache: Map<string, string>,
  key: string,
  value: string,
) => {
  if (cache.size >= RESOLVE_CACHE_MAX) cache.clear()
  cache.set(key, value)
}

// In order to prevent blowing out the js heap by allocating hundreds of
// thousands of Path entries when walking extremely large trees, a Path
// only keeps its array of child entries while it is in the
// ChildrenCache.  At any time, Path.children() may return an empty
// array, indicating that it doesn't know about any of its children, and
// thus has to rebuild that list.  This is fine, it just means that we
// don't benefit as much from having the cached entries, but huge
// directory walks don't blow out the heap, and smaller ones are still as
// fast as possible.
//
// It does impose some complexity when building up the readdir data,
// because we need to pass a reference to the children array that we
// started with.

/**
 * Tracks which Path objects keep their child entries.
 *
 * Paths are held in two generations. A Path joins the young generation
 * when its children are created or used. When the young generation
 * holds more than `max` Paths, the old generation drops its children,
 * and the young generation becomes the old one. Thus, the `max` most
 * recently used directories always keep their children, and no more
 * than `2 * max` do.
 *
 * @internal
 */
export class ChildrenCache {
  max: number
  gen: number = 1
  young: PathBase[] = []
  old: PathBase[] = []
  constructor(max: number = 16 * 1024) {
    this.max = max
  }
}

/**
 * Array of Path objects, plus a marker indicating the first provisional
 * entry. A directory with many entries also has an index of them by
 * normalized name, which is made on the first lookup of a child.
 *
 * After {@link PathBase.readdirLazySync} or
 * {@link PathBase.readdirLazyCB} reads the directory, `names` and
 * `types` have the name and type of each entry, and an entry has no
 * Path object until something asks for it. `holes` is the count of
 * entries with no Path object. {@link PathBase.children} makes all of
 * the Path objects before it returns the array.
 *
 * @internal
 */
export type Children = PathBase[] & {
  provisional: number
  index?: Map<string, PathBase>
  names?: string[]
  types?: number[]
  holes?: number
}

const noChildren = (): Children => Object.assign([], { provisional: 0 })

// count of child entries where a lookup by name uses the index
const INDEX_MIN = 16

const setAsCwd = Symbol('PathScurry setAsCwd')
const makeEntry = Symbol('PathScurry makeEntry')

/**
 * The number of entries that {@link PathScurryBase.iterate} holds before
 * it waits for the consumer to take some.
 */
export const ITERATE_BUFFER = 1024

/**
 * Path objects are sort of like a super-powered
 * {@link https://nodejs.org/docs/latest/api/fs.html#class-fsdirent fs.Dirent}
 *
 * Each one represents a single filesystem entry on disk, which may or may not
 * exist. It includes methods for reading various types of information via
 * lstat, readlink, and readdir, and caches all information to the greatest
 * degree possible.
 *
 * Note that fs operations that would normally throw will instead return an
 * "empty" value. This is in order to prevent excessive overhead from error
 * stack traces.
 */
export abstract class PathBase implements Dirent {
  /**
   * the basename of this path
   *
   * **Important**: *always* test the path name against any test string
   * usingthe {@link isNamed} method, and not by directly comparing this
   * string. Otherwise, unicode path strings that the system sees as identical
   * will not be properly treated as the same path, leading to incorrect
   * behavior and possible security issues.
   */
  name: string
  /**
   * a reference to the parent path, or undefined in the case of root entries
   *
   * @internal
   */
  parent?: PathBase

  /**
   * boolean indicating that this path is the current working directory
   * of the PathScurry collection that contains it.
   */
  isCWD: boolean = false

  /**
   * the string or regexp used to split paths. On posix, it is `'/'`, and on
   * windows it is a RegExp matching either `'/'` or `'\\'`
   */
  abstract get splitSep(): string | RegExp
  /**
   * The path separator string to use when joining paths
   */
  abstract get sep(): string

  #ctx: PathContext

  // the result of the most recent successful lstat()
  #stat?: Stats
  get dev() {
    return this.#stat?.dev
  }
  get mode() {
    return this.#stat?.mode
  }
  get nlink() {
    return this.#stat?.nlink
  }
  get uid() {
    return this.#stat?.uid
  }
  get gid() {
    return this.#stat?.gid
  }
  get rdev() {
    return this.#stat?.rdev
  }
  get blksize() {
    return this.#stat?.blksize
  }
  get ino() {
    return this.#stat?.ino
  }
  get size() {
    return this.#stat?.size
  }
  get blocks() {
    return this.#stat?.blocks
  }
  get atimeMs() {
    return this.#stat?.atimeMs
  }
  get mtimeMs() {
    return this.#stat?.mtimeMs
  }
  get ctimeMs() {
    return this.#stat?.ctimeMs
  }
  get birthtimeMs() {
    return this.#stat?.birthtimeMs
  }
  get atime() {
    return this.#stat?.atime
  }
  get mtime() {
    return this.#stat?.mtime
  }
  get ctime() {
    return this.#stat?.ctime
  }
  get birthtime() {
    return this.#stat?.birthtime
  }

  #matchName: string
  #depth?: number
  #fullpath?: string
  #fullpathPosix?: string
  #relative?: string
  #relativePosix?: string
  #type: number
  #kids?: Children
  #kidsGen: number = 0
  #linkTarget?: PathBase
  #realpath?: PathBase

  /**
   * This property is for compatibility with the Dirent class as of
   * Node v20, where Dirent['parentPath'] refers to the path of the
   * directory that was passed to readdir. For root entries, it's the path
   * to the entry itself.
   */
  get parentPath(): string {
    return (this.parent || this).fullpath()
  }

  /**
   * Deprecated alias for Dirent['parentPath'] Somewhat counterintuitively,
   * this property refers to the *parent* path, not the path object itself.
   *
   * @deprecated
   */
  get path(): string {
    // ubq: not measured: a deprecated alias of parentPath
    return this.parentPath
  }

  /**
   * Do not create new Path objects directly.  They should always be accessed
   * via the PathScurry class or other methods on the Path class.
   *
   * @internal
   */
  constructor(
    name: string,
    type: number,
    from: PathBase | Omit<PathContext, 'root'>,
    fullpath?: string,
  ) {
    this.name = name
    this.#type = type & TYPEMASK
    this.#fullpath = fullpath
    if (#ctx in from) {
      this.parent = from
      this.#ctx = from.#ctx
    } else {
      this.#ctx = {
        root: this,
        roots: from.roots,
        nocase: from.nocase,
        children: from.children,
        fs: from.fs,
      }
    }
    this.#matchName = this.#ctx.nocase
      ? normalizeNocase(name)
      : normalize(name)
  }

  /**
   * the Path entry corresponding to the path root.
   *
   * @internal
   */
  get root(): PathBase {
    return this.#ctx.root
  }

  /**
   * All roots found within the current PathScurry family
   *
   * @internal
   */
  get roots(): { [k: string]: PathBase } {
    return this.#ctx.roots
  }

  /**
   * boolean indicating whether paths are compared case-insensitively
   * @internal
   */
  get nocase(): boolean {
    return this.#ctx.nocase
  }

  /**
   * The file system methods that this Path uses, for a new root on
   * another drive or UNC share.
   *
   * @internal
   */
  get fs(): FSOption {
    return this.#ctx.fs
  }

  /**
   * Returns the depth of the Path object from its root.
   *
   * For example, a path at `/foo/bar` would have a depth of 2.
   */
  depth(): number {
    if (this.#depth !== undefined) return this.#depth
    if (!this.parent) return (this.#depth = 0)
    return (this.#depth = this.parent.depth() + 1)
  }

  /**
   * @internal
   */
  abstract getRootString(path: string): string
  /**
   * @internal
   */
  abstract getRoot(rootPath: string): PathBase
  /**
   * @internal
   */
  abstract newChild(
    name: string,
    type?: number,
    fullpath?: string,
  ): PathBase

  /**
   * Get the Path object referenced by the string path, resolved from this Path
   */
  resolve(path?: string): PathBase {
    if (!path) {
      return this
    }
    const rootPath = this.getRootString(path)
    const dir = path.substring(rootPath.length)
    const dirParts = dir.split(this.splitSep)
    const result: PathBase = rootPath
      ? this.getRoot(rootPath).#resolveParts(dirParts)
      : this.#resolveParts(dirParts)
    return result
  }

  #resolveParts(dirParts: string[]) {
    // p is a cursor that starts at this Path, not an alias for it.
    // oxlint-disable-next-line typescript/no-this-alias
    let p: PathBase = this
    for (const part of dirParts) {
      p = p.child(part)
    }
    return p
  }

  /**
   * Returns the cached children Path objects, if still available.  If they
   * have fallen out of the cache, then returns an empty array, and resets the
   * READDIR_CALLED bit, so that future calls to readdir() will require an fs
   * lookup.
   *
   * @internal
   */
  children(): Children {
    const children = this.#children()
    if (children.holes) this.#fill(children)
    return children
  }

  // the children array, which can have entries with no Path object
  #children(): Children {
    const cached = this.#kids
    if (cached) {
      if (this.#kidsGen !== this.#ctx.children.gen) this.#keepChildren()
      return cached
    }
    const children = [] as unknown as Children
    children.provisional = 0
    this.#kids = children
    this.#type &= ~READDIR_CALLED
    this.#keepChildren()
    return children
  }

  // add to the young generation of the ChildrenCache
  #keepChildren() {
    const cache = this.#ctx.children
    this.#kidsGen = cache.gen
    if (cache.young.push(this) > cache.max) {
      for (const p of cache.old) {
        if (p.#kidsGen !== cache.gen) p.#kids = undefined
      }
      cache.old = cache.young
      cache.young = []
      cache.gen++
    }
  }

  /**
   * Resolves a path portion and returns or creates the child Path.
   *
   * Returns `this` if pathPart is `''` or `'.'`, or `parent` if pathPart is
   * `'..'`.
   *
   * This should not be called directly.  If `pathPart` contains any path
   * separators, it will lead to unsafe undefined behavior.
   *
   * Use `Path.resolve()` instead.
   *
   * @internal
   */
  child(pathPart: string, opts?: PathOpts): PathBase {
    if (pathPart === '' || pathPart === '.') {
      return this
    }
    if (pathPart === '..') {
      return this.parent || this
    }

    // find the child
    const children = this.children()
    const name = this.#ctx.nocase
      ? normalizeNocase(pathPart)
      : normalize(pathPart)
    let index = children.index
    if (!index && children.length >= INDEX_MIN) {
      index = children.index = new Map()
      for (const p of children) index.set(p.#matchName, p)
    }
    if (index) {
      const p = index.get(name)
      if (p) return p
    } else {
      for (const p of children) {
        if (p.#matchName === name) {
          return p
        }
      }
    }

    // didn't find it, create provisional child, since it might not
    // actually exist.  If we know the parent isn't a dir, then
    // in fact it CAN'T exist.
    const s = this.parent ? this.sep : ''
    const fullpath = this.#fullpath
      ? this.#fullpath + s + pathPart
      : undefined
    const pchild = this.newChild(pathPart, UNKNOWN, fullpath)
    if (opts) {
      pchild.#relative = opts.relative
      pchild.#relativePosix = opts.relativePosix
    }

    if (!this.canReaddir()) {
      pchild.#type |= ENOENT
    }

    // don't have to update provisional, because if we have real children,
    // then provisional is set to children.length, otherwise a lower number
    children.push(pchild)
    index?.set(name, pchild)
    return pchild
  }

  /**
   * The relative path from the cwd. If it does not share an ancestor with
   * the cwd, then this ends up being equivalent to the fullpath()
   */
  relative(): string {
    if (this.isCWD) return ''
    if (this.#relative !== undefined) {
      return this.#relative
    }
    const name = this.name
    const p = this.parent
    if (!p) {
      return (this.#relative = this.name)
    }
    const pv = p.relative()
    return pv + (!pv || !p.parent ? '' : this.sep) + name
  }

  /**
   * The relative path from the cwd, using / as the path separator.
   * If it does not share an ancestor with
   * the cwd, then this ends up being equivalent to the fullpathPosix()
   * On posix systems, this is identical to relative().
   */
  relativePosix(): string {
    if (this.sep === '/') return this.relative()
    if (this.isCWD) return ''
    if (this.#relativePosix !== undefined) return this.#relativePosix
    const name = this.name
    const p = this.parent
    if (!p) {
      return (this.#relativePosix = this.fullpathPosix())
    }
    const pv = p.relativePosix()
    return pv + (!pv || !p.parent ? '' : '/') + name
  }

  /**
   * The fully resolved path string for this Path entry
   */
  fullpath(): string {
    if (this.#fullpath !== undefined) {
      return this.#fullpath
    }
    const name = this.name
    const p = this.parent
    if (!p) {
      return (this.#fullpath = this.name)
    }
    const pv = p.fullpath()
    const fp = pv + (!p.parent ? '' : this.sep) + name
    return (this.#fullpath = fp)
  }

  /**
   * On platforms other than windows, this is identical to fullpath.
   *
   * On windows, this is overridden to return the forward-slash form of the
   * full UNC path.
   */
  fullpathPosix(): string {
    if (this.#fullpathPosix !== undefined) return this.#fullpathPosix
    if (this.sep === '/') return (this.#fullpathPosix = this.fullpath())
    if (!this.parent) {
      const p = this.fullpath().replace(/\\/g, '/')
      return (this.#fullpathPosix = /^[a-z]:\//i.test(p) ? `//?/${p}` : p)
    }
    const p = this.parent
    const pfpp = p.fullpathPosix()
    const fpp = pfpp + (!pfpp || !p.parent ? '' : '/') + this.name
    return (this.#fullpathPosix = fpp)
  }

  /**
   * Is the Path of an unknown type?
   *
   * Note that we might know *something* about it if there has been a previous
   * filesystem operation, for example that it does not exist, or is not a
   * link, or whether it has child entries.
   */
  isUnknown(): boolean {
    return (this.#type & IFMT) === UNKNOWN
  }

  isType(type: Type): boolean {
    return this[`is${type}`]()
  }

  getType(): Type {
    return this.isUnknown()
      ? 'Unknown'
      : this.isDirectory()
        ? 'Directory'
        : this.isFile()
          ? 'File'
          : this.isSymbolicLink()
            ? 'SymbolicLink'
            : this.isFIFO()
              ? 'FIFO'
              : this.isCharacterDevice()
                ? 'CharacterDevice'
                : this.isBlockDevice()
                  ? 'BlockDevice'
                  : this.isSocket()
                    ? 'Socket'
                    : // ubq: not measured: isUnknown() is the first check
                      'Unknown'
  }

  /**
   * Is the Path a regular file?
   */
  isFile(): boolean {
    return (this.#type & IFMT) === IFREG
  }

  /**
   * Is the Path a directory?
   */
  isDirectory(): boolean {
    return (this.#type & IFMT) === IFDIR
  }

  /**
   * Is the path a character device?
   */
  isCharacterDevice(): boolean {
    return (this.#type & IFMT) === IFCHR
  }

  /**
   * Is the path a block device?
   */
  isBlockDevice(): boolean {
    return (this.#type & IFMT) === IFBLK
  }

  /**
   * Is the path a FIFO pipe?
   */
  isFIFO(): boolean {
    return (this.#type & IFMT) === IFIFO
  }

  /**
   * Is the path a socket?
   */
  isSocket(): boolean {
    return (this.#type & IFMT) === IFSOCK
  }

  /**
   * Is the path a symbolic link?
   */
  isSymbolicLink(): boolean {
    return (this.#type & IFLNK) === IFLNK
  }

  /**
   * Return the entry if it has been subject of a successful lstat, or
   * undefined otherwise.
   *
   * Does not read the filesystem, so an undefined result *could* simply
   * mean that we haven't called lstat on it.
   */
  lstatCached(): PathBase | undefined {
    return this.#type & LSTAT_CALLED ? this : undefined
  }

  /**
   * Return the cached link target if the entry has been the subject of a
   * successful readlink, or undefined otherwise.
   *
   * Does not read the filesystem, so an undefined result *could* just mean we
   * don't have any cached data. Only use it if you are very sure that a
   * readlink() has been called at some point.
   */
  readlinkCached(): PathBase | undefined {
    return this.#linkTarget
  }

  /**
   * Returns the cached realpath target if the entry has been the subject
   * of a successful realpath, or undefined otherwise.
   *
   * Does not read the filesystem, so an undefined result *could* just mean we
   * don't have any cached data. Only use it if you are very sure that a
   * realpath() has been called at some point.
   */
  realpathCached(): PathBase | undefined {
    return this.#realpath
  }

  /**
   * Returns the cached child Path entries array if the entry has been the
   * subject of a successful readdir(), or [] otherwise.
   *
   * Does not read the filesystem, so an empty array *could* just mean we
   * don't have any cached data. Only use it if you are very sure that a
   * readdir() has been called recently enough to still be valid.
   */
  readdirCached(): PathBase[] {
    return this.#entries(this.children())
  }

  // the Path objects of the entries that a readdir gave
  #entries(c: Children): PathBase[] {
    if (c.holes) this.#fill(c)
    return c.slice(0, c.provisional)
  }

  // make the Path object of each entry that does not have one
  #fill(c: Children) {
    const n = (c.names as string[]).length
    for (let i = 0; i < n; i++) {
      if (!c[i]) this[makeEntry](c, i)
    }
  }

  /**
   * Make the Path object for entry `i` of a children array that
   * has no Path object for it.
   *
   * @internal
   */
  [makeEntry](c: Children, i: number): PathBase {
    const child = this.#newEntry(
      (c.names as string[])[i] as string,
      (c.types as number[])[i] as number,
    )
    c[i] = child
    ;(c.holes as number)--
    return child
  }

  // a new child with the name and type that a readdir gave
  #newEntry(name: string, type: number): PathBase {
    const child = this.newChild(name, type)
    if (type !== IFDIR && type !== IFLNK && type !== UNKNOWN) {
      child.#type |= ENOTDIR
    }
    return child
  }

  // The object that gives the entries of a children array. If the
  // array does not have the names of its entries, then it has a Path
  // object for each of them, so get the names from those.
  #dirEntries(c: Children): DirEntries {
    const n = c.provisional
    if (c.names?.length !== n) {
      const names = (c.names = new Array<string>(n))
      const types = (c.types = new Array<number>(n))
      for (let i = 0; i < n; i++) {
        const p = c[i] as PathBase
        names[i] = p.name
        types[i] = p.#type & IFMT
      }
      c.holes = 0
    }
    return new DirEntries(this, c, this.#ctx.nocase)
  }

  /**
   * Return true if it's worth trying to readlink.  Ie, we don't (yet) have
   * any indication that readlink will definitely fail.
   *
   * Returns false if the path is known to not be a symlink, if a previous
   * readlink failed, or if the entry does not exist.
   */
  canReadlink(): boolean {
    if (this.#linkTarget) return true
    if (!this.parent) return false
    // cases where it cannot possibly succeed
    const ifmt = this.#type & IFMT
    return !(
      (ifmt !== UNKNOWN && ifmt !== IFLNK) ||
      this.#type & ENOREADLINK ||
      this.#type & ENOENT
    )
  }

  /**
   * Return true if readdir has previously been successfully called on this
   * path, indicating that cachedReaddir() is likely valid.
   */
  calledReaddir(): boolean {
    return !!(this.#type & READDIR_CALLED)
  }

  /**
   * Returns true if the path is known to not exist. That is, a previous lstat
   * or readdir failed to verify its existence when that would have been
   * expected, or a parent entry was marked either enoent or enotdir.
   */
  isENOENT(): boolean {
    return !!(this.#type & ENOENT)
  }

  /**
   * Return true if the path is a match for the given path name.  This handles
   * case sensitivity and unicode normalization.
   *
   * Note: even on case-sensitive systems, it is **not** safe to test the
   * equality of the `.name` property to determine whether a given pathname
   * matches, due to unicode normalization mismatches.
   *
   * Always use this method instead of testing the `path.name` property
   * directly.
   */
  isNamed(n: string): boolean {
    return !this.#ctx.nocase
      ? this.#matchName === normalize(n)
      : this.#matchName === normalizeNocase(n)
  }

  /**
   * Return the Path object corresponding to the target of a symbolic link.
   *
   * If the Path is not a symbolic link, or if the readlink call fails for any
   * reason, `undefined` is returned.
   *
   * Result is cached, and thus may be outdated if the filesystem is mutated.
   */
  async readlink(): Promise<PathBase | undefined> {
    const target = this.#linkTarget
    if (target) {
      return target
    }
    if (!this.canReadlink()) {
      return undefined
    }
    // ubq: not measured: canReadlink() is false for a root
    if (!this.parent) {
      return undefined
    }
    try {
      const read = await this.#ctx.fs.promises.readlink(this.fullpath())
      const linkTarget = (await this.parent.realpath())?.resolve(read)
      if (linkTarget) {
        return (this.#linkTarget = linkTarget)
      }
    } catch (er) {
      this.#readlinkFail((er as NodeJS.ErrnoException).code)
      return undefined
    }
  }

  /**
   * Synchronous {@link PathBase.readlink}
   */
  readlinkSync(): PathBase | undefined {
    const target = this.#linkTarget
    if (target) {
      return target
    }
    if (!this.canReadlink()) {
      return undefined
    }
    // ubq: not measured: canReadlink() is false for a root
    if (!this.parent) {
      return undefined
    }
    try {
      const read = this.#ctx.fs.readlinkSync(this.fullpath())
      const linkTarget = this.parent.realpathSync()?.resolve(read)
      if (linkTarget) {
        return (this.#linkTarget = linkTarget)
      }
    } catch (er) {
      this.#readlinkFail((er as NodeJS.ErrnoException).code)
      return undefined
    }
  }

  #readdirSuccess(children: Children) {
    // succeeded, mark readdir called bit
    this.#type |= READDIR_CALLED
    // mark all remaining provisional children as ENOENT
    for (let p = children.provisional; p < children.length; p++) {
      const c = children[p]
      if (c) c.#markENOENT()
    }
  }

  #markENOENT() {
    // mark as UNKNOWN and ENOENT
    if (this.#type & ENOENT) return
    this.#type = (this.#type | ENOENT) & IFMT_UNKNOWN
    this.#markChildrenENOENT()
  }

  #markChildrenENOENT() {
    // all children are provisional and do not exist
    const children = this.children()
    children.provisional = 0
    for (const p of children) {
      p.#markENOENT()
    }
  }

  #markENOREALPATH() {
    this.#type |= ENOREALPATH
    this.#markENOTDIR()
  }

  // save the information when we know the entry is not a dir
  #markENOTDIR() {
    // entry is not a directory, so any children can't exist.
    // this *should* be impossible, since any children created
    // after it's been marked ENOTDIR should be marked ENOENT,
    // so it won't even get to this point.
    // ubq: not measured: the entry is ENOENT before this point
    if (this.#type & ENOTDIR) return
    let t = this.#type
    // this could happen if we stat a dir, then delete it,
    // then try to read it or one of its children.
    if ((t & IFMT) === IFDIR) t &= IFMT_UNKNOWN
    this.#type = t | ENOTDIR
    this.#markChildrenENOENT()
  }

  #readdirFail(code: string = '') {
    // markENOTDIR and markENOENT also set provisional=0
    if (code === 'ENOTDIR' || code === 'EPERM') {
      this.#markENOTDIR()
    } else if (code === 'ENOENT') {
      this.#markENOENT()
    } else {
      this.children().provisional = 0
    }
  }

  #lstatFail(code: string = '') {
    // ubq: not measured: Windows gives ENOENT in this case
    if (code === 'ENOTDIR') {
      // already know it has a parent by this point
      const p = this.parent as PathBase
      p.#markENOTDIR()
    } else if (code === 'ENOENT') {
      this.#markENOENT()
    }
  }

  #readlinkFail(code: string = '') {
    let ter = this.#type
    ter |= ENOREADLINK
    if (code === 'ENOENT') ter |= ENOENT
    // windows gets a weird error when you try to readlink a file
    if (code === 'EINVAL' || code === 'UNKNOWN') {
      // exists, but not a symlink, we don't know WHAT it is, so remove
      // all IFMT bits.
      ter &= IFMT_UNKNOWN
    }
    this.#type = ter
    // ubq: not measured: Windows gives ENOENT in this case
    if (code === 'ENOTDIR' && this.parent) {
      this.parent.#markENOTDIR()
    }
  }

  // add the entries that a readdir gave
  #readdirEntries(entries: Dirent[], c: Children) {
    // another read of the directory got the entries first
    if (c.provisional) return
    if (c.provisional < c.length) {
      this.#readdirPromote(entries, c)
    } else {
      for (const e of entries) this.#readdirAddNewChild(e, c)
    }
    this.#readdirSuccess(c)
  }

  // Add entries when the list has provisional children. An entry with
  // the name of a provisional child makes that child real.
  #readdirPromote(entries: Dirent[], c: Children) {
    const provisional = new Map<string, PathBase>()
    for (let i = c.provisional; i < c.length; i++) {
      const p = c[i] as PathBase
      provisional.set(p.#matchName, p)
    }
    c.length = c.provisional
    for (const e of entries) {
      const name = this.#ctx.nocase
        ? normalizeNocase(e.name)
        : normalize(e.name)
      const p = provisional.get(name)
      if (!p) {
        this.#readdirAddNewChild(e, c)
        continue
      }
      provisional.delete(name)
      // retain any other flags, but set ifmt from dirent
      p.#type = (p.#type & IFMT_UNKNOWN) | entToType(e)
      // case sensitivity fixing when we learn the true name.
      p.name = e.name
      c.provisional = c.push(p)
    }
    // the remaining provisional children go after the real ones
    for (const p of provisional.values()) c.push(p)
  }

  // only called when the list has no provisional children
  #readdirAddNewChild(e: Dirent, c: Children) {
    const child = this.#newEntry(e.name, entToType(e))
    c.provisional = c.push(child)
    c.index?.set(child.#matchName, child)
  }

  // Keep the names and types that a readdir gave, and make no Path
  // objects. A list that has provisional children gets Path objects.
  #readdirLazy(entries: Dirent[], c: Children) {
    if (c.length) return this.#readdirEntries(entries, c)
    const n = entries.length
    const names = (c.names = new Array<string>(n))
    const types = (c.types = new Array<number>(n))
    for (let i = 0; i < n; i++) {
      const e = entries[i] as Dirent
      names[i] = e.name
      types[i] = entToType(e)
    }
    c.length = c.provisional = c.holes = n
    this.#readdirSuccess(c)
  }

  /**
   * Call lstat() on this Path, and update all known information that can be
   * determined.
   *
   * Note that unlike `fs.lstat()`, the returned value does not contain some
   * information, such as `mode`, `dev`, `nlink`, and `ino`.  If that
   * information is required, you will need to call `fs.lstat` yourself.
   *
   * If the Path refers to a nonexistent file, or if the lstat call fails for
   * any reason, `undefined` is returned.  Otherwise the updated Path object is
   * returned.
   *
   * Results are cached, and thus may be out of date if the filesystem is
   * mutated.
   */
  async lstat(): Promise<PathBase | undefined> {
    if ((this.#type & ENOENT) === 0) {
      try {
        this.#applyStat(await this.#ctx.fs.promises.lstat(this.fullpath()))
        return this
      } catch (er) {
        this.#lstatFail((er as NodeJS.ErrnoException).code)
      }
    }
  }

  /**
   * synchronous {@link PathBase.lstat}
   */
  lstatSync(): PathBase | undefined {
    if ((this.#type & ENOENT) === 0) {
      try {
        this.#applyStat(this.#ctx.fs.lstatSync(this.fullpath()))
        return this
      } catch (er) {
        this.#lstatFail((er as NodeJS.ErrnoException).code)
      }
    }
  }

  #applyStat(st: Stats) {
    this.#stat = st
    const ifmt = entToType(st)
    // retain any other flags, but set the ifmt
    this.#type = (this.#type & IFMT_UNKNOWN) | ifmt | LSTAT_CALLED
    if (ifmt !== UNKNOWN && ifmt !== IFDIR && ifmt !== IFLNK) {
      this.#type |= ENOTDIR
    }
  }

  // Callbacks for the readdirCB() or readdirLazyCB() call in flight,
  // if there is one. Each gets the children array.
  #onReaddirCB?: ((children: Children) => unknown)[]
  #callOnReaddirCB(children: Children) {
    const cbs = this.#onReaddirCB
    this.#onReaddirCB = undefined
    // @ts-expect-error: always set while a readdirCB() is in flight
    for (const cb of cbs) cb(children)
  }

  /**
   * Standard node-style callback interface to get list of directory entries.
   *
   * If the Path cannot or does not contain any children, then an empty array
   * is returned.
   *
   * Results are cached, and thus may be out of date if the filesystem is
   * mutated.
   *
   * @param cb The callback called with (er, entries).  Note that the `er`
   * param is somewhat extraneous, as all readdir() errors are handled and
   * simply result in an empty set of entries being returned.
   * @param allowZalgo Boolean indicating that immediately known results should
   * *not* be deferred with `queueMicrotask`. Defaults to `false`. Release
   * zalgo at your peril, the dark pony lord is devious and unforgiving.
   */
  readdirCB(
    cb: (er: NodeJS.ErrnoException | null, entries: PathBase[]) => unknown,
    allowZalgo: boolean = false,
  ): void {
    this.#readdirCB(c => cb(null, this.#entries(c)), allowZalgo, false)
  }

  /**
   * The same as {@link PathBase.readdirCB}, but the callback gets a
   * {@link DirEntries} object, and no error argument.
   *
   * It does not make a Path object for each entry, so it is faster
   * when most of the entries only need a test of their name or type.
   */
  readdirLazyCB(
    cb: (entries: DirEntries) => unknown,
    allowZalgo: boolean = false,
  ): void {
    this.#readdirCB(c => cb(this.#dirEntries(c)), allowZalgo, true)
  }

  #readdirCB(
    cb: (children: Children) => unknown,
    allowZalgo: boolean,
    lazy: boolean,
  ): void {
    const readable = this.canReaddir()
    const children = readable ? this.#children() : noChildren()
    if (!readable || this.calledReaddir()) {
      if (allowZalgo) cb(children)
      else queueMicrotask(() => cb(children))
      return
    }

    // don't have to worry about zalgo at this point.
    if (this.#onReaddirCB) {
      this.#onReaddirCB.push(cb)
      return
    }
    this.#onReaddirCB = [cb]

    // else read the directory, fill up children
    // de-provisionalize any provisional children.
    const fullpath = this.fullpath()
    this.#ctx.fs.readdir(
      fullpath,
      { withFileTypes: true },
      (er, entries) => {
        if (er) {
          this.#readdirFail(er.code)
          children.provisional = 0
        } else if (lazy) {
          this.#readdirLazy(entries as Dirent[], children)
        } else {
          this.#readdirEntries(entries as Dirent[], children)
        }
        this.#callOnReaddirCB(children)
        return
      },
    )
  }

  #asyncReaddirInFlight?: Promise<void>

  /**
   * Return an array of known child entries.
   *
   * If the Path cannot or does not contain any children, then an empty array
   * is returned.
   *
   * Results are cached, and thus may be out of date if the filesystem is
   * mutated.
   */
  async readdir(): Promise<PathBase[]> {
    if (!this.canReaddir()) {
      return []
    }

    const children = this.children()
    if (this.calledReaddir()) {
      return this.#entries(children)
    }

    // else read the directory, fill up children
    // de-provisionalize any provisional children.
    const fullpath = this.fullpath()
    if (this.#asyncReaddirInFlight) {
      await this.#asyncReaddirInFlight
    } else {
      // ubq: not measured: the Promise below replaces this function
      let resolve: () => void = () => {}
      this.#asyncReaddirInFlight = new Promise<void>(
        res => (resolve = res),
      )
      try {
        this.#readdirEntries(
          await this.#ctx.fs.promises.readdir(fullpath, {
            withFileTypes: true,
          }),
          children,
        )
      } catch (er) {
        this.#readdirFail((er as NodeJS.ErrnoException).code)
        children.provisional = 0
      }
      this.#asyncReaddirInFlight = undefined
      resolve()
    }
    return this.#entries(children)
  }

  /**
   * synchronous {@link PathBase.readdir}
   */
  readdirSync(): PathBase[] {
    if (!this.canReaddir()) {
      return []
    }

    const children = this.children()
    if (this.calledReaddir()) {
      return this.#entries(children)
    }

    // else read the directory, fill up children
    // de-provisionalize any provisional children.
    const fullpath = this.fullpath()
    try {
      this.#readdirEntries(
        this.#ctx.fs.readdirSync(fullpath, { withFileTypes: true }),
        children,
      )
    } catch (er) {
      this.#readdirFail((er as NodeJS.ErrnoException).code)
      children.provisional = 0
    }
    return this.#entries(children)
  }

  /**
   * The same as {@link PathBase.readdirSync}, but returns a
   * {@link DirEntries} object.
   *
   * It does not make a Path object for each entry, so it is faster
   * when most of the entries only need a test of their name or type.
   */
  readdirLazySync(): DirEntries {
    const readable = this.canReaddir()
    const children = readable ? this.#children() : noChildren()
    if (readable && !this.calledReaddir()) {
      try {
        this.#readdirLazy(
          this.#ctx.fs.readdirSync(this.fullpath(), {
            withFileTypes: true,
          }),
          children,
        )
      } catch (er) {
        this.#readdirFail((er as NodeJS.ErrnoException).code)
        children.provisional = 0
      }
    }
    return this.#dirEntries(children)
  }

  canReaddir() {
    if (this.#type & ENOCHILD) return false
    const ifmt = IFMT & this.#type
    // ubq: not measured: ENOTDIR is always set with IFMT
    if (!(ifmt === UNKNOWN || ifmt === IFDIR || ifmt === IFLNK)) {
      return false
    }
    return true
  }

  shouldWalk(
    dirs?: Set<PathBase | undefined>,
    walkFilter?: (e: PathBase) => boolean,
  ): boolean {
    return (
      (this.#type & IFDIR) === IFDIR &&
      !(this.#type & ENOCHILD) &&
      !dirs?.has(this) &&
      (!walkFilter || walkFilter(this))
    )
  }

  /**
   * Return the Path object corresponding to path as resolved
   * by realpath(3).
   *
   * If the realpath call fails for any reason, `undefined` is returned.
   *
   * Result is cached, and thus may be outdated if the filesystem is mutated.
   * On success, returns a Path object.
   */
  async realpath(): Promise<PathBase | undefined> {
    if (this.#realpath) return this.#realpath
    if ((ENOREALPATH | ENOREADLINK | ENOENT) & this.#type) return undefined
    try {
      const rp = await this.#ctx.fs.promises.realpath(this.fullpath())
      return (this.#realpath = this.resolve(rp))
    } catch {
      this.#markENOREALPATH()
    }
  }

  /**
   * Synchronous {@link realpath}
   */
  realpathSync(): PathBase | undefined {
    if (this.#realpath) return this.#realpath
    if ((ENOREALPATH | ENOREADLINK | ENOENT) & this.#type) return undefined
    try {
      const rp = this.#ctx.fs.realpathSync(this.fullpath())
      return (this.#realpath = this.resolve(rp))
    } catch {
      this.#markENOREALPATH()
    }
  }

  /**
   * Internal method to mark this Path object as the scurry cwd,
   * called by {@link PathScurryBase#chdir}
   *
   * @internal
   */
  [setAsCwd](oldCwd: PathBase): void {
    if (oldCwd === this) return
    oldCwd.isCWD = false
    this.isCWD = true

    const changed = new Set<PathBase>([])
    let rp = []
    // p is a cursor that starts at this Path, not an alias for it.
    // oxlint-disable-next-line typescript/no-this-alias
    let p: PathBase = this
    while (p.parent) {
      changed.add(p)
      p.#relative = rp.join(this.sep)
      p.#relativePosix = rp.join('/')
      p = p.parent
      rp.push('..')
    }
    // now un-memoize parents of old cwd
    p = oldCwd
    while (p.parent && !changed.has(p)) {
      p.#relative = undefined
      p.#relativePosix = undefined
      p = p.parent
    }
  }
}

/**
 * The entries of a directory, from {@link PathBase.readdirLazySync} or
 * {@link PathBase.readdirLazyCB}.
 *
 * Entry `i` is any integer from 0 up to, but not including, `length`.
 * The object makes the Path object of an entry on the first call to
 * {@link DirEntries.path} for it. The other methods give the same
 * answer as the method of that name on the Path object, and do not
 * make it.
 */
export class DirEntries {
  /**
   * The directory that has the entries.
   */
  readonly dir: PathBase
  #children: Children
  #names: string[]
  #types: number[]
  #nocase: boolean
  // the last name that isNamed() got, and its normalized form
  #named?: string
  #matchNamed?: string

  /**
   * The count of entries in the directory.
   */
  readonly length: number

  /**
   * Do not create new DirEntries objects directly.
   *
   * @internal
   */
  constructor(dir: PathBase, children: Children, nocase: boolean) {
    this.dir = dir
    this.#children = children
    this.#names = children.names as string[]
    this.#types = children.types as number[]
    this.#nocase = nocase
    this.length = children.provisional
  }

  /**
   * The name of entry `i`.
   *
   * To test if the entry has a given name, use
   * {@link DirEntries.isNamed}.
   */
  name(i: number): string {
    return this.#names[i] as string
  }

  /**
   * The Path object of entry `i`.
   */
  path(i: number): PathBase {
    return this.#children[i] ?? this.dir[makeEntry](this.#children, i)
  }

  /**
   * The Path object of entry `i`, if it has one.
   */
  cached(i: number): PathBase | undefined {
    return this.#children[i]
  }

  /**
   * See {@link PathBase.isNamed}
   */
  isNamed(i: number, n: string): boolean {
    const p = this.#children[i]
    if (p) return p.isNamed(n)
    const name = this.#names[i] as string
    if (name === n) return true
    if (n !== this.#named) {
      this.#named = n
      this.#matchNamed = this.#nocase ? normalizeNocase(n) : normalize(n)
    }
    return (
      (this.#nocase ? normalizeNocase(name) : normalize(name)) ===
      this.#matchNamed
    )
  }

  /**
   * See {@link PathBase.isUnknown}
   */
  isUnknown(i: number): boolean {
    const p = this.#children[i]
    return p ? p.isUnknown() : this.#types[i] === UNKNOWN
  }

  /**
   * See {@link PathBase.isDirectory}
   */
  isDirectory(i: number): boolean {
    const p = this.#children[i]
    return p ? p.isDirectory() : this.#types[i] === IFDIR
  }

  /**
   * See {@link PathBase.isSymbolicLink}
   */
  isSymbolicLink(i: number): boolean {
    const p = this.#children[i]
    return p ? p.isSymbolicLink() : this.#types[i] === IFLNK
  }

  /**
   * See {@link PathBase.canReaddir}
   */
  canReaddir(i: number): boolean {
    const p = this.#children[i]
    if (p) return p.canReaddir()
    const t = this.#types[i]
    return t === IFDIR || t === IFLNK || t === UNKNOWN
  }
}

/**
 * Path class used on win32 systems
 *
 * Uses `'\\'` as the path separator for returned paths, either `'\\'` or `'/'`
 * as the path separator for parsing paths.
 */
export class PathWin32 extends PathBase {
  /**
   * Separator for generating path strings.
   */
  get sep(): '\\' {
    return '\\'
  }
  /**
   * Separator for parsing path strings.
   */
  get splitSep(): RegExp {
    return eitherSep
  }

  /**
   * @internal
   */
  newChild(name: string, type: number = UNKNOWN, fullpath?: string) {
    return new PathWin32(name, type, this, fullpath)
  }

  /** Resolve drive-relative paths before looking up the canonical root. */
  override resolve(path?: string): PathBase {
    if (path && driveRelative.test(path)) {
      path = this.sameRoot(path.slice(0, 2) + this.sep)
        ? '.' + this.sep + path.slice(2)
        : win32.resolve(this.fullpath(), path)
    }
    return super.resolve(path)
  }

  /**
   * @internal
   */
  getRootString(path: string): string {
    // a root starts with a separator, or a drive letter and a colon
    const c = path.charCodeAt(0)
    if (c !== 47 && c !== 92 && path.charCodeAt(1) !== 58) return ''
    return longUncRoot.exec(path)?.[0] ?? win32.parse(path).root
  }

  /**
   * @internal
   */
  getRoot(rootPath: string): PathBase {
    rootPath = uncToDrive(rootPath.toUpperCase())
    // a root with no drive or UNC host is the root of this path
    if (rootPath === this.root.name || /^[\\/]$/.test(rootPath)) {
      return this.root
    }
    // ok, not that one, check if it matches another we know about.
    // rootPath is already in the form that sameRoot() compares.
    const known = this.roots[rootPath]
    if (known) return known
    // otherwise, have to create a new one.
    return (this.roots[rootPath] = new PathScurryWin32(rootPath, {
      nocase: this.nocase,
      fs: this.fs,
    }).root)
  }

  /**
   * @internal
   */
  sameRoot(rootPath: string, compare: string = this.root.name): boolean {
    // windows can (rarely) have case-sensitive filesystem, but
    // UNC and drive letters are always case-insensitive, and canonically
    // represented uppercase.
    return uncToDrive(rootPath.toUpperCase()) === compare
  }
}

/**
 * Path class used on all posix systems.
 *
 * Uses `'/'` as the path separator.
 */
export class PathPosix extends PathBase {
  /**
   * separator for parsing path strings
   */
  get splitSep(): '/' {
    return '/'
  }
  /**
   * separator for generating path strings
   */
  get sep(): '/' {
    return '/'
  }

  /**
   * @internal
   */
  getRootString(path: string): string {
    return path.startsWith('/') ? '/' : ''
  }

  /**
   * @internal
   */
  getRoot(_rootPath: string): PathBase {
    return this.root
  }

  /**
   * @internal
   */
  newChild(name: string, type: number = UNKNOWN, fullpath?: string) {
    return new PathPosix(name, type, this, fullpath)
  }
}

/**
 * Options that may be provided to the PathScurry constructor
 */
export interface PathScurryOpts {
  /**
   * perform case-insensitive path matching. Default based on platform
   * subclass.
   */
  nocase?: boolean
  /**
   * Number of directories that always keep their list of child entries.
   * Up to twice this number can keep them. See {@link ChildrenCache}
   *
   * A higher value uses more memory. A lower value can reduce resolve()
   * and readdir() performance on large filesystems.
   *
   * Default `16384`.
   */
  childrenCacheSize?: number
  /**
   * An object that overrides the built-in functions from the fs and
   * fs/promises modules.
   *
   * See {@link FSOption}
   */
  fs?: FSOption
}

/**
 * The base class for all PathScurry classes, providing the interface for path
 * resolution and filesystem operations.
 *
 * Typically, you should *not* instantiate this class directly, but rather one
 * of the platform-specific classes, or the exported {@link PathScurry} which
 * defaults to the current platform.
 */
export abstract class PathScurryBase {
  /**
   * The root Path entry for the current working directory of this Scurry
   */
  root: PathBase
  /**
   * The string path for the root of this Scurry's current working directory
   */
  rootPath: string
  /**
   * A collection of all roots encountered, referenced by rootPath
   */
  roots: { [k: string]: PathBase }
  /**
   * The Path entry corresponding to this PathScurry's current working directory.
   */
  cwd: PathBase
  #resolveCache = new Map<string, string>()
  #resolvePosixCache = new Map<string, string>()
  #children: ChildrenCache
  /**
   * Perform path comparisons case-insensitively.
   *
   * Defaults true on Darwin and Windows systems, false elsewhere.
   */
  nocase: boolean

  /**
   * The path separator used for parsing paths
   *
   * `'/'` on Posix systems, either `'/'` or `'\\'` on Windows
   */
  abstract sep: string | RegExp

  #fs: FSValue

  /**
   * This class should not be instantiated directly.
   *
   * Use PathScurryWin32, PathScurryDarwin, PathScurryPosix, or PathScurry
   *
   * @internal
   */
  constructor(
    cwd: URL | string = process.cwd(),
    pathImpl: typeof win32 | typeof posix,
    sep: string | RegExp,
    {
      nocase,
      childrenCacheSize = 16 * 1024,
      fs = defaultFS,
    }: PathScurryOpts = {},
  ) {
    this.#fs = fsFromOption(fs)
    if (cwd instanceof URL || cwd.startsWith('file://')) {
      cwd = fileURLToPath(cwd)
    }
    // resolve and split root, and then add to the store.
    // Resolve the initial cwd with the platform path implementation.
    const cwdPath = pathImpl.resolve(cwd)
    this.roots = Object.create(null)
    this.rootPath = this.parseRootPath(cwdPath)
    this.#children = new ChildrenCache(childrenCacheSize)

    const split = cwdPath.substring(this.rootPath.length).split(sep)
    // resolve('/') leaves '', splits to [''], we don't want that.
    if (split.length === 1 && !split[0]) {
      split.pop()
    }
    // ubq: not measured: each subclass gives nocase
    if (nocase === undefined) {
      throw new TypeError(
        'must provide nocase setting to PathScurryBase ctor',
      )
    }
    this.nocase = nocase
    this.root = this.newRoot(this.#fs)
    this.roots[this.rootPath] = this.root
    let prev: PathBase = this.root
    let len = split.length - 1
    const joinSep = pathImpl.sep
    for (const part of split) {
      const l = len--
      prev = prev.child(part, {
        relative: new Array(l).fill('..').join(joinSep),
        relativePosix: new Array(l).fill('..').join('/'),
      })
    }
    this.cwd = prev
  }

  /**
   * Get the depth of a provided path, string, or the cwd
   */
  depth(path: Path | string = this.cwd): number {
    if (typeof path === 'string') {
      path = this.cwd.resolve(path)
    }
    return path.depth()
  }

  /**
   * Parse the root portion of a path string
   *
   * @internal
   */
  abstract parseRootPath(dir: string): string
  /**
   * create a new Path to use as root during construction.
   *
   * @internal
   */
  abstract newRoot(fs: FSValue): PathBase
  /**
   * Determine whether a given path string is absolute
   */
  abstract isAbsolute(p: string): boolean

  /**
   * Return the cache of child entries.  Exposed so subclasses can create
   * child Path objects in a platform-specific way.
   *
   * @internal
   */
  childrenCache() {
    return this.#children
  }

  /**
   * Resolve one or more path strings to a resolved string
   *
   * Same interface as require('path').resolve.
   *
   * Much faster than path.resolve() when called multiple times for the same
   * path, because the resolved Path objects are cached.  Much slower
   * otherwise.
   */
  resolve(...paths: string[]): string {
    // first figure out the minimum number of paths we have to test
    // we always start at cwd, but any absolutes will bump the start
    let r = ''
    for (let i = paths.length - 1; i >= 0; i--) {
      const p = paths[i]
      if (!p || p === '.') continue
      r = r ? `${p}/${r}` : p
      if (this.isAbsolute(p)) {
        break
      }
    }
    const cached = this.#resolveCache.get(r)
    if (cached !== undefined) {
      return cached
    }
    const result = this.cwd.resolve(r).fullpath()
    resolveCacheSet(this.#resolveCache, r, result)
    return result
  }

  /**
   * Resolve one or more path strings to a resolved string, returning
   * the posix path.  Identical to .resolve() on posix systems, but on
   * windows will return a forward-slash separated UNC path.
   *
   * Same interface as require('path').resolve.
   *
   * Much faster than path.resolve() when called multiple times for the same
   * path, because the resolved Path objects are cached.  Much slower
   * otherwise.
   */
  resolvePosix(...paths: string[]): string {
    // first figure out the minimum number of paths we have to test
    // we always start at cwd, but any absolutes will bump the start
    let r = ''
    for (let i = paths.length - 1; i >= 0; i--) {
      const p = paths[i]
      if (!p || p === '.') continue
      r = r ? `${p}/${r}` : p
      if (this.isAbsolute(p)) {
        break
      }
    }
    const cached = this.#resolvePosixCache.get(r)
    if (cached !== undefined) {
      return cached
    }
    const result = this.cwd.resolve(r).fullpathPosix()
    resolveCacheSet(this.#resolvePosixCache, r, result)
    return result
  }

  /**
   * find the relative path from the cwd to the supplied path string or entry
   */
  relative(entry: PathBase | string = this.cwd): string {
    if (typeof entry === 'string') {
      entry = this.cwd.resolve(entry)
    }
    return entry.relative()
  }

  /**
   * find the relative path from the cwd to the supplied path string or
   * entry, using / as the path delimiter, even on Windows.
   */
  relativePosix(entry: PathBase | string = this.cwd): string {
    if (typeof entry === 'string') {
      entry = this.cwd.resolve(entry)
    }
    return entry.relativePosix()
  }

  /**
   * Return the basename for the provided string or Path object
   */
  basename(entry: PathBase | string = this.cwd): string {
    if (typeof entry === 'string') {
      entry = this.cwd.resolve(entry)
    }
    return entry.name
  }

  /**
   * Return the dirname for the provided string or Path object
   */
  dirname(entry: PathBase | string = this.cwd): string {
    if (typeof entry === 'string') {
      entry = this.cwd.resolve(entry)
    }
    return (entry.parent || entry).fullpath()
  }

  /**
   * Return an array of known child entries.
   *
   * First argument may be either a string, or a Path object.
   *
   * If the Path cannot or does not contain any children, then an empty array
   * is returned.
   *
   * Results are cached, and thus may be out of date if the filesystem is
   * mutated.
   *
   * Unlike `fs.readdir()`, the `withFileTypes` option defaults to `true`. Set
   * `{ withFileTypes: false }` to return strings.
   */

  readdir(): Promise<PathBase[]>
  readdir(opts: { withFileTypes: true }): Promise<PathBase[]>
  readdir(opts: { withFileTypes: false }): Promise<string[]>
  readdir(opts: { withFileTypes: boolean }): Promise<PathBase[] | string[]>
  readdir(entry: PathBase | string): Promise<PathBase[]>
  readdir(
    entry: PathBase | string,
    opts: { withFileTypes: true },
  ): Promise<PathBase[]>
  readdir(
    entry: PathBase | string,
    opts: { withFileTypes: false },
  ): Promise<string[]>
  readdir(
    entry: PathBase | string,
    opts: { withFileTypes: boolean },
  ): Promise<PathBase[] | string[]>
  async readdir(
    entry: PathBase | string | { withFileTypes: boolean } = this.cwd,
    opts: { withFileTypes: boolean } = {
      withFileTypes: true,
    },
  ): Promise<PathBase[] | string[]> {
    if (typeof entry === 'string') {
      entry = this.cwd.resolve(entry)
    } else if (!(entry instanceof PathBase)) {
      opts = entry
      entry = this.cwd
    }
    const { withFileTypes } = opts
    if (!entry.canReaddir()) {
      return []
    } else {
      const p = await entry.readdir()
      return withFileTypes ? p : p.map(e => e.name)
    }
  }

  /**
   * synchronous {@link PathScurryBase.readdir}
   */
  readdirSync(): PathBase[]
  readdirSync(opts: { withFileTypes: true }): PathBase[]
  readdirSync(opts: { withFileTypes: false }): string[]
  readdirSync(opts: { withFileTypes: boolean }): PathBase[] | string[]
  readdirSync(entry: PathBase | string): PathBase[]
  readdirSync(
    entry: PathBase | string,
    opts: { withFileTypes: true },
  ): PathBase[]
  readdirSync(
    entry: PathBase | string,
    opts: { withFileTypes: false },
  ): string[]
  readdirSync(
    entry: PathBase | string,
    opts: { withFileTypes: boolean },
  ): PathBase[] | string[]
  readdirSync(
    entry: PathBase | string | { withFileTypes: boolean } = this.cwd,
    opts: { withFileTypes: boolean } = {
      withFileTypes: true,
    },
  ): PathBase[] | string[] {
    if (typeof entry === 'string') {
      entry = this.cwd.resolve(entry)
    } else if (!(entry instanceof PathBase)) {
      opts = entry
      entry = this.cwd
    }
    const { withFileTypes } = opts
    if (!entry.canReaddir()) {
      return []
    } else if (withFileTypes) {
      return entry.readdirSync()
    } else {
      return entry.readdirSync().map(e => e.name)
    }
  }

  /**
   * Call lstat() on the string or Path object, and update all known
   * information that can be determined.
   *
   * Note that unlike `fs.lstat()`, the returned value does not contain some
   * information, such as `mode`, `dev`, `nlink`, and `ino`.  If that
   * information is required, you will need to call `fs.lstat` yourself.
   *
   * If the Path refers to a nonexistent file, or if the lstat call fails for
   * any reason, `undefined` is returned.  Otherwise the updated Path object is
   * returned.
   *
   * Results are cached, and thus may be out of date if the filesystem is
   * mutated.
   */
  async lstat(
    entry: string | PathBase = this.cwd,
  ): Promise<PathBase | undefined> {
    if (typeof entry === 'string') {
      entry = this.cwd.resolve(entry)
    }
    return entry.lstat()
  }

  /**
   * synchronous {@link PathScurryBase.lstat}
   */
  lstatSync(entry: string | PathBase = this.cwd): PathBase | undefined {
    if (typeof entry === 'string') {
      entry = this.cwd.resolve(entry)
    }
    return entry.lstatSync()
  }

  /**
   * Return the Path object or string path corresponding to the target of a
   * symbolic link.
   *
   * If the path is not a symbolic link, or if the readlink call fails for any
   * reason, `undefined` is returned.
   *
   * Result is cached, and thus may be outdated if the filesystem is mutated.
   *
   * `{withFileTypes}` option defaults to `false`.
   *
   * On success, returns a Path object if `withFileTypes` option is true,
   * otherwise a string.
   */
  readlink(): Promise<string | undefined>
  readlink(opt: { withFileTypes: false }): Promise<string | undefined>
  readlink(opt: { withFileTypes: true }): Promise<PathBase | undefined>
  readlink(opt: {
    withFileTypes: boolean
  }): Promise<PathBase | string | undefined>
  readlink(
    entry: string | PathBase,
    opt?: { withFileTypes: false },
  ): Promise<string | undefined>
  readlink(
    entry: string | PathBase,
    opt: { withFileTypes: true },
  ): Promise<PathBase | undefined>
  readlink(
    entry: string | PathBase,
    opt: { withFileTypes: boolean },
  ): Promise<string | PathBase | undefined>
  async readlink(
    entry: string | PathBase | { withFileTypes: boolean } = this.cwd,
    { withFileTypes }: { withFileTypes: boolean } = {
      withFileTypes: false,
    },
  ): Promise<string | PathBase | undefined> {
    if (typeof entry === 'string') {
      entry = this.cwd.resolve(entry)
    } else if (!(entry instanceof PathBase)) {
      withFileTypes = entry.withFileTypes
      entry = this.cwd
    }
    const e = await entry.readlink()
    return withFileTypes ? e : e?.fullpath()
  }

  /**
   * synchronous {@link PathScurryBase.readlink}
   */
  readlinkSync(): string | undefined
  readlinkSync(opt: { withFileTypes: false }): string | undefined
  readlinkSync(opt: { withFileTypes: true }): PathBase | undefined
  readlinkSync(opt: {
    withFileTypes: boolean
  }): PathBase | string | undefined
  readlinkSync(
    entry: string | PathBase,
    opt?: { withFileTypes: false },
  ): string | undefined
  readlinkSync(
    entry: string | PathBase,
    opt: { withFileTypes: true },
  ): PathBase | undefined
  readlinkSync(
    entry: string | PathBase,
    opt: { withFileTypes: boolean },
  ): string | PathBase | undefined
  readlinkSync(
    entry: string | PathBase | { withFileTypes: boolean } = this.cwd,
    { withFileTypes }: { withFileTypes: boolean } = {
      withFileTypes: false,
    },
  ): string | PathBase | undefined {
    if (typeof entry === 'string') {
      entry = this.cwd.resolve(entry)
    } else if (!(entry instanceof PathBase)) {
      withFileTypes = entry.withFileTypes
      entry = this.cwd
    }
    const e = entry.readlinkSync()
    return withFileTypes ? e : e?.fullpath()
  }

  /**
   * Return the Path object or string path corresponding to path as resolved
   * by realpath(3).
   *
   * If the realpath call fails for any reason, `undefined` is returned.
   *
   * Result is cached, and thus may be outdated if the filesystem is mutated.
   *
   * `{withFileTypes}` option defaults to `false`.
   *
   * On success, returns a Path object if `withFileTypes` option is true,
   * otherwise a string.
   */
  realpath(): Promise<string | undefined>
  realpath(opt: { withFileTypes: false }): Promise<string | undefined>
  realpath(opt: { withFileTypes: true }): Promise<PathBase | undefined>
  realpath(opt: {
    withFileTypes: boolean
  }): Promise<PathBase | string | undefined>
  realpath(
    entry: string | PathBase,
    opt?: { withFileTypes: false },
  ): Promise<string | undefined>
  realpath(
    entry: string | PathBase,
    opt: { withFileTypes: true },
  ): Promise<PathBase | undefined>
  realpath(
    entry: string | PathBase,
    opt: { withFileTypes: boolean },
  ): Promise<string | PathBase | undefined>
  async realpath(
    entry: string | PathBase | { withFileTypes: boolean } = this.cwd,
    { withFileTypes }: { withFileTypes: boolean } = {
      withFileTypes: false,
    },
  ): Promise<string | PathBase | undefined> {
    if (typeof entry === 'string') {
      entry = this.cwd.resolve(entry)
    } else if (!(entry instanceof PathBase)) {
      withFileTypes = entry.withFileTypes
      entry = this.cwd
    }
    const e = await entry.realpath()
    return withFileTypes ? e : e?.fullpath()
  }

  realpathSync(): string | undefined
  realpathSync(opt: { withFileTypes: false }): string | undefined
  realpathSync(opt: { withFileTypes: true }): PathBase | undefined
  realpathSync(opt: {
    withFileTypes: boolean
  }): PathBase | string | undefined
  realpathSync(
    entry: string | PathBase,
    opt?: { withFileTypes: false },
  ): string | undefined
  realpathSync(
    entry: string | PathBase,
    opt: { withFileTypes: true },
  ): PathBase | undefined
  realpathSync(
    entry: string | PathBase,
    opt: { withFileTypes: boolean },
  ): string | PathBase | undefined
  realpathSync(
    entry: string | PathBase | { withFileTypes: boolean } = this.cwd,
    { withFileTypes }: { withFileTypes: boolean } = {
      withFileTypes: false,
    },
  ): string | PathBase | undefined {
    if (typeof entry === 'string') {
      entry = this.cwd.resolve(entry)
    } else if (!(entry instanceof PathBase)) {
      withFileTypes = entry.withFileTypes
      entry = this.cwd
    }
    const e = entry.realpathSync()
    return withFileTypes ? e : e?.fullpath()
  }

  /**
   * Asynchronously walk the directory tree, returning an array of
   * all path strings or Path objects found.
   *
   * Note that this will be extremely memory-hungry on large filesystems.
   * In such cases, it may be better to use the async iterator walk
   * implementation.
   */
  walk(): Promise<PathBase[]>
  walk(
    opts: WalkOptionsWithFileTypesTrue | WalkOptionsWithFileTypesUnset,
  ): Promise<PathBase[]>
  walk(opts: WalkOptionsWithFileTypesFalse): Promise<string[]>
  walk(opts: WalkOptions): Promise<string[] | PathBase[]>
  walk(entry: string | PathBase): Promise<PathBase[]>
  walk(
    entry: string | PathBase,
    opts: WalkOptionsWithFileTypesTrue | WalkOptionsWithFileTypesUnset,
  ): Promise<PathBase[]>
  walk(
    entry: string | PathBase,
    opts: WalkOptionsWithFileTypesFalse,
  ): Promise<string[]>
  walk(
    entry: string | PathBase,
    opts: WalkOptions,
  ): Promise<PathBase[] | string[]>
  async walk(
    entry: string | PathBase | WalkOptions = this.cwd,
    opts: WalkOptions = {},
  ): Promise<PathBase[] | string[]> {
    if (typeof entry === 'string') {
      entry = this.cwd.resolve(entry)
    } else if (!(entry instanceof PathBase)) {
      opts = entry
      entry = this.cwd
    }
    const {
      withFileTypes = true,
      follow = false,
      filter,
      walkFilter,
    } = opts
    const results: (string | PathBase)[] = []
    if (!filter || filter(entry)) {
      results.push(withFileTypes ? entry : entry.fullpath())
    }
    // a directory can only be found two times by way of a link
    const dirs = follow ? new Set<PathBase>() : undefined
    const walk = (
      dir: PathBase,
      cb: (er?: NodeJS.ErrnoException) => void,
    ) => {
      dirs?.add(dir)
      dir.readdirCB((er, entries) => {
        try {
          // ubq: not measured: readdirCB gives no error
          if (er) {
            return cb(er)
          }
          let len = entries.length
          if (!len) return cb()
          const next = (er?: NodeJS.ErrnoException) => {
            if (er) return cb(er)
            if (--len === 0) {
              cb()
            }
          }
          for (const e of entries) {
            if (!filter || filter(e)) {
              results.push(withFileTypes ? e : e.fullpath())
            }
            if (follow && e.isSymbolicLink()) {
              e.realpath()
                .then(r => (r?.isUnknown() ? r.lstat() : r))
                .then(r =>
                  r?.shouldWalk(dirs, walkFilter) ? walk(r, next) : next(),
                )
                .catch(next)
            } else {
              if (e.shouldWalk(dirs, walkFilter)) {
                walk(e, next)
              } else {
                next()
              }
            }
          }
        } catch (er) {
          cb(er as NodeJS.ErrnoException)
        }
      }, true) // zalgooooooo
    }

    const start = entry
    return new Promise<PathBase[] | string[]>((res, rej) => {
      walk(start, er => {
        if (er) return rej(er)
        res(results as PathBase[] | string[])
      })
    })
  }

  /**
   * Synchronously walk the directory tree, returning an array of
   * all path strings or Path objects found.
   *
   * Note that this will be extremely memory-hungry on large filesystems.
   * In such cases, it may be better to use the async iterator walk
   * implementation.
   */
  walkSync(): PathBase[]
  walkSync(
    opts: WalkOptionsWithFileTypesTrue | WalkOptionsWithFileTypesUnset,
  ): PathBase[]
  walkSync(opts: WalkOptionsWithFileTypesFalse): string[]
  walkSync(opts: WalkOptions): string[] | PathBase[]
  walkSync(entry: string | PathBase): PathBase[]
  walkSync(
    entry: string | PathBase,
    opts: WalkOptionsWithFileTypesUnset | WalkOptionsWithFileTypesTrue,
  ): PathBase[]
  walkSync(
    entry: string | PathBase,
    opts: WalkOptionsWithFileTypesFalse,
  ): string[]
  walkSync(
    entry: string | PathBase,
    opts: WalkOptions,
  ): PathBase[] | string[]
  walkSync(
    entry: string | PathBase | WalkOptions = this.cwd,
    opts: WalkOptions = {},
  ): PathBase[] | string[] {
    if (typeof entry === 'string') {
      entry = this.cwd.resolve(entry)
    } else if (!(entry instanceof PathBase)) {
      opts = entry
      entry = this.cwd
    }
    const {
      withFileTypes = true,
      follow = false,
      filter,
      walkFilter,
    } = opts
    const results: (string | PathBase)[] = []
    if (!filter || filter(entry)) {
      results.push(withFileTypes ? entry : entry.fullpath())
    }
    // a directory can only be found two times by way of a link
    const dirs = follow ? new Set<PathBase>([entry]) : undefined
    const queue = [entry]
    for (const dir of queue) {
      const entries = dir.readdirSync()
      for (const e of entries) {
        if (!filter || filter(e)) {
          results.push(withFileTypes ? e : e.fullpath())
        }
        let r: PathBase | undefined = e
        if (e.isSymbolicLink()) {
          if (!(follow && (r = e.realpathSync()))) continue
          if (r.isUnknown()) r.lstatSync()
        }
        if (r.shouldWalk(dirs, walkFilter)) {
          dirs?.add(r)
          queue.push(r)
        }
      }
    }
    return results as string[] | PathBase[]
  }

  /**
   * Support for `for await`
   *
   * Alias for {@link PathScurryBase.iterate}
   */
  [Symbol.asyncIterator]() {
    return this.iterate()
  }

  /**
   * Async iterator form of {@link PathScurryBase.walk}
   *
   * The walk starts on the first call to `next()`. It reads directories
   * ahead of the consumer, and waits when it holds
   * {@link ITERATE_BUFFER} entries that the consumer has not taken yet.
   */
  iterate(): AsyncIterableIterator<PathBase>
  iterate(
    opts: WalkOptionsWithFileTypesTrue | WalkOptionsWithFileTypesUnset,
  ): AsyncIterableIterator<PathBase>
  iterate(
    opts: WalkOptionsWithFileTypesFalse,
  ): AsyncIterableIterator<string>
  iterate(opts: WalkOptions): AsyncIterableIterator<string | PathBase>
  iterate(entry: string | PathBase): AsyncIterableIterator<PathBase>
  iterate(
    entry: string | PathBase,
    opts: WalkOptionsWithFileTypesTrue | WalkOptionsWithFileTypesUnset,
  ): AsyncIterableIterator<PathBase>
  iterate(
    entry: string | PathBase,
    opts: WalkOptionsWithFileTypesFalse,
  ): AsyncIterableIterator<string>
  iterate(
    entry: string | PathBase,
    opts: WalkOptions,
  ): AsyncIterableIterator<PathBase | string>
  iterate(
    entry?: string | PathBase | WalkOptions,
    opts?: WalkOptions,
  ): AsyncIterableIterator<PathBase | string> {
    return this.#asyncWalk(entry, opts, false) as AsyncIterableIterator<
      PathBase | string
    >
  }

  /**
   * The same walk as {@link PathScurryBase.iterate}, but each step gives
   * an array of all the entries that are ready, instead of one entry.
   *
   * This is much faster than `iterate()` when most of the tree is in the
   * cache, because it makes one promise for each array instead of one
   * for each entry.
   *
   * The arrays are never empty. An array can hold the entries of more
   * than one directory.
   */
  iterateBatches(): AsyncIterableIterator<PathBase[]>
  iterateBatches(
    opts: WalkOptionsWithFileTypesTrue | WalkOptionsWithFileTypesUnset,
  ): AsyncIterableIterator<PathBase[]>
  iterateBatches(
    opts: WalkOptionsWithFileTypesFalse,
  ): AsyncIterableIterator<string[]>
  iterateBatches(
    opts: WalkOptions,
  ): AsyncIterableIterator<string[] | PathBase[]>
  iterateBatches(
    entry: string | PathBase,
  ): AsyncIterableIterator<PathBase[]>
  iterateBatches(
    entry: string | PathBase,
    opts: WalkOptionsWithFileTypesTrue | WalkOptionsWithFileTypesUnset,
  ): AsyncIterableIterator<PathBase[]>
  iterateBatches(
    entry: string | PathBase,
    opts: WalkOptionsWithFileTypesFalse,
  ): AsyncIterableIterator<string[]>
  iterateBatches(
    entry: string | PathBase,
    opts: WalkOptions,
  ): AsyncIterableIterator<PathBase[] | string[]>
  iterateBatches(
    entry?: string | PathBase | WalkOptions,
    opts?: WalkOptions,
  ): AsyncIterableIterator<PathBase[] | string[]> {
    return this.#asyncWalk(entry, opts, true) as AsyncIterableIterator<
      PathBase[] | string[]
    >
  }

  // the walk for iterate() and iterateBatches()
  #asyncWalk(
    entry: string | PathBase | WalkOptions = this.cwd,
    opts: WalkOptions = {},
    batches: boolean,
  ): AsyncIterableIterator<PathBase | string | (PathBase | string)[]> {
    if (typeof entry === 'string') {
      entry = this.cwd.resolve(entry)
    } else if (!(entry instanceof PathBase)) {
      opts = entry
      entry = this.cwd
    }
    const {
      withFileTypes = true,
      follow = false,
      filter,
      walkFilter,
    } = opts

    type Result = IteratorResult<
      PathBase | string | (PathBase | string)[],
      undefined
    >
    const DONE: Result = { value: undefined, done: true }
    // entries found, but not taken yet, start at buffer[taken]
    let buffer: (PathBase | string)[] = []
    let taken = 0
    // directories to read start at queue[queued]
    const queue: PathBase[] = [entry]
    let queued = 0
    // a directory can only be found two times by way of a link
    const dirs = follow ? new Set<PathBase>(queue) : undefined
    // count of readdir calls in flight
    let reading = 0
    let pumping = false
    let ended = false
    let failure: { er: unknown } | undefined
    // next() calls that wait for an entry
    const waiting: {
      resolve: (r: Result) => void
      reject: (er: unknown) => void
    }[] = []

    const take = (): Result => {
      if (batches) {
        const value = buffer
        buffer = []
        return { value, done: false }
      }
      const value = buffer[taken++] as PathBase | string
      if (taken === buffer.length) {
        buffer = []
        taken = 0
      } else if (taken >= ITERATE_BUFFER && taken * 2 >= buffer.length) {
        buffer = buffer.slice(taken)
        taken = 0
      }
      return { value, done: false }
    }

    const end = () => {
      ended = true
      for (const w of waiting.splice(0)) {
        if (failure) {
          w.reject(failure.er)
          failure = undefined
        } else {
          w.resolve(DONE)
        }
      }
    }

    const fail = (er: unknown) => {
      failure = { er }
      buffer = []
      taken = 0
      end()
    }

    const add = (e: PathBase) => {
      if (!filter || filter(e)) {
        buffer.push(withFileTypes ? e : e.fullpath())
      }
    }

    const onEntries = (entries: PathBase[]) => {
      if (ended) return
      try {
        for (const e of entries) {
          add(e)
          let r: PathBase | undefined = e
          if (e.isSymbolicLink()) {
            // only traverse symlinks when following, never just because
            // the realpath happens to be cached from some prior call.
            if (!(follow && (r = e.realpathCached()))) continue
          }
          if (r.shouldWalk(dirs, walkFilter)) {
            dirs?.add(r)
            queue.push(r)
          }
        }
      } catch (er) {
        return fail(er)
      }
      reading--
      pump()
    }

    const onReaddir = (_: unknown, entries: PathBase[]) => {
      if (follow) {
        const realpaths: Promise<unknown>[] = []
        for (const e of entries) {
          if (e.isSymbolicLink()) {
            realpaths.push(
              e.realpath().then(r => (r?.isUnknown() ? r.lstat() : r)),
            )
          }
        }
        if (realpaths.length) {
          void Promise.all(realpaths).then(() => onEntries(entries))
          return
        }
      }
      onEntries(entries)
    }

    // Give entries to the next() calls that wait for them, and read
    // directories until the buffer is full. A cached readdirCB() calls
    // back before it returns, and that call to pump() does nothing,
    // because this loop is still in progress.
    const pump = () => {
      if (pumping) return
      pumping = true
      while (!ended) {
        while (waiting.length && taken < buffer.length) {
          waiting.shift()?.resolve(take())
        }
        const dir = queue[queued]
        if (!dir || buffer.length - taken >= ITERATE_BUFFER) break
        queued++
        reading++
        dir.readdirCB(onReaddir, true)
      }
      pumping = false
      if (
        !ended &&
        reading === 0 &&
        queued === queue.length &&
        taken === buffer.length
      ) {
        end()
      }
    }

    add(entry)

    return {
      next() {
        if (failure) {
          const { er } = failure
          failure = undefined
          return Promise.reject(er)
        }
        if (taken < buffer.length) {
          const result = take()
          pump()
          return Promise.resolve(result)
        }
        if (ended) return Promise.resolve(DONE)
        return new Promise<Result>((resolve, reject) => {
          waiting.push({ resolve, reject })
          pump()
        })
      },
      return() {
        buffer = []
        taken = 0
        end()
        return Promise.resolve(DONE)
      },
      [Symbol.asyncIterator]() {
        return this
      },
    }
  }

  /**
   * Iterating over a PathScurry performs a synchronous walk.
   *
   * Alias for {@link PathScurryBase.iterateSync}
   */
  [Symbol.iterator]() {
    return this.iterateSync()
  }

  iterateSync(): IterableIterator<PathBase>
  iterateSync(
    opts: WalkOptionsWithFileTypesTrue | WalkOptionsWithFileTypesUnset,
  ): IterableIterator<PathBase>
  iterateSync(
    opts: WalkOptionsWithFileTypesFalse,
  ): IterableIterator<string>
  iterateSync(opts: WalkOptions): IterableIterator<string | PathBase>
  iterateSync(entry: string | PathBase): IterableIterator<PathBase>
  iterateSync(
    entry: string | PathBase,
    opts: WalkOptionsWithFileTypesTrue | WalkOptionsWithFileTypesUnset,
  ): IterableIterator<PathBase>
  iterateSync(
    entry: string | PathBase,
    opts: WalkOptionsWithFileTypesFalse,
  ): IterableIterator<string>
  iterateSync(
    entry: string | PathBase,
    opts: WalkOptions,
  ): IterableIterator<PathBase | string>
  iterateSync(
    entry: string | PathBase | WalkOptions = this.cwd,
    opts: WalkOptions = {},
  ): IterableIterator<PathBase | string> {
    if (typeof entry === 'string') {
      entry = this.cwd.resolve(entry)
    } else if (!(entry instanceof PathBase)) {
      opts = entry
      entry = this.cwd
    }
    const {
      withFileTypes = true,
      follow = false,
      filter,
      walkFilter,
    } = opts
    const start = entry
    // a directory can only be found two times by way of a link
    const dirs = follow ? new Set<PathBase>([start]) : undefined
    // directories to read start at queue[queued]
    const queue = [start]
    let queued = 0
    // the entries of the directory in progress start at entries[i]
    let entries: PathBase[] = []
    let i = 0
    let started = false

    return {
      next() {
        if (!started) {
          started = true
          if (!filter || filter(start)) {
            return {
              value: withFileTypes ? start : start.fullpath(),
              done: false,
            }
          }
        }
        while (true) {
          while (i === entries.length) {
            const dir = queue[queued]
            if (!dir) return { value: undefined, done: true }
            queued++
            entries = dir.readdirSync()
            i = 0
          }
          const e = entries[i++] as PathBase
          let r: PathBase | undefined = e
          if (e.isSymbolicLink()) {
            r = follow ? e.realpathSync() : undefined
            if (r?.isUnknown()) r.lstatSync()
          }
          if (r?.shouldWalk(dirs, walkFilter)) {
            dirs?.add(r)
            queue.push(r)
          }
          if (!filter || filter(e)) {
            return { value: withFileTypes ? e : e.fullpath(), done: false }
          }
        }
      },
      [Symbol.iterator]() {
        return this
      },
    }
  }

  chdir(path: string | Path = this.cwd) {
    const oldCwd = this.cwd
    this.cwd = typeof path === 'string' ? this.cwd.resolve(path) : path
    // resolve() caches are keyed on relative path strings, so they are
    // only valid for the cwd that was in effect when they were filled.
    this.#resolveCache.clear()
    this.#resolvePosixCache.clear()
    this.cwd[setAsCwd](oldCwd)
  }
}

/**
 * Options provided to all walk methods.
 */
export interface WalkOptions {
  /**
   * Return results as {@link PathBase} objects rather than strings.
   * When set to false, results are fully resolved paths, as returned by
   * {@link PathBase.fullpath}.
   * @default true
   */
  withFileTypes?: boolean

  /**
   *  Attempt to read directory entries from symbolic links. Otherwise, only
   *  actual directories are traversed. Regardless of this setting, a given
   *  target path will only ever be walked once, meaning that a symbolic link
   *  to a previously traversed directory will never be followed.
   *
   *  Setting this imposes a slight performance penalty, because `readlink`
   *  must be called on all symbolic links encountered, in order to avoid
   *  infinite cycles.
   * @default false
   */
  follow?: boolean

  /**
   * Only return entries where the provided function returns true.
   *
   * This will not prevent directories from being traversed, even if they do
   * not pass the filter, though it will prevent directories themselves from
   * being included in the result set.  See {@link walkFilter}
   *
   * Asynchronous functions are not supported here.
   *
   * By default, if no filter is provided, all entries and traversed
   * directories are included.
   */
  filter?: (entry: PathBase) => boolean

  /**
   * Only traverse directories (and in the case of {@link follow} being set to
   * true, symbolic links to directories) if the provided function returns
   * true.
   *
   * This will not prevent directories from being included in the result set,
   * even if they do not pass the supplied filter function.  See {@link filter}
   * to do that.
   *
   * Asynchronous functions are not supported here.
   */
  walkFilter?: (entry: PathBase) => boolean
}

export type WalkOptionsWithFileTypesUnset = WalkOptions & {
  withFileTypes?: undefined
}
export type WalkOptionsWithFileTypesTrue = WalkOptions & {
  withFileTypes: true
}
export type WalkOptionsWithFileTypesFalse = WalkOptions & {
  withFileTypes: false
}

/**
 * Windows implementation of {@link PathScurryBase}
 *
 * Defaults to case insensitve, uses `'\\'` to generate path strings.  Uses
 * {@link PathWin32} for Path objects.
 */
export class PathScurryWin32 extends PathScurryBase {
  /**
   * separator for generating path strings
   */
  sep = '\\' as const

  constructor(
    cwd: URL | string = process.cwd(),
    opts: PathScurryOpts = {},
  ) {
    const { nocase = true } = opts
    // use the same root as resolve() does for these paths
    if (typeof cwd === 'string' && !cwd.startsWith('file://')) {
      cwd = cwd.replace(longDrivePrefix, '').replace(longUncPrefix, '\\')
    }
    super(cwd, win32, '\\', { ...opts, nocase })
    this.nocase = nocase
  }

  /** Drive-relative arguments need Windows resolution before they can be joined. */
  override resolve(...paths: string[]): string {
    return paths.some(path => driveRelative.test(path))
      ? super.resolve(win32.resolve(this.cwd.fullpath(), ...paths))
      : super.resolve(...paths)
  }

  override resolvePosix(...paths: string[]): string {
    return paths.some(path => driveRelative.test(path))
      ? super.resolvePosix(win32.resolve(this.cwd.fullpath(), ...paths))
      : super.resolvePosix(...paths)
  }

  /**
   * @internal
   */
  parseRootPath(dir: string): string {
    // if the path starts with a single separator, it's not a UNC, and we'll
    // just get separator as the root, and driveFromUNC will return \
    // In that case, mount \ on the root from the cwd.
    // A device root like \.\pipe or \?\Volume{...} has no trailing
    // separator in the parse result, but roots are joined to their
    // children without adding one, so it must end with a separator
    // like drive and UNC roots do.
    const root = win32.parse(dir).root.toUpperCase()
    return root.endsWith('\\') ? root : root + '\\'
  }

  /**
   * @internal
   */
  newRoot(fs: FSValue) {
    return new PathWin32(this.rootPath, IFDIR, {
      roots: this.roots,
      nocase: this.nocase,
      children: this.childrenCache(),
      fs,
    })
  }

  /**
   * Return true if the provided path string is an absolute path
   */
  isAbsolute(p: string): boolean {
    return (
      p.startsWith('/') || p.startsWith('\\') || /^[a-z]:(\/|\\)/i.test(p)
    )
  }
}

/**
 * {@link PathScurryBase} implementation for all posix systems other than Darwin.
 *
 * Defaults to case-sensitive matching, uses `'/'` to generate path strings.
 *
 * Uses {@link PathPosix} for Path objects.
 */
export class PathScurryPosix extends PathScurryBase {
  /**
   * separator for generating path strings
   */
  sep = '/' as const
  constructor(
    cwd: URL | string = process.cwd(),
    opts: PathScurryOpts = {},
  ) {
    const { nocase = false } = opts
    super(cwd, posix, '/', { ...opts, nocase })
    this.nocase = nocase
  }

  /**
   * @internal
   */
  parseRootPath(_dir: string): string {
    return '/'
  }

  /**
   * @internal
   */
  newRoot(fs: FSValue) {
    return new PathPosix(this.rootPath, IFDIR, {
      roots: this.roots,
      nocase: this.nocase,
      children: this.childrenCache(),
      fs,
    })
  }

  /**
   * Return true if the provided path string is an absolute path
   */
  isAbsolute(p: string): boolean {
    return p.startsWith('/')
  }
}

/**
 * {@link PathScurryBase} implementation for Darwin (macOS) systems.
 *
 * Defaults to case-insensitive matching, uses `'/'` for generating path
 * strings.
 *
 * Uses {@link PathPosix} for Path objects.
 */
export class PathScurryDarwin extends PathScurryPosix {
  constructor(
    cwd: URL | string = process.cwd(),
    opts: PathScurryOpts = {},
  ) {
    const { nocase = true } = opts
    super(cwd, { ...opts, nocase })
  }
}

/**
 * Default {@link PathBase} implementation for the current platform.
 *
 * {@link PathWin32} on Windows systems, {@link PathPosix} on all others.
 */
export const Path = process.platform === 'win32' ? PathWin32 : PathPosix
export type Path = PathBase | InstanceType<typeof Path>

/**
 * Default {@link PathScurryBase} implementation for the current platform.
 *
 * {@link PathScurryWin32} on Windows systems, {@link PathScurryDarwin} on
 * Darwin (macOS) systems, {@link PathScurryPosix} on all others.
 */
export const PathScurry:
  | typeof PathScurryWin32
  | typeof PathScurryDarwin
  | typeof PathScurryPosix =
  process.platform === 'win32'
    ? PathScurryWin32
    : process.platform === 'darwin'
      ? PathScurryDarwin
      : PathScurryPosix
export type PathScurry = PathScurryBase | InstanceType<typeof PathScurry>
