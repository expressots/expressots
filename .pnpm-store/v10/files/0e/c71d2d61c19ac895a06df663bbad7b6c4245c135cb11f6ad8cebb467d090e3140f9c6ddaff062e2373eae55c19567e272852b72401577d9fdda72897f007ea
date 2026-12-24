"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.selectNativeModules = selectNativeModules;
exports.getNativeModules = getNativeModules;
exports.getNativeBackendName = getNativeBackendName;
let selected;
function selectNativeModules(name, modules) {
    selected = { modules, name };
}
function getSelected() {
    if (!selected) {
        throw new Error('No experimental native backend was selected before its modules were used.');
    }
    return selected;
}
function getNativeModules() {
    return getSelected().modules;
}
function getNativeBackendName() {
    return getSelected().name;
}
//# sourceMappingURL=nativeModules.js.map