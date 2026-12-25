import { PACKAGE_NAME, PACKAGE_VERSION } from "./version.mjs";
import { MODULE_NAME, V1_CONSTANTS, V2_CONSTANTS } from "./constants.mjs";
import { isInternal, renameHttpSpan } from "./utils.mjs";
import "./enums/AttributeNames.mjs";
import * as api from "@opentelemetry/api";
import { InstrumentationBase, InstrumentationNodeModuleDefinition, InstrumentationNodeModuleFile, isWrapped } from "@opentelemetry/instrumentation";
import { ATTR_HTTP_ROUTE } from "@opentelemetry/semantic-conventions";
// src/instrumentation.ts
/** @knipignore */
const supportedVersions = [">=1.0.0 <3"];
var RouterInstrumentation = class extends InstrumentationBase {
	constructor(config = {}) {
		super(PACKAGE_NAME, PACKAGE_VERSION, config);
	}
	_moduleVersion;
	_constants;
	init() {
		const module = new InstrumentationNodeModuleDefinition(MODULE_NAME, supportedVersions, (moduleExports, moduleVersion) => {
			this._moduleVersion = moduleVersion;
			return moduleExports;
		});
		module.files.push(new InstrumentationNodeModuleFile("router/lib/layer.js", supportedVersions, (moduleExports, moduleVersion) => {
			const Layer = moduleExports;
			const isV2 = moduleVersion?.startsWith("2.");
			this._constants ??= isV2 ? V2_CONSTANTS : V1_CONSTANTS;
			const requestHandlerName = this._constants.requestHandlerName;
			const errorHandlerName = this._constants.errorHandlerName;
			if (isWrapped(Layer.prototype[requestHandlerName])) this._unwrap(Layer.prototype, requestHandlerName);
			this._wrap(Layer.prototype, requestHandlerName, this._requestHandlerPatcher.bind(this));
			if (isWrapped(Layer.prototype[errorHandlerName])) this._unwrap(Layer.prototype, errorHandlerName);
			this._wrap(Layer.prototype, errorHandlerName, this._errorHandlerPatcher.bind(this));
			return moduleExports;
		}, (moduleExports) => {
			const Layer = moduleExports;
			if (this._constants !== void 0) {
				this._unwrap(Layer.prototype, this._constants.requestHandlerName);
				this._unwrap(Layer.prototype, this._constants.errorHandlerName);
			}
			return moduleExports;
		}));
		return module;
	}
	_requestHandlerPatcher(original) {
		const instrumentation = this;
		return function wrapped_handle_request(req, res, next) {
			if (this.handle.length > 3 || isInternal(this.handle, instrumentation._constants)) return original.call(this, req, res, next);
			const { context, wrappedNext, ensureFallbackListener } = instrumentation._setupSpan(this, req, res, next);
			try {
				return api.context.with(context, original, this, req, res, wrappedNext);
			} finally {
				ensureFallbackListener();
			}
		};
	}
	_errorHandlerPatcher(original) {
		const instrumentation = this;
		return function wrapped_handle_request(error, req, res, next) {
			if (this.handle.length !== 4 || isInternal(this.handle, instrumentation._constants)) return original.call(this, error, req, res, next);
			const { context, wrappedNext, ensureFallbackListener } = instrumentation._setupSpan(this, req, res, next);
			try {
				return api.context.with(context, original, this, error, req, res, wrappedNext);
			} finally {
				ensureFallbackListener();
			}
		};
	}
	_setupSpan(layer, req, res, next) {
		const fnName = layer.handle.name || "<anonymous>";
		const type = layer.method ? "request_handler" : "middleware";
		const route = req.baseUrl + (req.route?.path ?? "") || "/";
		const spanName = type === "request_handler" ? `request handler - ${route}` : `middleware - ${fnName}`;
		const attributes = {
			["router.name"]: fnName,
			["router.version"]: this._moduleVersion,
			["router.type"]: type,
			[ATTR_HTTP_ROUTE]: route
		};
		const parent = api.context.active();
		const parentSpan = api.trace.getSpan(parent);
		const span = this.tracer.startSpan(spanName, { attributes }, parent);
		renameHttpSpan(parentSpan, layer.method, route);
		let spanEnded = false;
		let listenerAttached = false;
		const onClose = () => {
			if (!spanEnded) {
				spanEnded = true;
				span.end();
			}
		};
		const wrappedNext = (err) => {
			if (err) span.recordException(err);
			if (!spanEnded) {
				spanEnded = true;
				if (listenerAttached) res.removeListener("close", onClose);
				span.end();
			}
			const activeContext = api.context.active();
			const nextContext = parentSpan ? api.trace.setSpan(activeContext, parentSpan) : activeContext;
			return api.context.with(nextContext, next, void 0, err);
		};
		const ensureFallbackListener = () => {
			if (!spanEnded && !listenerAttached) {
				listenerAttached = true;
				res.once("close", onClose);
			}
		};
		return {
			context: api.trace.setSpan(parent, span),
			wrappedNext,
			ensureFallbackListener
		};
	}
};
export { RouterInstrumentation };

//# sourceMappingURL=instrumentation.mjs.map