"use strict";
const require_internal_types = require("./internal-types.cjs");
require("./enums/AttributeNames.cjs");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
// src/utils.ts
function getPluginName(plugin) {
	if (plugin.name) return plugin.name;
	else return plugin.pkg.name;
}
const isLifecycleExtType = (variableToCheck) => {
	return typeof variableToCheck === "string" && require_internal_types.HapiLifecycleMethodNames.has(variableToCheck);
};
const isLifecycleExtEventObj = (variableToCheck) => {
	const event = variableToCheck?.type;
	return event !== void 0 && isLifecycleExtType(event);
};
const isDirectExtInput = (variableToCheck) => {
	return Array.isArray(variableToCheck) && variableToCheck.length <= 3 && isLifecycleExtType(variableToCheck[0]) && typeof variableToCheck[1] === "function";
};
const isPatchableExtMethod = (variableToCheck) => {
	return !Array.isArray(variableToCheck);
};
const getRouteMetadata = (route, pluginName) => {
	const attributes = { [_opentelemetry_semantic_conventions.ATTR_HTTP_ROUTE]: route.path };
	attributes[_opentelemetry_semantic_conventions.ATTR_HTTP_REQUEST_METHOD] = route.method;
	let name;
	if (pluginName) {
		attributes["hapi.type"] = require_internal_types.HapiLayerType.PLUGIN;
		attributes["hapi.plugin.name"] = pluginName;
		name = `${pluginName}: route - ${route.path}`;
	} else {
		attributes["hapi.type"] = require_internal_types.HapiLayerType.ROUTER;
		name = `route - ${route.path}`;
	}
	return {
		attributes,
		name
	};
};
const getExtMetadata = (extPoint, pluginName, methodName) => {
	let baseName = `ext - ${extPoint}`;
	if (methodName && methodName !== "method") baseName = `ext - ${extPoint} - ${methodName}`;
	if (pluginName) return {
		attributes: {
			["server.ext.type"]: extPoint,
			["hapi.type"]: require_internal_types.HapiLayerType.EXT,
			["hapi.plugin.name"]: pluginName
		},
		name: `${pluginName}: ${baseName}`
	};
	return {
		attributes: {
			["server.ext.type"]: extPoint,
			["hapi.type"]: require_internal_types.HapiLayerType.EXT
		},
		name: baseName
	};
};
const getPluginFromInput = (pluginObj) => {
	if ("plugin" in pluginObj) {
		if ("plugin" in pluginObj.plugin) return pluginObj.plugin.plugin;
		return pluginObj.plugin;
	}
	return pluginObj;
};
exports.getExtMetadata = getExtMetadata;
exports.getPluginFromInput = getPluginFromInput;
exports.getPluginName = getPluginName;
exports.getRouteMetadata = getRouteMetadata;
exports.isDirectExtInput = isDirectExtInput;
exports.isLifecycleExtEventObj = isLifecycleExtEventObj;
exports.isLifecycleExtType = isLifecycleExtType;
exports.isPatchableExtMethod = isPatchableExtMethod;

//# sourceMappingURL=utils.cjs.map