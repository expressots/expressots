"use strict";
const require_internal_types = require("./internal-types.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
// src/utils.ts
const addNewStackLayer = (request) => {
	if (Array.isArray(request[require_internal_types._LAYERS_STORE_PROPERTY]) === false) Object.defineProperty(request, require_internal_types._LAYERS_STORE_PROPERTY, {
		enumerable: false,
		value: []
	});
	request[require_internal_types._LAYERS_STORE_PROPERTY].push("/");
	const stackLength = request[require_internal_types._LAYERS_STORE_PROPERTY].length;
	return () => {
		if (stackLength === request[require_internal_types._LAYERS_STORE_PROPERTY].length) request[require_internal_types._LAYERS_STORE_PROPERTY].pop();
		else _opentelemetry_api.diag.warn("Connect: Trying to pop the stack multiple time");
	};
};
const replaceCurrentStackRoute = (request, newRoute) => {
	if (newRoute) request[require_internal_types._LAYERS_STORE_PROPERTY].splice(-1, 1, newRoute);
};
const generateRoute = (request) => {
	return request[require_internal_types._LAYERS_STORE_PROPERTY].reduce((acc, sub) => acc.replace(/\/+$/, "") + sub);
};
exports.addNewStackLayer = addNewStackLayer;
exports.generateRoute = generateRoute;
exports.replaceCurrentStackRoute = replaceCurrentStackRoute;

//# sourceMappingURL=utils.cjs.map