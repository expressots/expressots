import "./enums/ExpressLayerType.mjs";
import "./enums/AttributeNames.mjs";
import { asErrorAndMessage, getActualMatchedRoute, getConstructedRoute, getLayerMetadata, getLayerPath, isLayerIgnored, storeLayerPath } from "./utils.mjs";
import { PACKAGE_NAME, PACKAGE_VERSION } from "./version.mjs";
import { _LAYERS_STORE_PROPERTY, kLayerPatched } from "./internal-types.mjs";
import { RPCType, getRPCMetadata } from "@opentelemetry/core";
import { SpanStatusCode, context, diag, trace } from "@opentelemetry/api";
import { InstrumentationBase, InstrumentationNodeModuleDefinition, isWrapped, safeExecuteInTheMiddle } from "@opentelemetry/instrumentation";
import { ATTR_HTTP_ROUTE } from "@opentelemetry/semantic-conventions";
// src/instrumentation.ts
/** @knipignore */
/** Express instrumentation for OpenTelemetry */
var ExpressInstrumentation = class extends InstrumentationBase {
	constructor(config = {}) {
		super(PACKAGE_NAME, PACKAGE_VERSION, config);
	}
	init() {
		return [new InstrumentationNodeModuleDefinition("express", [">=4.0.0 <6"], (moduleExports) => {
			const isExpressWithRouterPrototype = typeof moduleExports?.Router?.prototype?.route === "function";
			const routerProto = isExpressWithRouterPrototype ? moduleExports.Router.prototype : moduleExports.Router;
			if (isWrapped(routerProto.route)) this._unwrap(routerProto, "route");
			this._wrap(routerProto, "route", this._getRoutePatch());
			if (isWrapped(routerProto.use)) this._unwrap(routerProto, "use");
			this._wrap(routerProto, "use", this._getRouterUsePatch());
			if (isWrapped(moduleExports.application.use)) this._unwrap(moduleExports.application, "use");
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
				instrumentation._applyPatch(layer, getLayerPath(args));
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
				instrumentation._applyPatch(layer, getLayerPath(args));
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
					instrumentation._applyPatch(layer, getLayerPath(args));
				}
				return route;
			};
		};
	}
	/** Patch each express layer to create span and propagate context */
	_applyPatch(layer, layerPath) {
		const instrumentation = this;
		if (layer[kLayerPatched] === true) return;
		layer[kLayerPatched] = true;
		this._wrap(layer, "handle", (original) => {
			if (original.length === 4) return original;
			const patched = function(req, res) {
				const { isLayerPathStored } = storeLayerPath(req, layerPath);
				const constructedRoute = getConstructedRoute(req);
				const actualMatchedRoute = getActualMatchedRoute(req);
				const attributes = { [ATTR_HTTP_ROUTE]: actualMatchedRoute };
				const metadata = getLayerMetadata(constructedRoute, layer, layerPath);
				const type = metadata.attributes["express.type"];
				const rpcMetadata = getRPCMetadata(context.active());
				if (rpcMetadata?.type === RPCType.HTTP) rpcMetadata.route = actualMatchedRoute;
				if (isLayerIgnored(metadata.name, type, instrumentation.getConfig())) {
					if (type !== "router" && isLayerPathStored) req[_LAYERS_STORE_PROPERTY].pop();
					return original.apply(this, arguments);
				}
				if (trace.getSpan(context.active()) === void 0) return original.apply(this, arguments);
				const spanName = instrumentation._getSpanName({
					request: req,
					layerType: type,
					route: constructedRoute
				}, metadata.name);
				const span = instrumentation.tracer.startSpan(spanName, { attributes: Object.assign(attributes, metadata.attributes) });
				const parentContext = context.active();
				let currentContext = trace.setSpan(parentContext, span);
				const { requestHook } = instrumentation.getConfig();
				if (requestHook) safeExecuteInTheMiddle(() => requestHook(span, {
					request: req,
					layerType: type,
					route: constructedRoute
				}), (e) => {
					if (e) diag.error("express instrumentation: request hook failed", e);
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
							const [error, message] = asErrorAndMessage(maybeError);
							span.recordException(error);
							span.setStatus({
								code: SpanStatusCode.ERROR,
								message
							});
						}
						if (spanHasEnded === false) {
							spanHasEnded = true;
							req.res?.removeListener("close", onResponseEnded);
							span.end();
						}
						if (!(req.route && isError) && isLayerPathStored) req[_LAYERS_STORE_PROPERTY].pop();
						const activeContext = context.active();
						const parentSpan = trace.getSpan(parentContext);
						const nextContext = parentSpan ? trace.setSpan(activeContext, parentSpan) : activeContext;
						return context.with(nextContext, () => callback.apply(this, arguments));
					};
				}
				try {
					return context.with(currentContext, () => original.apply(this, arguments));
				} catch (anyError) {
					const [error, message] = asErrorAndMessage(anyError);
					span.recordException(error);
					span.setStatus({
						code: SpanStatusCode.ERROR,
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
			diag.error("express instrumentation: error calling span name rewrite hook", err);
			return defaultName;
		}
	}
};
export { ExpressInstrumentation };

//# sourceMappingURL=instrumentation.mjs.map