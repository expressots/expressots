"use strict";
// src/internal-types.ts
const HapiComponentName = "@hapi/hapi";
/**
* This symbol is used to mark a Hapi route handler or server extension handler as
* already patched, since its possible to use these handlers multiple times
* i.e. when allowing multiple versions of one plugin, or when registering a plugin
* multiple times on different servers.
*/
const handlerPatched = Symbol("hapi-handler-patched");
const HapiLayerType = {
	ROUTER: "router",
	PLUGIN: "plugin",
	EXT: "server.ext"
};
const HapiLifecycleMethodNames = /* @__PURE__ */ new Set([
	"onPreAuth",
	"onCredentials",
	"onPostAuth",
	"onPreHandler",
	"onPostHandler",
	"onPreResponse",
	"onRequest"
]);
exports.HapiComponentName = HapiComponentName;
exports.HapiLayerType = HapiLayerType;
exports.HapiLifecycleMethodNames = HapiLifecycleMethodNames;
exports.handlerPatched = handlerPatched;

//# sourceMappingURL=internal-types.cjs.map