"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.isNotTokenOfTypeWithConditions = exports.isNodeOfTypes = exports.isNodeOfType = void 0;
exports.isNodeOfTypeWithConditions = isNodeOfTypeWithConditions;
exports.isTokenOfTypeWithConditions = isTokenOfTypeWithConditions;
const isNodeOfType = (nodeType) => (node) => node?.type === nodeType;
exports.isNodeOfType = isNodeOfType;
const isNodeOfTypes = (nodeTypes) => (node) => !!node && nodeTypes.includes(node.type);
exports.isNodeOfTypes = isNodeOfTypes;
function isNodeOfTypeWithConditions(nodeType, conditions) {
    const entries = Object.entries(conditions);
    return (node) => node?.type === nodeType &&
        entries.every(([key, value]) => node[key] === value);
}
function isTokenOfTypeWithConditions(tokenType, conditions) {
    const entries = Object.entries(conditions);
    return (token) => token?.type === tokenType &&
        entries.every(([key, value]) => token[key] === value);
}
const isNotTokenOfTypeWithConditions = (tokenType, conditions) => (token) => !isTokenOfTypeWithConditions(tokenType, conditions)(token);
exports.isNotTokenOfTypeWithConditions = isNotTokenOfTypeWithConditions;
//# sourceMappingURL=helpers.js.map