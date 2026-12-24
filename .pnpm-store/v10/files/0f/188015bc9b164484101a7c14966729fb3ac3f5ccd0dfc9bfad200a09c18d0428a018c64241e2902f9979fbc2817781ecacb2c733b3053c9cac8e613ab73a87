"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.throwOnUnsupportedMembers = throwOnUnsupportedMembers;
const nativeModules_1 = require("./nativeModules");
function throwOnUnsupportedMembers(label, unsupported, implementation) {
    for (const property of unsupported) {
        Object.defineProperty(implementation, property, {
            get() {
                throw new Error(`${label}#${property} is not available on the ${(0, nativeModules_1.getNativeBackendName)()} API.`);
            },
        });
    }
    return implementation;
}
//# sourceMappingURL=throwOnUnsupportedMembers.js.map