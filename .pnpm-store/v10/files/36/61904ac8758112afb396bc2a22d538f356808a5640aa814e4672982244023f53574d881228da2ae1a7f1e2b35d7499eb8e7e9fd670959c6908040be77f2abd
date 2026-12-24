"use strict";
require("./types.cjs");
require("./enums/AttributeNames.cjs");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
// src/utils.ts
const getMiddlewareMetadata = (context, layer, isRouter, layerPath) => {
	if (isRouter) return {
		attributes: {
			["koa.name"]: layerPath?.toString(),
			["koa.type"]: "router",
			[_opentelemetry_semantic_conventions.ATTR_HTTP_ROUTE]: layerPath?.toString()
		},
		name: context._matchedRouteName || `router - ${layerPath}`
	};
	else {
		const middlewareName = layer.name || "anonymous";
		return {
			attributes: {
				["koa.name"]: middlewareName,
				["koa.type"]: "middleware"
			},
			name: `middleware - ${middlewareName}`
		};
	}
};
/**
* Check whether the given request is ignored by configuration
* @param [list] List of ignore patterns
* @param [onException] callback for doing something when an exception has
*     occurred
*/
const isLayerIgnored = (type, config) => {
	return !!(Array.isArray(config?.ignoreLayersType) && config?.ignoreLayersType?.includes(type));
};
exports.getMiddlewareMetadata = getMiddlewareMetadata;
exports.isLayerIgnored = isLayerIgnored;

//# sourceMappingURL=utils.cjs.map