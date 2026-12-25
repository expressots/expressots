import { PACKAGE_NAME, PACKAGE_VERSION } from "./version.mjs";
import { redactUrl } from "./redact-url.mjs";
import "./enums/AttributeNames.mjs";
import * as api from "@opentelemetry/api";
import { InstrumentationBase, InstrumentationNodeModuleDefinition, InstrumentationNodeModuleFile, isWrapped } from "@opentelemetry/instrumentation";
import { ATTR_HTTP_REQUEST_METHOD, ATTR_HTTP_ROUTE, ATTR_URL_FULL } from "@opentelemetry/semantic-conventions";
// src/instrumentation.ts
/** @knipignore */
const supportedVersions = [">=4.0.0 <12", ">=12.0.1 <13"];
var NestInstrumentation = class NestInstrumentation extends InstrumentationBase {
	static COMPONENT = "@nestjs/core";
	static COMMON_ATTRIBUTES = { component: NestInstrumentation.COMPONENT };
	constructor(config = {}) {
		super(PACKAGE_NAME, PACKAGE_VERSION, config);
	}
	init() {
		const module = new InstrumentationNodeModuleDefinition(NestInstrumentation.COMPONENT, supportedVersions);
		module.files.push(this.getNestFactoryFileInstrumentation(supportedVersions), this.getRouterExecutionContextFileInstrumentation(supportedVersions));
		return module;
	}
	getNestFactoryFileInstrumentation(versions) {
		return new InstrumentationNodeModuleFile("@nestjs/core/nest-factory.js", versions, (NestFactoryStatic, moduleVersion) => {
			this.ensureWrapped(NestFactoryStatic.NestFactoryStatic.prototype, "create", createWrapNestFactoryCreate(this.tracer, moduleVersion));
			return NestFactoryStatic;
		}, (NestFactoryStatic) => {
			this._unwrap(NestFactoryStatic.NestFactoryStatic.prototype, "create");
		});
	}
	getRouterExecutionContextFileInstrumentation(versions) {
		return new InstrumentationNodeModuleFile("@nestjs/core/router/router-execution-context.js", versions, (RouterExecutionContext, moduleVersion) => {
			this.ensureWrapped(RouterExecutionContext.RouterExecutionContext.prototype, "create", createWrapCreateHandler(this.tracer, moduleVersion));
			return RouterExecutionContext;
		}, (RouterExecutionContext) => {
			this._unwrap(RouterExecutionContext.RouterExecutionContext.prototype, "create");
		});
	}
	ensureWrapped(obj, methodName, wrapper) {
		if (isWrapped(obj[methodName])) this._unwrap(obj, methodName);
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
			const spanContext = api.trace.setSpan(api.context.active(), span);
			return api.context.with(spanContext, async () => {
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
					[ATTR_HTTP_ROUTE]: req.route?.path || req.routeOptions?.url || req.routerPath,
					["nestjs.controller"]: instanceName,
					["nestjs.callback"]: callbackName
				};
				attributes[ATTR_HTTP_REQUEST_METHOD] = req.method;
				const url = req.originalUrl || req.url;
				attributes[ATTR_URL_FULL] = typeof url === "string" ? redactUrl(url) : url;
				const span = tracer.startSpan(spanName, { attributes });
				const spanContext = api.trace.setSpan(api.context.active(), span);
				return api.context.with(spanContext, async () => {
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
		const spanContext = api.trace.setSpan(api.context.active(), span);
		return api.context.with(spanContext, async () => {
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
		code: api.SpanStatusCode.ERROR,
		message: error.message
	});
	return error;
};
export { NestInstrumentation };

//# sourceMappingURL=instrumentation.mjs.map