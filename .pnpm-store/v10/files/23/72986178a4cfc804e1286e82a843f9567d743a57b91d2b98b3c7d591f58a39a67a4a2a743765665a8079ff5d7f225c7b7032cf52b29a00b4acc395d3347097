"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.specifierNameMatches = specifierNameMatches;
const patternMatches_1 = require("./patternMatches");
function specifierNameMatches(type, names) {
    const symbol = type.aliasSymbol ?? type.getSymbol();
    const candidateNames = symbol
        ? [symbol.escapedName, type.intrinsicName]
        : [type.intrinsicName];
    return candidateNames.some(name => name != null && (0, patternMatches_1.patternMatches)(names, name));
}
//# sourceMappingURL=specifierNameMatches.js.map