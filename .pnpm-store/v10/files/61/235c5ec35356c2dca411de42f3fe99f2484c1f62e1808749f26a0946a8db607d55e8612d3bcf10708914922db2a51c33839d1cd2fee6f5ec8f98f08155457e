"use strict";
require("./enums/ExpressLayerType.cjs");
require("./enums/AttributeNames.cjs");
const require_utils = require("./utils.cjs");
const require_version = require("./version.cjs");
const require_internal_types = require("./internal-types.cjs");
let _opentelemetry_core = require("@opentelemetry/core");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
// src/instrumentation.ts
/** @knipignore */
/** Express instrumentation for OpenTelemetry */
var ExpressInstrumentation = class extends _opentelemetry_instrumentation.InstrumentationBase {
	constructor(config = {}) {
		super(require_version.PACKAGE_NAME, require_version.PACKAGE_VERSION, config);
	}
	init() {
		return [new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition("express", [">=4.0.0 <6"], (moduleExports) => {
			const isExpressWithRouterPrototype = typeof moduleExports?.Router?.prototype?.route === "function";
			const routerProto = isExpressWithRouterPrototype ? moduleExports.Router.prototype : moduleExports.Router;
			if ((0, _opentelemetry_instrumentation.isWrapped)(routerProto.route)) this._unwrap(routerProto, "route");
			this._wrap(routerProto, "route", this._getRoutePatch());
			if ((0, _opentelemetry_instrumentation.isWrapped)(routerProto.use)) this._unwrap(routerProto, "use");
			this._wrap(routerProto, "use", this._getRouterUsePatch());
			if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports.application.use)) this._unwrap(moduleExports.application, "use");
			this._wrap(moduleExports.application, "use", this._getAppUsePatch(isExpressWithRouterPrototype));
			return moduleExports;
		}, (moduleExports) => {
			if (moduleExports === void 0) return;
			const routerProto = typeof moduleExports?.Router?.prototype?.route === "function" ? moduleExports.Router.prototype : moduleExports.Router;
			this._unwrap(routerProto, "route");
			this._unwrap(routerProto, "use");
			this._unwrap(moduleExports.application, "use");
		})];
	}
	/**
	* Get the patch for Router.route function
	*/
	_getRoutePatch() {
		const instrumentation = this;
		return function(original) {
			return function route_trace(...args) {
				const route = original.apply(this, args);
				const layer = this.stack[this.stack.length - 1];
				instrumentation._applyPatch(layer, require_utils.getLayerPath(args));
				return route;
			};
		};
	}
	/**
	* Get the patch for Router.use function
	*/
	_getRouterUsePatch() {
		const instrumentation = this;
		return function(original) {
			return function use(...args) {
				const route = original.apply(this, args);
				const layer = this.stack[this.stack.length - 1];
				instrumentation._applyPatch(layer, require_utils.getLayerPath(args));
				return route;
			};
		};
	}
	/**
	* Get the patch for Application.use function
	*/
	_getAppUsePatch(isExpressWithRouterPrototype) {
		const instrumentation = this;
		return function(original) {
			return function use(...args) {
				const router = isExpressWithRouterPrototype ? this.router : this._router;
				const route = original.apply(this, args);
				if (router) {
					const layer = router.stack[router.stack.length - 1];
					instrumentation._applyPatch(layer, require_utils.getLayerPath(args));
				}
				return route;
			};
		};
	}
	/** Patch each express layer to create span and propagate context */
	_applyPatch(layer, layerPath) {
		const instrumentation = this;
		if (layer[require_internal_types.kLayerPatched] === true) return;
		layer[require_internal_types.kLayerPatched] = true;
		this._wrap(layer, "handle", (original) => {
			if (original.length === 4) return original;
			const patched = function(req, res) {
				const { isLayerPathStored } = require_utils.storeLayerPath(req, layerPath);
				const constructedRoute = require_utils.getConstructedRoute(req);
				const actualMatchedRoute = require_utils.getActualMatchedRoute(req);
				const attributes = { [_opentelemetry_semantic_conventions.ATTR_HTTP_ROUTE]: actualMatchedRoute };
				const metadata = require_utils.getLayerMetadata(constructedRoute, layer, layerPath);
				const type = metadata.attributes["express.type"];
				const rpcMetadata = (0, _opentelemetry_core.getRPCMetadata)(_opentelemetry_api.context.active());
				if (rpcMetadata?.type === _opentelemetry_core.RPCType.HTTP) rpcMetadata.route = actualMatchedRoute;
				if (require_utils.isLayerIgnored(metadata.name, type, instrumentation.getConfig())) {
					if (type !== "router" && isLayerPathStored) req[require_internal_types._LAYERS_STORE_PROPERTY].pop();
					return original.apply(this, arguments);
				}
				if (_opentelemetry_api.trace.getSpan(_opentelemetry_api.context.active()) === void 0) return original.apply(this, arguments);
				const spanName = instrumentation._getSpanName({
					request: req,
					layerType: type,
					route: constructedRoute
				}, metadata.name);
				const span = instrumentation.tracer.startSpan(spanName, { attributes: Object.assign(attributes, metadata.attributes) });
				const parentContext = _opentelemetry_api.context.active();
				let currentContext = _opentelemetry_api.trace.setSpan(parentContext, span);
				const { requestHook } = instrumentation.getConfig();
				if (requestHook) (0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => requestHook(span, {
					request: req,
					layerType: type,
					route: constructedRoute
				}), (e) => {
					if (e) _opentelemetry_api.diag.error("express instrumentation: request hook failed", e);
				}, true);
				let spanHasEnded = false;
				if (metadata.attributes["express.type"] === "router") {
					span.end();
					spanHasEnded = true;
					currentContext = parentContext;
				}
				const onResponseEnded = () => {
					if (spanHasEnded === false) {
						spanHasEnded = true;
						span.end();
					}
				};
				let callbackIdx = -1;
				for (let i = 0; i < arguments.length; i++) if (typeof arguments[i] === "function") {
					callbackIdx = i;
					break;
				}
				if (callbackIdx >= 0) {
					const callback = arguments[callbackIdx];
					arguments[callbackIdx] = function() {
						const maybeError = arguments[0];
						const isError = ![
							void 0,
							null,
							"route",
							"router"
						].includes(maybeError);
						if (!spanHasEnded && isError) {
							const [error, message] = require_utils.asErrorAndMessage(maybeError);
							span.recordException(error);
							span.setStatus({
								code: _opentelemetry_api.SpanStatusCode.ERROR,
								message
							});
						}
						if (spanHasEnded === false) {
							spanHasEnded = true;
							req.res?.removeListener("close", onResponseEnded);
							span.end();
						}
						if (!(req.route && isError) && isLayerPathStored) req[require_internal_types._LAYERS_STORE_PROPERTY].pop();
						const activeContext = _opentelemetry_api.context.active();
						const parentSpan = _opentelemetry_api.trace.getSpan(parentContext);
						const nextContext = parentSpan ? _opentelemetry_api.trace.setSpan(activeContext, parentSpan) : activeContext;
						return _opentelemetry_api.context.with(nextContext, () => callback.apply(this, arguments));
					};
				}
				try {
					return _opentelemetry_api.context.with(currentContext, () => original.apply(this, arguments));
				} catch (anyError) {
					const [error, message] = require_utils.asErrorAndMessage(anyError);
					span.recordException(error);
					span.setStatus({
						code: _opentelemetry_api.SpanStatusCode.ERROR,
						message
					});
					throw anyError;
				} finally {
					/**
					* At this point if the callback wasn't called, that means either the
					* layer is asynchronous (so it will call the callback later on) or that
					* the layer directly ends the http response, so we'll hook into the "close"
					* event to handle the later case.
					*/
					if (!spanHasEnded) res.once("close", onResponseEnded);
				}
			};
			for (const key in original) Object.defineProperty(patched, key, {
				get() {
					return original[key];
				},
				set(value) {
					original[key] = value;
				}
			});
			return patched;
		});
	}
	_getSpanName(info, defaultName) {
		const { spanNameHook } = this.getConfig();
		if (!(spanNameHook instanceof Function)) return defaultName;
		try {
			return spanNameHook(info, defaultName) ?? defaultName;
		} catch (err) {
			_opentelemetry_api.diag.error("express instrumentation: error calling span name rewrite hook", err);
			return defaultName;
		}
	}
};
exports.ExpressInstrumentation = ExpressInstrumentation;

//# sourceMappingURL=instrumentation.cjs.map