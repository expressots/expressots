"use strict";
const require_runtime = require("./_virtual/_rolldown/runtime.cjs");
const require_version = require("./version.cjs");
const require_redact_url = require("./redact-url.cjs");
require("./enums/AttributeNames.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
_opentelemetry_api = require_runtime.__toESM(_opentelemetry_api);
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
// src/instrumentation.ts
/** @knipignore */
const supportedVersions = [">=4.0.0 <12", ">=12.0.1 <13"];
var NestInstrumentation = class NestInstrumentation extends _opentelemetry_instrumentation.InstrumentationBase {
	static COMPONENT = "@nestjs/core";
	static COMMON_ATTRIBUTES = { component: NestInstrumentation.COMPONENT };
	constructor(config = {}) {
		super(require_version.PACKAGE_NAME, require_version.PACKAGE_VERSION, config);
	}
	init() {
		const module = new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition(NestInstrumentation.COMPONENT, supportedVersions);
		module.files.push(this.getNestFactoryFileInstrumentation(supportedVersions), this.getRouterExecutionContextFileInstrumentation(supportedVersions));
		return module;
	}
	getNestFactoryFileInstrumentation(versions) {
		return new _opentelemetry_instrumentation.InstrumentationNodeModuleFile("@nestjs/core/nest-factory.js", versions, (NestFactoryStatic, moduleVersion) => {
			this.ensureWrapped(NestFactoryStatic.NestFactoryStatic.prototype, "create", createWrapNestFactoryCreate(this.tracer, moduleVersion));
			return NestFactoryStatic;
		}, (NestFactoryStatic) => {
			this._unwrap(NestFactoryStatic.NestFactoryStatic.prototype, "create");
		});
	}
	getRouterExecutionContextFileInstrumentation(versions) {
		return new _opentelemetry_instrumentation.InstrumentationNodeModuleFile("@nestjs/core/router/router-execution-context.js", versions, (RouterExecutionContext, moduleVersion) => {
			this.ensureWrapped(RouterExecutionContext.RouterExecutionContext.prototype, "create", createWrapCreateHandler(this.tracer, moduleVersion));
			return RouterExecutionContext;
		}, (RouterExecutionContext) => {
			this._unwrap(RouterExecutionContext.RouterExecutionContext.prototype, "create");
		});
	}
	ensureWrapped(obj, methodName, wrapper) {
		if ((0, _opentelemetry_instrumentation.isWrapped)(obj[methodName])) this._unwrap(obj, methodName);
		this._wrap(obj, methodName, wrapper);
	}
};
function createWrapNestFactoryCreate(tracer, moduleVersion) {
	return function wrapCreate(original) {
		return function createWithTrace(nestModule) {
			const span = tracer.startSpan("Create Nest App", { attributes: {
				...NestInstrumentation.COMMON_ATTRIBUTES,
				["nestjs.type"]: "app_creation",
				["nestjs.version"]: moduleVersion,
				["nestjs.module"]: nestModule.name
			} });
			const spanContext = _opentelemetry_api.trace.setSpan(_opentelemetry_api.context.active(), span);
			return _opentelemetry_api.context.with(spanContext, async () => {
				try {
					return await original.apply(this, arguments);
				} catch (e) {
					throw addError(span, e);
				} finally {
					span.end();
				}
			});
		};
	};
}
function createWrapCreateHandler(tracer, moduleVersion) {
	return function wrapCreateHandler(original) {
		return function createHandlerWithTrace(instance, callback) {
			arguments[1] = createWrapHandler(tracer, moduleVersion, callback);
			const handler = original.apply(this, arguments);
			const callbackName = callback.name;
			const instanceName = instance.constructor && instance.constructor.name ? instance.constructor.name : "UnnamedInstance";
			const spanName = callbackName ? `${instanceName}.${callbackName}` : instanceName;
			return function(req, res, next) {
				const attributes = {
					...NestInstrumentation.COMMON_ATTRIBUTES,
					["nestjs.version"]: moduleVersion,
					["nestjs.type"]: "request_context",
					[_opentelemetry_semantic_conventions.ATTR_HTTP_ROUTE]: req.route?.path || req.routeOptions?.url || req.routerPath,
					["nestjs.controller"]: instanceName,
					["nestjs.callback"]: callbackName
				};
				attributes[_opentelemetry_semantic_conventions.ATTR_HTTP_REQUEST_METHOD] = req.method;
				const url = req.originalUrl || req.url;
				attributes[_opentelemetry_semantic_conventions.ATTR_URL_FULL] = typeof url === "string" ? require_redact_url.redactUrl(url) : url;
				const span = tracer.startSpan(spanName, { attributes });
				const spanContext = _opentelemetry_api.trace.setSpan(_opentelemetry_api.context.active(), span);
				return _opentelemetry_api.context.with(spanContext, async () => {
					try {
						return await handler.apply(this, arguments);
					} catch (e) {
						throw addError(span, e);
					} finally {
						span.end();
					}
				});
			};
		};
	};
}
function createWrapHandler(tracer, moduleVersion, handler) {
	const spanName = handler.name || "anonymous nest handler";
	const options = { attributes: {
		...NestInstrumentation.COMMON_ATTRIBUTES,
		["nestjs.version"]: moduleVersion,
		["nestjs.type"]: "handler",
		["nestjs.callback"]: handler.name
	} };
	const wrappedHandler = function() {
		const span = tracer.startSpan(spanName, options);
		const spanContext = _opentelemetry_api.trace.setSpan(_opentelemetry_api.context.active(), span);
		return _opentelemetry_api.context.with(spanContext, async () => {
			try {
				return await handler.apply(this, arguments);
			} catch (e) {
				throw addError(span, e);
			} finally {
				span.end();
			}
		});
	};
	if (handler.name) Object.defineProperty(wrappedHandler, "name", { value: handler.name });
	Reflect.getMetadataKeys(handler).forEach((metadataKey) => {
		Reflect.defineMetadata(metadataKey, Reflect.getMetadata(metadataKey, handler), wrappedHandler);
	});
	return wrappedHandler;
}
const addError = (span, error) => {
	span.recordException(error);
	span.setStatus({
		code: _opentelemetry_api.SpanStatusCode.ERROR,
		message: error.message
	});
	return error;
};
exports.NestInstrumentation = NestInstrumentation;

//# sourceMappingURL=instrumentation.cjs.map