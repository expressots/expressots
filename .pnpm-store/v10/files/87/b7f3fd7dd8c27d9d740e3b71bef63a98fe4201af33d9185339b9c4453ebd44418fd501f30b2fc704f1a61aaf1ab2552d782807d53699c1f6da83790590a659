"use strict";
// src/utils.ts
const isPromise = (value) => {
	return !!(value && typeof value.then === "function" && typeof value.catch === "function" && value.toString() === "[object Promise]");
};
const isAsyncFunction = (value) => {
	return !!(value && typeof value === "function" && value.constructor?.name === "AsyncFunction");
};
exports.isAsyncFunction = isAsyncFunction;
exports.isPromise = isPromise;

//# sourceMappingURL=utils.cjs.map