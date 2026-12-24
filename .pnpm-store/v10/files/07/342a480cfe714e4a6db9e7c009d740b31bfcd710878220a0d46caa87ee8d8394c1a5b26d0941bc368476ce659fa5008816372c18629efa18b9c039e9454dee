"use strict";
const require_runtime = require("./_virtual/_rolldown/runtime.cjs");
require("./types.cjs");
const require_version = require("./version.cjs");
const require_utils = require("./utils.cjs");
const require_internal_types = require("./internal-types.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
_opentelemetry_api = require_runtime.__toESM(_opentelemetry_api);
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
let _opentelemetry_core = require("@opentelemetry/core");
// src/instrumentation.ts
/** @knipignore */
/** Koa instrumentation for OpenTelemetry */
var KoaInstrumentation = class extends _opentelemetry_instrumentation.InstrumentationBase {
	constructor(config = {}) {
		super(require_version.PACKAGE_NAME, require_version.PACKAGE_VERSION, config);
	}
	init() {
		return new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition("koa", [">=2.0.0 <4"], (module) => {
			const moduleExports = module[Symbol.toStringTag] === "Module" ? module.default : module;
			if (moduleExports == null) return moduleExports;
			if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports.prototype.use)) this._unwrap(moduleExports.prototype, "use");
			this._wrap(moduleExports.prototype, "use", this._getKoaUsePatch.bind(this));
			return module;
		}, (module) => {
			const moduleExports = module[Symbol.toStringTag] === "Module" ? module.default : module;
			if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports.prototype.use)) this._unwrap(moduleExports.prototype, "use");
		});
	}
	/**
	* Patches the Koa.use function in order to instrument each original
	* middleware layer which is introduced
	* @param {KoaMiddleware} middleware - the original middleware function
	*/
	_getKoaUsePatch(original) {
		const plugin = this;
		return function use(middlewareFunction) {
			let patchedFunction;
			if (middlewareFunction.router) patchedFunction = plugin._patchRouterDispatch(middlewareFunction);
			else patchedFunction = plugin._patchLayer(middlewareFunction, false);
			return original.apply(this, [patchedFunction]);
		};
	}
	/**
	* Patches the dispatch function used by @koa/router. This function
	* goes through each routed middleware and adds instrumentation via a call
	* to the @function _patchLayer function.
	* @param {KoaMiddleware} dispatchLayer - the original dispatch function which dispatches
	* routed middleware
	*/
	_patchRouterDispatch(dispatchLayer) {
		_opentelemetry_api.diag.debug("Patching @koa/router dispatch");
		const routesStack = dispatchLayer.router?.stack ?? [];
		for (const pathLayer of routesStack) {
			const path = pathLayer.path;
			const pathStack = pathLayer.stack;
			for (let j = 0; j < pathStack.length; j++) {
				const routedMiddleware = pathStack[j];
				pathStack[j] = this._patchLayer(routedMiddleware, true, path);
			}
		}
		return dispatchLayer;
	}
	/**
	* Patches each individual @param middlewareLayer function in order to create the
	* span and propagate context. It does not create spans when there is no parent span.
	* @param {KoaMiddleware} middlewareLayer - the original middleware function.
	* @param {boolean} isRouter - tracks whether the original middleware function
	* was dispatched by the router originally
	* @param {string?} layerPath - if present, provides additional data from the
	* router about the routed path which the middleware is attached to
	*/
	_patchLayer(middlewareLayer, isRouter, layerPath) {
		const layerType = isRouter ? "router" : "middleware";
		if (middlewareLayer[require_internal_types.kLayerPatched] === true || require_utils.isLayerIgnored(layerType, this.getConfig())) return middlewareLayer;
		if (middlewareLayer.constructor.name === "GeneratorFunction" || middlewareLayer.constructor.name === "AsyncGeneratorFunction") {
			_opentelemetry_api.diag.debug("ignoring generator-based Koa middleware layer");
			return middlewareLayer;
		}
		middlewareLayer[require_internal_types.kLayerPatched] = true;
		_opentelemetry_api.diag.debug("patching Koa middleware layer");
		return async (context, next) => {
			if (_opentelemetry_api.trace.getSpan(_opentelemetry_api.context.active()) === void 0) return middlewareLayer(context, next);
			const metadata = require_utils.getMiddlewareMetadata(context, middlewareLayer, isRouter, layerPath);
			const span = this.tracer.startSpan(metadata.name, { attributes: metadata.attributes });
			const rpcMetadata = (0, _opentelemetry_core.getRPCMetadata)(_opentelemetry_api.context.active());
			if (rpcMetadata?.type === _opentelemetry_core.RPCType.HTTP && context._matchedRoute) rpcMetadata.route = context._matchedRoute.toString();
			const { requestHook } = this.getConfig();
			if (requestHook) (0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => requestHook(span, {
				context,
				middlewareLayer,
				layerType
			}), (e) => {
				if (e) _opentelemetry_api.diag.error("koa instrumentation: request hook failed", e);
			}, true);
			const newContext = _opentelemetry_api.trace.setSpan(_opentelemetry_api.context.active(), span);
			return _opentelemetry_api.context.with(newContext, async () => {
				try {
					return await middlewareLayer(context, next);
				} catch (err) {
					span.recordException(err);
					throw err;
				} finally {
					span.end();
				}
			});
		};
	}
};
exports.KoaInstrumentation = KoaInstrumentation;

//# sourceMappingURL=instrumentation.cjs.map