"use strict";
require("./enums/ExpressLayerType.cjs");
require("./enums/AttributeNames.cjs");
const require_internal_types = require("./internal-types.cjs");
// src/utils.ts
/**
* Store layers path in the request to be able to construct route later
* @param request The request where
* @param [value] the value to push into the array
*/
const storeLayerPath = (request, value) => {
	if (Array.isArray(request["__ot_middlewares"]) === false) Object.defineProperty(request, require_internal_types._LAYERS_STORE_PROPERTY, {
		enumerable: false,
		value: []
	});
	if (value === void 0) return { isLayerPathStored: false };
	request[require_internal_types._LAYERS_STORE_PROPERTY].push(value);
	return { isLayerPathStored: true };
};
/**
* Recursively search the router path from layer stack
* @param path The path to reconstruct
* @param layer The layer to reconstruct from
* @returns The reconstructed path
*/
const getRouterPath = (path, layer) => {
	const stackLayer = layer.handle?.stack?.[0];
	if (stackLayer?.route?.path) return `${path}${stackLayer.route.path}`;
	if (stackLayer?.handle?.stack) return getRouterPath(path, stackLayer);
	return path;
};
/**
* Parse express layer context to retrieve a name and attributes.
* @param route The route of the layer
* @param layer Express layer
* @param [layerPath] if present, the path on which the layer has been mounted
*/
const getLayerMetadata = (route, layer, layerPath) => {
	if (layer.name === "router") {
		const maybeRouterPath = getRouterPath("", layer);
		const extractedRouterPath = maybeRouterPath ? maybeRouterPath : layerPath || route || "/";
		return {
			attributes: {
				["express.name"]: extractedRouterPath,
				["express.type"]: "router"
			},
			name: `router - ${extractedRouterPath}`
		};
	} else if (layer.name === "bound dispatch" || layer.name === "handle") return {
		attributes: {
			["express.name"]: (route || layerPath) ?? "request handler",
			["express.type"]: "request_handler"
		},
		name: `request handler${layer.path ? ` - ${route || layerPath}` : ""}`
	};
	else return {
		attributes: {
			["express.name"]: layer.name,
			["express.type"]: "middleware"
		},
		name: `middleware - ${layer.name}`
	};
};
/**
* Check whether the given obj match pattern
* @param constant e.g URL of request
* @param obj obj to inspect
* @param pattern Match pattern
*/
const satisfiesPattern = (constant, pattern) => {
	if (typeof pattern === "string") return pattern === constant;
	else if (pattern instanceof RegExp) return pattern.test(constant);
	else if (typeof pattern === "function") return pattern(constant);
	else throw new TypeError("Pattern is in unsupported datatype");
};
/**
* Check whether the given request is ignored by configuration
* It will not re-throw exceptions from `list` provided by the client
* @param constant e.g URL of request
* @param [list] List of ignore patterns
* @param [onException] callback for doing something when an exception has
*     occurred
*/
const isLayerIgnored = (name, type, config) => {
	if (Array.isArray(config?.ignoreLayersType) && config?.ignoreLayersType?.includes(type)) return true;
	if (Array.isArray(config?.ignoreLayers) === false) return false;
	try {
		for (const pattern of config.ignoreLayers) if (satisfiesPattern(name, pattern)) return true;
	} catch (e) {}
	return false;
};
/**
* Converts a user-provided error value into an error and error message pair
*
* @param error - User-provided error value
* @returns Both an Error or string representation of the value and an error message
*/
const asErrorAndMessage = (error) => error instanceof Error ? [error, error.message] : [String(error), String(error)];
/**
* Extracts the layer path from the route arguments
*
* @param args - Arguments of the route
* @returns The layer path
*/
const getLayerPath = (args) => {
	const firstArg = args[0];
	if (Array.isArray(firstArg)) return firstArg.map((arg) => extractLayerPathSegment(arg) || "").join(",");
	return extractLayerPathSegment(firstArg);
};
const extractLayerPathSegment = (arg) => {
	if (typeof arg === "string") return arg;
	if (arg instanceof RegExp || typeof arg === "number") return arg.toString();
};
function getConstructedRoute(req) {
	const meaningfulPaths = (Array.isArray(req["__ot_middlewares"]) ? req[require_internal_types._LAYERS_STORE_PROPERTY] : []).filter((path) => path !== "/" && path !== "/*" && !/^\/\{[*][^}]*\}$/.test(path));
	if (meaningfulPaths.length === 1 && meaningfulPaths[0] === "*") return "*";
	return meaningfulPaths.join("").replace(/\/{2,}/g, "/");
}
/**
* Extracts the actual matched route from Express request for OpenTelemetry instrumentation.
* Returns the route that should be used as the http.route attribute.
*
* @param req - The Express request object with layers store
* @param layersStoreProperty - The property name where layer paths are stored
* @returns The matched route string or undefined if no valid route is found
*/
function getActualMatchedRoute(req) {
	const layersStore = Array.isArray(req["__ot_middlewares"]) ? req[require_internal_types._LAYERS_STORE_PROPERTY] : [];
	if (layersStore.length === 0) return;
	if (layersStore.every((path) => path === "/")) return req.originalUrl === "/" ? "/" : void 0;
	const constructedRoute = getConstructedRoute(req);
	if (constructedRoute === "*") return constructedRoute;
	if (constructedRoute.includes("/") && (constructedRoute.includes(",") || constructedRoute.includes("\\") || constructedRoute.includes("*") || constructedRoute.includes("["))) return constructedRoute;
	const normalizedRoute = constructedRoute.startsWith("/") ? constructedRoute : `/${constructedRoute}`;
	return normalizedRoute.length > 0 && (req.originalUrl === normalizedRoute || req.originalUrl.startsWith(normalizedRoute) || isRoutePattern(normalizedRoute)) ? normalizedRoute : void 0;
}
/**
* Checks if a route contains parameter patterns (e.g., :id, :userId)
* which are valid even if they don't exactly match the original URL
*/
function isRoutePattern(route) {
	return route.includes(":") || route.includes("*");
}
exports.asErrorAndMessage = asErrorAndMessage;
exports.getActualMatchedRoute = getActualMatchedRoute;
exports.getConstructedRoute = getConstructedRoute;
exports.getLayerMetadata = getLayerMetadata;
exports.getLayerPath = getLayerPath;
exports.getRouterPath = getRouterPath;
exports.isLayerIgnored = isLayerIgnored;
exports.storeLayerPath = storeLayerPath;

//# sourceMappingURL=utils.cjs.map