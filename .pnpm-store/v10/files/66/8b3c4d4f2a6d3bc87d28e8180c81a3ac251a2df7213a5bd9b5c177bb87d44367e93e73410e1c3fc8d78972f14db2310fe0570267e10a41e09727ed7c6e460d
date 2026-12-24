"use strict";
const require_runtime = require("./_virtual/_rolldown/runtime.cjs");
require("./types.cjs");
require("./enums/AttributeNames.cjs");
const require_version = require("./version.cjs");
const require_constants = require("./constants.cjs");
const require_utils = require("./utils.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
_opentelemetry_api = require_runtime.__toESM(_opentelemetry_api);
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
let _opentelemetry_core = require("@opentelemetry/core");
// src/instrumentation.ts
/** @knipignore */
const supportedVersions = [">=4.1.0 <13"];
var RestifyInstrumentation = class extends _opentelemetry_instrumentation.InstrumentationBase {
	constructor(config = {}) {
		super(require_version.PACKAGE_NAME, require_version.PACKAGE_VERSION, config);
	}
	_moduleVersion;
	_isDisabled = false;
	init() {
		const module = new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition(require_constants.MODULE_NAME, supportedVersions, (moduleExports, moduleVersion) => {
			this._moduleVersion = moduleVersion;
			return moduleExports;
		});
		module.files.push(new _opentelemetry_instrumentation.InstrumentationNodeModuleFile("restify/lib/server.js", supportedVersions, (moduleExports) => {
			this._isDisabled = false;
			const Server = moduleExports;
			for (const name of require_constants.RESTIFY_METHODS) {
				if ((0, _opentelemetry_instrumentation.isWrapped)(Server.prototype[name])) this._unwrap(Server.prototype, name);
				this._wrap(Server.prototype, name, this._methodPatcher.bind(this));
			}
			for (const name of require_constants.RESTIFY_MW_METHODS) {
				if ((0, _opentelemetry_instrumentation.isWrapped)(Server.prototype[name])) this._unwrap(Server.prototype, name);
				this._wrap(Server.prototype, name, this._middlewarePatcher.bind(this));
			}
			return moduleExports;
		}, (moduleExports) => {
			this._isDisabled = true;
			if (moduleExports) {
				const Server = moduleExports;
				for (const name of require_constants.RESTIFY_METHODS) this._unwrap(Server.prototype, name);
				for (const name of require_constants.RESTIFY_MW_METHODS) this._unwrap(Server.prototype, name);
			}
		}));
		return module;
	}
	_middlewarePatcher(original, methodName) {
		const instrumentation = this;
		return function(...handler) {
			return original.call(this, instrumentation._handlerPatcher({
				type: "middleware",
				methodName
			}, handler));
		};
	}
	_methodPatcher(original, methodName) {
		const instrumentation = this;
		return function(path, ...handler) {
			return original.call(this, path, ...instrumentation._handlerPatcher({
				type: "request_handler",
				path,
				methodName
			}, handler));
		};
	}
	_handlerPatcher(metadata, handler) {
		if (Array.isArray(handler)) return handler.map((handler) => this._handlerPatcher(metadata, handler));
		if (typeof handler === "function") return (req, res, next) => {
			if (this._isDisabled) return handler(req, res, next);
			const route = typeof req.getRoute === "function" ? req.getRoute()?.path : req.route?.path;
			const httpMetadata = (0, _opentelemetry_core.getRPCMetadata)(_opentelemetry_api.context.active());
			if (httpMetadata?.type === _opentelemetry_core.RPCType.HTTP) httpMetadata.route = route;
			const fnName = handler.name || void 0;
			const spanName = metadata.type === "request_handler" ? `request handler - ${route}` : `middleware - ${fnName || "anonymous"}`;
			const attributes = {
				["restify.name"]: fnName,
				["restify.version"]: this._moduleVersion || "n/a",
				["restify.type"]: metadata.type,
				["restify.method"]: metadata.methodName,
				[_opentelemetry_semantic_conventions.ATTR_HTTP_ROUTE]: route
			};
			const span = this.tracer.startSpan(spanName, { attributes }, _opentelemetry_api.context.active());
			const instrumentation = this;
			const { requestHook } = instrumentation.getConfig();
			if (requestHook) (0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => {
				return requestHook(span, {
					request: req,
					layerType: metadata.type
				});
			}, (e) => {
				if (e) instrumentation._diag.error("request hook failed", e);
			}, true);
			let ended = false;
			const endOnce = () => {
				if (!ended) {
					ended = true;
					span.end();
				}
			};
			const patchedNext = (err) => {
				endOnce();
				next(err);
			};
			patchedNext.ifError = next.ifError;
			const wrapPromise = (promise) => {
				return promise.then((value) => {
					endOnce();
					return value;
				}).catch((err) => {
					if (!ended) span.recordException(err);
					endOnce();
					throw err;
				});
			};
			const newContext = _opentelemetry_api.trace.setSpan(_opentelemetry_api.context.active(), span);
			return _opentelemetry_api.context.with(newContext, (req, res, next) => {
				if (require_utils.isAsyncFunction(handler)) return wrapPromise(handler(req, res, next));
				try {
					const result = handler(req, res, next);
					if (require_utils.isPromise(result)) return wrapPromise(result);
					endOnce();
					return result;
				} catch (err) {
					if (!ended) span.recordException(err);
					endOnce();
					throw err;
				}
			}, this, req, res, patchedNext);
		};
		return handler;
	}
};
exports.RestifyInstrumentation = RestifyInstrumentation;

//# sourceMappingURL=instrumentation.cjs.map