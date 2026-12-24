"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.checkNativeVersion = checkNativeVersion;
const semver_1 = __importDefault(require("semver"));
const SUPPORTED_VERSIONS = '>=7.1.0-dev.20261009.1 || >=7.1.0-beta <7.1.0-dev';
function checkNativeVersion(backend, packageName, packageJson) {
    // tsrs numbers its releases independently of the TypeScript version it ports.
    // This reads the field rather than checking `backend` because tsrs can also be
    // installed as an alias of @typescript/native, which selects the tsgo backend.
    const typescriptVersion = packageJson.tsrs?.typescriptVersion ?? packageJson.version;
    if (semver_1.default.satisfies(typescriptVersion, SUPPORTED_VERSIONS, {
        includePrerelease: true,
    })) {
        return;
    }
    const found = typescriptVersion === packageJson.version
        ? packageJson.version
        : `${packageJson.version} (TypeScript ${typescriptVersion})`;
    throw new Error(`${packageName} ${found} is not supported; the experimental ${backend} backend needs TypeScript ${SUPPORTED_VERSIONS}.`);
}
//# sourceMappingURL=checkNativeVersion.js.map