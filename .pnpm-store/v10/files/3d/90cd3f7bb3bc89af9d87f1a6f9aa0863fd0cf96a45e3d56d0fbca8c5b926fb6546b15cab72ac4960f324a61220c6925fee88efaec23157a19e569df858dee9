"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.reuseDeclarationFiles = reuseDeclarationFiles;
let previousDeclarationFiles = new Map();
/**
 * Lets a new project service reuse the declaration files that the previous one
 * already parsed, instead of parsing them again.
 *
 * Files are kept for one service only, not built up across services.
 */
function reuseDeclarationFiles(_service, jsDocParsingMode) {
    const service = _service;
    if (!service.getDocument || !service.setDocument) {
        return;
    }
    const originalGetDocument = service.getDocument.bind(service);
    const originalSetDocument = service.setDocument.bind(service);
    const reusable = previousDeclarationFiles;
    const declarationFiles = new Map();
    previousDeclarationFiles = declarationFiles;
    const toCacheKey = (key, path) => `${jsDocParsingMode}|${key}|${path}`;
    service.getDocument = (key, path) => {
        const cachedSourceFile = originalGetDocument(key, path);
        if (cachedSourceFile) {
            return cachedSourceFile;
        }
        const cacheKey = toCacheKey(key, path);
        const reusedSourceFile = reusable.get(cacheKey);
        if (!reusedSourceFile ||
            reusedSourceFile.fileName !== service.getScriptInfoForPath(path)?.fileName) {
            return undefined;
        }
        // TypeScript won't call setDocument for a reused file, so keep it for the next service here.
        declarationFiles.set(cacheKey, reusedSourceFile);
        return reusedSourceFile;
    };
    service.setDocument = (key, path, sourceFile) => {
        originalSetDocument(key, path, sourceFile);
        if (sourceFile.isDeclarationFile) {
            declarationFiles.set(toCacheKey(key, path), sourceFile);
        }
    };
}
//# sourceMappingURL=reuseDeclarationFiles.js.map