"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerNativeBackend = registerNativeBackend;
exports.getNativeParser = getNativeParser;
exports.getNativeBackendLoadError = getNativeBackendLoadError;
exports.clearNativeBackendCaches = clearNativeBackendCaches;
// Bundlers follow literal and template literal require() paths into the optional native packages.
const nativeBackendPaths = {
    tsgo: './native/backends/tsgo',
    tsrs: './native/backends/tsrs',
};
let backend;
let backendName;
let loadError;
function registerNativeBackend(name, registered) {
    backend = registered;
    backendName = name;
    loadError = undefined;
}
function getNativeParser(name) {
    if (backendName && backendName !== name) {
        throw new Error(`The experimental ${name} backend can't run in the same process as the experimental ${backendName} backend.`);
    }
    if (!backendName) {
        backendName = name;
        try {
            // eslint-disable-next-line @typescript-eslint/no-require-imports
            require(nativeBackendPaths[name]);
        }
        catch (error) {
            backend = undefined;
            loadError = error;
        }
    }
    return backend?.parse;
}
function getNativeBackendLoadError() {
    return loadError;
}
function clearNativeBackendCaches() {
    backend?.clearProjectService();
}
//# sourceMappingURL=nativeParserRegistry.js.map