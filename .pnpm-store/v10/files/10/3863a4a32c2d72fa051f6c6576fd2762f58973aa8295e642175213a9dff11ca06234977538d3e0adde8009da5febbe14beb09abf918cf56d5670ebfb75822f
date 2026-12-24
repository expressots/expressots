"use strict";
const require_runtime = require("./_virtual/_rolldown/runtime.cjs");
const require_version = require("./version.cjs");
const require_constants = require("./constants.cjs");
const require_utils = require("./utils.cjs");
require("./enums/AttributeNames.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
_opentelemetry_api = require_runtime.__toESM(_opentelemetry_api);
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
// src/instrumentation.ts
/** @knipignore */
const supportedVersions = [">=1.0.0 <3"];
var RouterInstrumentation = class extends _opentelemetry_instrumentation.InstrumentationBase {
	constructor(config = {}) {
		super(require_version.PACKAGE_NAME, require_version.PACKAGE_VERSION, config);
	}
	_moduleVersion;
	_constants;
	init() {
		const module = new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition(require_constants.MODULE_NAME, supportedVersions, (moduleExports, moduleVersion) => {
			this._moduleVersion = moduleVersion;
			return moduleExports;
		});
		module.files.push(new _opentelemetry_instrumentation.InstrumentationNodeModuleFile("router/lib/layer.js", supportedVersions, (moduleExports, moduleVersion) => {
			const Layer = moduleExports;
			const isV2 = moduleVersion?.startsWith("2.");
			this._constants ??= isV2 ? require_constants.V2_CONSTANTS : require_constants.V1_CONSTANTS;
			const requestHandlerName = this._constants.requestHandlerName;
			const errorHandlerName = this._constants.errorHandlerName;
			if ((0, _opentelemetry_instrumentation.isWrapped)(Layer.prototype[requestHandlerName])) this._unwrap(Layer.prototype, requestHandlerName);
			this._wrap(Layer.prototype, requestHandlerName, this._requestHandlerPatcher.bind(this));
			if ((0, _opentelemetry_instrumentation.isWrapped)(Layer.prototype[errorHandlerName])) this._unwrap(Layer.prototype, errorHandlerName);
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
			if (this.handle.length > 3 || require_utils.isInternal(this.handle, instrumentation._constants)) return original.call(this, req, res, next);
			const { context, wrappedNext, ensureFallbackListener } = instrumentation._setupSpan(this, req, res, next);
			try {
				return _opentelemetry_api.context.with(context, original, this, req, res, wrappedNext);
			} finally {
				ensureFallbackListener();
			}
		};
	}
	_errorHandlerPatcher(original) {
		const instrumentation = this;
		return function wrapped_handle_request(error, req, res, next) {
			if (this.handle.length !== 4 || require_utils.isInternal(this.handle, instrumentation._constants)) return original.call(this, error, req, res, next);
			const { context, wrappedNext, ensureFallbackListener } = instrumentation._setupSpan(this, req, res, next);
			try {
				return _opentelemetry_api.context.with(context, original, this, error, req, res, wrappedNext);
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
			[_opentelemetry_semantic_conventions.ATTR_HTTP_ROUTE]: route
		};
		const parent = _opentelemetry_api.context.active();
		const parentSpan = _opentelemetry_api.trace.getSpan(parent);
		const span = this.tracer.startSpan(spanName, { attributes }, parent);
		require_utils.renameHttpSpan(parentSpan, layer.method, route);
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
			const activeContext = _opentelemetry_api.context.active();
			const nextContext = parentSpan ? _opentelemetry_api.trace.setSpan(activeContext, parentSpan) : activeContext;
			return _opentelemetry_api.context.with(nextContext, next, void 0, err);
		};
		const ensureFallbackListener = () => {
			if (!spanEnded && !listenerAttached) {
				listenerAttached = true;
				res.once("close", onClose);
			}
		};
		return {
			context: _opentelemetry_api.trace.setSpan(parent, span),
			wrappedNext,
			ensureFallbackListener
		};
	}
};
exports.RouterInstrumentation = RouterInstrumentation;

//# sourceMappingURL=instrumentation.cjs.map