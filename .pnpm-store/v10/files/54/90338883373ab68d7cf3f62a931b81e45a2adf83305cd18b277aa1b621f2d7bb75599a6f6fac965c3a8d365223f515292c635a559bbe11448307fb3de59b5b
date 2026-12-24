// src/utils.ts
const isInternal = (fn, constants) => {
	if (fn.name === "handle" && fn.toString() === constants?.handleFunctionBody) return true;
	if (fn.name === "router" && fn.toString() === constants?.routeFunctionBody) return true;
	return false;
};
const renameHttpSpan = (span, method, route) => {
	if (typeof method === "string" && typeof route === "string" && span?.name?.startsWith("HTTP ")) span.updateName(`${method.toUpperCase()} ${route}`);
};
export { isInternal, renameHttpSpan };

//# sourceMappingURL=utils.mjs.map