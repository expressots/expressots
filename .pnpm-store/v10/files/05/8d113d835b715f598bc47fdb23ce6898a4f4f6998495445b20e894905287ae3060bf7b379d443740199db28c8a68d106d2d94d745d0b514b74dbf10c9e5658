"use strict";
const require_ServicesExtensions = require("./services/ServicesExtensions.cjs");
require("./services/index.cjs");
const require_version = require("./version.cjs");
const require_utils = require("./utils.cjs");
const require_propwrap = require("./propwrap.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_core = require("@opentelemetry/core");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
// src/aws-sdk.ts
/** @knipignore */
const V3_CLIENT_CONFIG_KEY = Symbol("opentelemetry.instrumentation.aws-sdk.client.config");
var AwsInstrumentation = class AwsInstrumentation extends _opentelemetry_instrumentation.InstrumentationBase {
	static component = "aws-sdk";
	constructor(config = {}) {
		super(require_version.PACKAGE_NAME, require_version.PACKAGE_VERSION, config);
	}
	init() {
		const v3MiddlewareStackFileOldVersions = new _opentelemetry_instrumentation.InstrumentationNodeModuleFile("@aws-sdk/middleware-stack/dist/cjs/MiddlewareStack.js", [">=3.1.0 <3.35.0"], this.patchV3ConstructStack.bind(this), this.unpatchV3ConstructStack.bind(this));
		const v3MiddlewareStackFileNewVersions = new _opentelemetry_instrumentation.InstrumentationNodeModuleFile("@aws-sdk/middleware-stack/dist-cjs/MiddlewareStack.js", [">=3.35.0"], this.patchV3ConstructStack.bind(this), this.unpatchV3ConstructStack.bind(this));
		const v3MiddlewareStack = new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition("@aws-sdk/middleware-stack", ["^3.1.0"], void 0, void 0, [v3MiddlewareStackFileOldVersions, v3MiddlewareStackFileNewVersions]);
		const self = this;
		const v3SmithyMiddlewareStack = new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition("@smithy/middleware-stack", [">=2.0.0"], (moduleExports, moduleVersion) => {
			return require_propwrap.propwrap(moduleExports, "constructStack", (orig) => {
				self._diag.debug("propwrapping aws-sdk v3 constructStack");
				return self._getV3ConstructStackPatch(moduleVersion, orig);
			});
		});
		const v3SmithyCoreClientFile = new _opentelemetry_instrumentation.InstrumentationNodeModuleFile("@smithy/core/dist-cjs/submodules/client/index.js", [">=3.24.0"], this.patchV3SmithyClient.bind(this), this.unpatchV3SmithyClient.bind(this));
		return [
			v3MiddlewareStack,
			v3SmithyMiddlewareStack,
			new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition("@smithy/core", [">=3.24.0"], void 0, void 0, [v3SmithyCoreClientFile]),
			new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition("@aws-sdk/smithy-client", ["^3.1.0"], this.patchV3SmithyClient.bind(this), this.unpatchV3SmithyClient.bind(this)),
			new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition("@smithy/smithy-client", [">=1.0.3"], this.patchV3SmithyClient.bind(this), this.unpatchV3SmithyClient.bind(this))
		];
	}
	patchV3ConstructStack(moduleExports, moduleVersion) {
		this._wrap(moduleExports, "constructStack", this._getV3ConstructStackPatch.bind(this, moduleVersion));
		return moduleExports;
	}
	unpatchV3ConstructStack(moduleExports) {
		this._unwrap(moduleExports, "constructStack");
		return moduleExports;
	}
	patchV3SmithyClient(moduleExports, moduleVersion) {
		this._wrap(moduleExports.Client.prototype, "send", this._getV3SmithyClientSendPatch.bind(this, moduleVersion));
		return moduleExports;
	}
	unpatchV3SmithyClient(moduleExports) {
		this._unwrap(moduleExports.Client.prototype, "send");
		return moduleExports;
	}
	_startAwsV3Span(normalizedRequest, metadata) {
		const name = metadata.spanName ?? `${normalizedRequest.serviceName}.${normalizedRequest.commandName}`;
		return this.tracer.startSpan(name, {
			kind: metadata.spanKind ?? _opentelemetry_api.SpanKind.CLIENT,
			attributes: {
				...require_utils.extractAttributesFromNormalizedRequest(normalizedRequest),
				...metadata.spanAttributes
			}
		});
	}
	_callUserPreRequestHook(span, request, moduleVersion) {
		const { preRequestHook } = this.getConfig();
		if (preRequestHook) {
			const requestInfo = {
				moduleVersion,
				request
			};
			(0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => preRequestHook(span, requestInfo), (e) => {
				if (e) _opentelemetry_api.diag.error(`${AwsInstrumentation.component} instrumentation: preRequestHook error`, e);
			}, true);
		}
	}
	_callUserResponseHook(span, response) {
		const { responseHook } = this.getConfig();
		if (!responseHook) return;
		const responseInfo = { response };
		(0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => responseHook(span, responseInfo), (e) => {
			if (e) _opentelemetry_api.diag.error(`${AwsInstrumentation.component} instrumentation: responseHook error`, e);
		}, true);
	}
	_callUserExceptionResponseHook(span, request, err) {
		const { exceptionHook } = this.getConfig();
		if (!exceptionHook) return;
		const requestInfo = { request };
		(0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => exceptionHook(span, requestInfo, err), (e) => {
			if (e) _opentelemetry_api.diag.error(`${AwsInstrumentation.component} instrumentation: exceptionHook error`, e);
		}, true);
	}
	_getV3ConstructStackPatch(moduleVersion, original) {
		const self = this;
		return function constructStack(...args) {
			const stack = original.apply(this, args);
			self.patchV3MiddlewareStack(moduleVersion, stack);
			return stack;
		};
	}
	_getV3SmithyClientSendPatch(moduleVersion, original) {
		const self = this;
		return function send(command, ...args) {
			command[V3_CLIENT_CONFIG_KEY] = this.config;
			self.patchV3MiddlewareStack(moduleVersion, this.middlewareStack);
			return original.apply(this, [command, ...args]);
		};
	}
	patchV3MiddlewareStack(moduleVersion, middlewareStackToPatch) {
		if (!(0, _opentelemetry_instrumentation.isWrapped)(middlewareStackToPatch.resolve)) this._wrap(middlewareStackToPatch, "resolve", this._getV3MiddlewareStackResolvePatch.bind(this, moduleVersion));
		if (!(0, _opentelemetry_instrumentation.isWrapped)(middlewareStackToPatch.clone)) this._wrap(middlewareStackToPatch, "clone", this._getV3MiddlewareStackClonePatch.bind(this, moduleVersion));
		if (!(0, _opentelemetry_instrumentation.isWrapped)(middlewareStackToPatch.concat)) this._wrap(middlewareStackToPatch, "concat", this._getV3MiddlewareStackClonePatch.bind(this, moduleVersion));
	}
	_getV3MiddlewareStackClonePatch(moduleVersion, original) {
		const self = this;
		return function(...args) {
			const newStack = original.apply(this, args);
			self.patchV3MiddlewareStack(moduleVersion, newStack);
			return newStack;
		};
	}
	_getV3MiddlewareStackResolvePatch(moduleVersion, original) {
		const self = this;
		return function(_handler, awsExecutionContext) {
			const origHandler = original.call(this, _handler, awsExecutionContext);
			const patchedHandler = function(command) {
				const clientConfig = command[V3_CLIENT_CONFIG_KEY];
				const regionPromise = clientConfig?.region?.();
				const serviceName = clientConfig?.serviceId ?? require_utils.removeSuffixFromStringIfExists(awsExecutionContext.clientName || "AWS", "Client");
				const commandName = awsExecutionContext.commandName ?? command.constructor?.name;
				const normalizedRequest = require_utils.normalizeV3Request(serviceName, commandName, command.input, void 0);
				const requestMetadata = self.servicesExtensions.requestPreSpanHook(normalizedRequest, self.getConfig(), self._diag);
				const startTime = (0, _opentelemetry_core.hrTime)();
				const span = self._startAwsV3Span(normalizedRequest, requestMetadata);
				const activeContextWithSpan = _opentelemetry_api.trace.setSpan(_opentelemetry_api.context.active(), span);
				const handlerPromise = new Promise((resolve, reject) => {
					Promise.resolve(regionPromise).then((resolvedRegion) => {
						normalizedRequest.region = resolvedRegion;
						span.setAttribute("cloud.region", resolvedRegion);
					}).catch((e) => {
						_opentelemetry_api.diag.debug(`${AwsInstrumentation.component} instrumentation: failed to extract region from async function`, e);
					}).finally(() => {
						self._callUserPreRequestHook(span, normalizedRequest, moduleVersion);
						_opentelemetry_api.context.with(activeContextWithSpan, () => {
							self.servicesExtensions.requestPostSpanHook(normalizedRequest);
							return self._callOriginalFunction(() => origHandler.call(this, command));
						}).then((response) => {
							const requestId = response.output?.$metadata?.requestId;
							if (requestId) span.setAttribute("aws.request.id", requestId);
							const httpStatusCode = response.output?.$metadata?.httpStatusCode;
							if (httpStatusCode) span.setAttribute(_opentelemetry_semantic_conventions.ATTR_HTTP_RESPONSE_STATUS_CODE, httpStatusCode);
							const extendedRequestId = response.output?.$metadata?.extendedRequestId;
							if (extendedRequestId) span.setAttribute("aws.request.extended_id", extendedRequestId);
							const normalizedResponse = {
								data: response.output,
								request: normalizedRequest,
								requestId
							};
							const override = self.servicesExtensions.responseHook(normalizedResponse, span, self.tracer, self.getConfig(), startTime);
							if (override) {
								response.output = override;
								normalizedResponse.data = override;
							}
							self._callUserResponseHook(span, normalizedResponse);
							return response;
						}).catch((err) => {
							const requestId = err?.RequestId;
							if (requestId) span.setAttribute("aws.request.id", requestId);
							const httpStatusCode = err?.$metadata?.httpStatusCode;
							if (httpStatusCode) span.setAttribute(_opentelemetry_semantic_conventions.ATTR_HTTP_RESPONSE_STATUS_CODE, httpStatusCode);
							const extendedRequestId = err?.extendedRequestId;
							if (extendedRequestId) span.setAttribute("aws.request.extended_id", extendedRequestId);
							span.setStatus({
								code: _opentelemetry_api.SpanStatusCode.ERROR,
								message: err.message
							});
							span.recordException(err);
							self._callUserExceptionResponseHook(span, normalizedRequest, err);
							throw err;
						}).finally(() => {
							if (!requestMetadata.isStream) span.end();
						}).then((res) => {
							resolve(res);
						}).catch((err) => reject(err));
					});
				});
				return requestMetadata.isIncoming ? require_utils.bindPromise(handlerPromise, activeContextWithSpan, 2) : handlerPromise;
			};
			return patchedHandler;
		};
	}
	_callOriginalFunction(originalFunction) {
		if (this.getConfig().suppressInternalInstrumentation) return _opentelemetry_api.context.with((0, _opentelemetry_core.suppressTracing)(_opentelemetry_api.context.active()), originalFunction);
		else return originalFunction();
	}
	_updateMetricInstruments() {
		if (!this.servicesExtensions) this.servicesExtensions = new require_ServicesExtensions.ServicesExtensions();
		this.servicesExtensions.updateMetricInstruments(this.meter);
	}
};
exports.AwsInstrumentation = AwsInstrumentation;

//# sourceMappingURL=aws-sdk.cjs.map