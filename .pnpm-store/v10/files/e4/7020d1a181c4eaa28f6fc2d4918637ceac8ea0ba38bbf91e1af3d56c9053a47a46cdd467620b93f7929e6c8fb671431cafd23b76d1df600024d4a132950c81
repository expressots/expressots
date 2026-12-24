"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.typeDeclaredInPackageDeclarationFile = typeDeclaredInPackageDeclarationFile;
const node_path_1 = __importDefault(require("node:path"));
const tsutils = __importStar(require("ts-api-utils"));
const ts = __importStar(require("typescript"));
const patternMatches_1 = require("./patternMatches");
function findParentModuleDeclaration(node) {
    switch (node.kind) {
        case ts.SyntaxKind.ModuleDeclaration:
            // "namespace x {...}" and "global {...}" should be ignored here
            if (node.flags &
                (ts.NodeFlags.Namespace | ts.NodeFlags.GlobalAugmentation)) {
                break;
            }
            return ts.isStringLiteral(node.name)
                ? node
                : undefined;
        case ts.SyntaxKind.SourceFile:
            return undefined;
    }
    return findParentModuleDeclaration(node.parent);
}
function typeDeclaredInDeclareModule(packageName, declarations) {
    return declarations.some(declaration => {
        const moduleName = findParentModuleDeclaration(declaration)?.name.text;
        return moduleName != null && (0, patternMatches_1.patternMatches)(packageName, moduleName);
    });
}
function typeExportedFromDeclareModule(packageName, symbol, program) {
    // TODO: match regexes too, using `checker.getAmbientModules()`.
    // tsgo added it only in >= 7.1.1-rc.
    if (!symbol || typeof packageName !== 'string') {
        return false;
    }
    const checker = program.getTypeChecker();
    const moduleSymbol = checker.resolveName(`"${packageName}"`, undefined, ts.SymbolFlags.ValueModule, false);
    if (!moduleSymbol) {
        return false;
    }
    return checker.getExportsOfModule(moduleSymbol).some(exportedSymbol => {
        const resolvedSymbol = tsutils.isSymbolFlagSet(exportedSymbol, ts.SymbolFlags.Alias)
            ? checker.getAliasedSymbol(exportedSymbol)
            : exportedSymbol;
        return resolvedSymbol === symbol;
    });
}
/**
 * Whether `packagePath` is `packageName` itself or something inside it, comparing
 * whole path components: `semver` covers `semver` and `semver/classes/semver.d.ts`,
 * but not `semver-compare` or `my-semver`.
 */
function pathIsInPackage(packagePath, packageName) {
    return (packagePath === packageName || packagePath.startsWith(`${packageName}/`));
}
function typeDeclaredInDeclarationFile(packageName, declarationFiles, program) {
    return declarationFiles.some(declaration => {
        if (!program.isSourceFileFromExternalLibrary(declaration)) {
            return false;
        }
        // A package id name is a path within the package, such as
        // `typescript/lib/typescript.d.ts` or `@types/semver/classes/semver.d.ts`.
        const packageIdName = program.sourceFileToPackageName.get(declaration.path) ??
            resolvePackageIdName(declaration.fileName);
        if (packageIdName == null) {
            return false;
        }
        if (typeof packageName !== 'string') {
            return getPackageNamesFromPath(packageIdName).some(name => (0, patternMatches_1.patternMatches)(packageName, name));
        }
        // Handle scoped packages: if the name starts with @, remove it and replace / with __
        const typesPackageName = packageName.replace(/^@([^/]+)\//, '$1__');
        return (pathIsInPackage(packageIdName, packageName) ||
            pathIsInPackage(packageIdName.replace(/^@types\//, ''), typesPackageName));
    });
}
/**
 * TypeScript's `sourceFileToPackageName` doesn't include (1) files in linked
 * packages (e.g., workspace packages) that are reached through relative
 * imports, rather than by package name, or (2) any files of packages without
 * `version` in their `package.json`.
 *
 * So we're looking for the nearest `package.json` that has a `name` field,
 * starting from the directory of the declaration file, and using that as the
 * package name.
 */
function resolvePackageIdName(fileName) {
    const packageRoot = findPackageRoot(node_path_1.default.dirname(fileName));
    if (!packageRoot) {
        return undefined;
    }
    const fileRelativeToPackage = fileName.slice(packageRoot.directory.length);
    return `${packageRoot.name}${fileRelativeToPackage}`;
}
const packageRoots = new Map();
function findPackageRoot(directory) {
    if (!packageRoots.has(directory)) {
        const parentDir = node_path_1.default.dirname(directory);
        const packageName = getPackageName(directory);
        const packageRoot = packageName
            ? { directory, name: packageName }
            : parentDir === directory
                ? undefined
                : findPackageRoot(parentDir);
        packageRoots.set(directory, packageRoot);
    }
    return packageRoots.get(directory);
}
function getPackageName(directory) {
    const result = ts.readConfigFile(node_path_1.default.join(directory, 'package.json'), ts.sys.readFile);
    const config = result.config;
    return typeof config?.name === 'string' ? config.name : undefined;
}
/**
 * Gets the name of the package a file is in, so a regex can be tested against it.
 * For an `@types` package, also gets the name of the package it adds types for.
 *
 * - `semver/classes/semver.d.ts` → `semver`
 * - `@types/babel__code-frame/index.d.ts` → `@types/babel__code-frame`, `@babel/code-frame`
 */
function getPackageNamesFromPath(packageIdName) {
    const [scopeOrName, name] = packageIdName.split('/');
    const packageName = scopeOrName.startsWith('@')
        ? `${scopeOrName}/${name}`
        : scopeOrName;
    if (!packageName.startsWith('@types/')) {
        return [packageName];
    }
    const typedPackageName = packageName
        .slice('@types/'.length)
        .replace(/^([^/]+)__/, '@$1/');
    return [packageName, typedPackageName];
}
function typeDeclaredInPackageDeclarationFile(packageName, symbol, declarations, declarationFiles, program) {
    packageName = (0, patternMatches_1.parsePattern)(packageName);
    return (typeDeclaredInDeclareModule(packageName, declarations) ||
        typeDeclaredInDeclarationFile(packageName, declarationFiles, program) ||
        typeExportedFromDeclareModule(packageName, symbol, program));
}
//# sourceMappingURL=typeDeclaredInPackageDeclarationFile.js.map