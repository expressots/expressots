import "./types.mjs";
import "./enums/AttributeNames.mjs";
import { PACKAGE_NAME, PACKAGE_VERSION } from "./version.mjs";
import { MODULE_NAME, RESTIFY_METHODS, RESTIFY_MW_METHODS } from "./constants.mjs";
import { isAsyncFunction, isPromise } from "./utils.mjs";
import * as api from "@opentelemetry/api";
import { InstrumentationBase, InstrumentationNodeModuleDefinition, InstrumentationNodeModuleFile, isWrapped, safeExecuteInTheMiddle } from "@opentelemetry/instrumentation";
import { ATTR_HTTP_ROUTE } from "@opentelemetry/semantic-conventions";
import { RPCType, getRPCMetadata } from "@opentelemetry/core";
// src/instrumentation.ts
/** @knipignore */
const supportedVersions = [">=4.1.0 <13"];
var RestifyInstrumentation = class extends InstrumentationBase {
	constructor(config = {}) {
		super(PACKAGE_NAME, PACKAGE_VERSION, config);
	}
	_moduleVersion;
	_isDisabled = false;
	init() {
		const module = new InstrumentationNodeModuleDefinition(MODULE_NAME, supportedVersions, (moduleExports, moduleVersion) => {
			this._moduleVersion = moduleVersion;
			return moduleExports;
		});
		module.files.push(new InstrumentationNodeModuleFile("restify/lib/server.js", supportedVersions, (moduleExports) => {
			this._isDisabled = false;
			const Server = moduleExports;
			for (const name of RESTIFY_METHODS) {
				if (isWrapped(Server.prototype[name])) this._unwrap(Server.prototype, name);
				this._wrap(Server.prototype, name, this._methodPatcher.bind(this));
			}
			for (const name of RESTIFY_MW_METHODS) {
				if (isWrapped(Server.prototype[name])) this._unwrap(Server.prototype, name);
				this._wrap(Server.prototype, name, this._middlewarePatcher.bind(this));
			}
			return moduleExports;
		}, (moduleExports) => {
			this._isDisabled = true;
			if (moduleExports) {
				const Server = moduleExports;
				for (const name of RESTIFY_METHODS) this._unwrap(Server.prototype, name);
				for (const name of RESTIFY_MW_METHODS) this._unwrap(Server.prototype, name);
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
			const httpMetadata = getRPCMetadata(api.context.active());
			if (httpMetadata?.type === RPCType.HTTP) httpMetadata.route = route;
			const fnName = handler.name || void 0;
			const spanName = metadata.type === "request_handler" ? `request handler - ${route}` : `middleware - ${fnName || "anonymous"}`;
			const attributes = {
				["restify.name"]: fnName,
				["restify.version"]: this._moduleVersion || "n/a",
				["restify.type"]: metadata.type,
				["restify.method"]: metadata.methodName,
				[ATTR_HTTP_ROUTE]: route
			};
			const span = this.tracer.startSpan(spanName, { attributes }, api.context.active());
			const instrumentation = this;
			const { requestHook } = instrumentation.getConfig();
			if (requestHook) safeExecuteInTheMiddle(() => {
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
			const newContext = api.trace.setSpan(api.context.active(), span);
			return api.context.with(newContext, (req, res, next) => {
				if (isAsyncFunction(handler)) return wrapPromise(handler(req, res, next));
				try {
					const result = handler(req, res, next);
					if (isPromise(result)) return wrapPromise(result);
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
export { RestifyInstrumentation };

//# sourceMappingURL=instrumentation.mjs.map