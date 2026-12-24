import { INVALID_SPAN_CONTEXT, ROOT_CONTEXT, SpanKind, SpanStatusCode, ValueType, context, propagation, trace } from "@opentelemetry/api";
import { RPCType, setRPCMetadata, suppressTracing } from "@opentelemetry/core";
import { VERSION } from "./version.mjs";
import { InstrumentationBase, InstrumentationNodeModuleDefinition, isWrapped, readDeclarativeConfig, safeExecuteInTheMiddle } from "@opentelemetry/instrumentation";
import { errorMonitor } from "events";
import { ATTR_ERROR_TYPE, ATTR_HTTP_REQUEST_METHOD, ATTR_HTTP_RESPONSE_STATUS_CODE, ATTR_HTTP_ROUTE, ATTR_NETWORK_PROTOCOL_VERSION, ATTR_SERVER_ADDRESS, ATTR_SERVER_PORT, ATTR_URL_SCHEME, METRIC_HTTP_CLIENT_REQUEST_DURATION, METRIC_HTTP_SERVER_REQUEST_DURATION } from "@opentelemetry/semantic-conventions";
import { extractHostnameAndPort, getIncomingRequestAttributes, getIncomingRequestAttributesOnResponse, getIncomingStableRequestMetricAttributesOnResponse, getOutgoingRequestAttributes, getOutgoingRequestAttributesOnResponse, getOutgoingStableRequestMetricAttributesOnResponse, getRequestInfo, headerCapture, isURLLike, isValidOptionsType, parseErrorType, parseResponseStatus, setSpanWithError } from "./utils.mjs";
import { DEFAULT_QUERY_STRINGS_TO_REDACT } from "./internal-types.mjs";
// src/http.ts
/**
* `node:http` and `node:https` instrumentation for OpenTelemetry
*/
var HttpInstrumentation = class extends InstrumentationBase {
	_headerCapture;
	_httpPatched = false;
	_httpsPatched = false;
	constructor(config = {}) {
		super("@opentelemetry/instrumentation-http", VERSION, config);
		this._headerCapture = this._createHeaderCapture();
	}
	_updateMetricInstruments() {
		this._httpServerDurationHistogram = this.meter.createHistogram(METRIC_HTTP_SERVER_REQUEST_DURATION, {
			description: "Duration of HTTP server requests.",
			unit: "s",
			valueType: ValueType.DOUBLE,
			advice: { explicitBucketBoundaries: [
				.005,
				.01,
				.025,
				.05,
				.075,
				.1,
				.25,
				.5,
				.75,
				1,
				2.5,
				5,
				7.5,
				10
			] }
		});
		this._httpClientDurationHistogram = this.meter.createHistogram(METRIC_HTTP_CLIENT_REQUEST_DURATION, {
			description: "Duration of HTTP client requests.",
			unit: "s",
			valueType: ValueType.DOUBLE,
			advice: { explicitBucketBoundaries: [
				.005,
				.01,
				.025,
				.05,
				.075,
				.1,
				.25,
				.5,
				.75,
				1,
				2.5,
				5,
				7.5,
				10
			] }
		});
	}
	_recordServerDuration(durationMs, attributes) {
		this._httpServerDurationHistogram.record(durationMs / 1e3, attributes);
	}
	_recordClientDuration(durationMs, attributes) {
		this._httpClientDurationHistogram.record(durationMs / 1e3, attributes);
	}
	setConfig(config = {}) {
		super.setConfig(config);
		this._headerCapture = this._createHeaderCapture();
	}
	/**
	* Update the current config (rather than fully *replace* it), with any
	* settings from declarative config. See the "Declarative Configuration"
	* section of the README for the properties this instrumentation supports.
	*/
	setConfigProvider(configProvider) {
		const config = readDeclarativeConfig({
			configProvider,
			instrumentationName: this.instrumentationName,
			generalDomains: ["http"],
			currentConfig: this.getConfig(),
			diag: this._diag,
			reader: (own, general) => ({
				disableIncomingRequestInstrumentation: own.getBoolean("disable_incoming_request_instrumentation"),
				disableOutgoingRequestInstrumentation: own.getBoolean("disable_outgoing_request_instrumentation"),
				requireParentforIncomingSpans: own.getBoolean("require_parent_for_incoming_spans"),
				requireParentforOutgoingSpans: own.getBoolean("require_parent_for_outgoing_spans"),
				redactedQueryParams: own.getStringArray("redacted_query_params"),
				enableSyntheticSourceDetection: own.getBoolean("enable_synthetic_source_detection"),
				headersToSpanAttributes: {
					client: {
						requestHeaders: general.getStringArray("http.client.request_captured_headers"),
						responseHeaders: general.getStringArray("http.client.response_captured_headers")
					},
					server: {
						requestHeaders: general.getStringArray("http.server.request_captured_headers"),
						responseHeaders: general.getStringArray("http.server.response_captured_headers")
					}
				}
			})
		});
		if (Object.keys(config).length > 0) this.setConfig({
			...this.getConfig(),
			...config
		});
	}
	init() {
		return [this._getHttpsInstrumentation(), this._getHttpInstrumentation()];
	}
	_getHttpInstrumentation() {
		return new InstrumentationNodeModuleDefinition("http", ["*"], (moduleExports) => {
			if (this._httpPatched) return moduleExports;
			this._httpPatched = true;
			const isESM = moduleExports[Symbol.toStringTag] === "Module";
			if (!this.getConfig().disableOutgoingRequestInstrumentation) {
				const patchedRequest = this._wrap(moduleExports, "request", this._getPatchOutgoingRequestFunction("http"));
				const patchedGet = this._wrap(moduleExports, "get", this._getPatchOutgoingGetFunction(patchedRequest));
				if (isESM) {
					moduleExports.default.request = patchedRequest;
					moduleExports.default.get = patchedGet;
				}
			}
			if (!this.getConfig().disableIncomingRequestInstrumentation) this._wrap(moduleExports.Server.prototype, "emit", this._getPatchIncomingRequestFunction("http"));
			return moduleExports;
		}, (moduleExports) => {
			this._httpPatched = false;
			if (moduleExports === void 0) return;
			if (!this.getConfig().disableOutgoingRequestInstrumentation) {
				this._unwrap(moduleExports, "request");
				this._unwrap(moduleExports, "get");
			}
			if (!this.getConfig().disableIncomingRequestInstrumentation) this._unwrap(moduleExports.Server.prototype, "emit");
		});
	}
	_getHttpsInstrumentation() {
		return new InstrumentationNodeModuleDefinition("https", ["*"], (moduleExports) => {
			if (this._httpsPatched) return moduleExports;
			this._httpsPatched = true;
			const isESM = moduleExports[Symbol.toStringTag] === "Module";
			if (!this.getConfig().disableOutgoingRequestInstrumentation) {
				const patchedRequest = this._wrap(moduleExports, "request", this._getPatchHttpsOutgoingRequestFunction("https"));
				const patchedGet = this._wrap(moduleExports, "get", this._getPatchHttpsOutgoingGetFunction(patchedRequest));
				if (isESM) {
					moduleExports.default.request = patchedRequest;
					moduleExports.default.get = patchedGet;
				}
			}
			if (!this.getConfig().disableIncomingRequestInstrumentation) {
				const serverPrototype = moduleExports.Server.prototype;
				const emit = serverPrototype.emit;
				if (!Object.prototype.hasOwnProperty.call(serverPrototype, "emit") && isWrapped(emit)) Object.defineProperty(serverPrototype, "emit", {
					value: emit.__original,
					configurable: true,
					writable: true,
					enumerable: false
				});
				this._wrap(serverPrototype, "emit", this._getPatchIncomingRequestFunction("https"));
			}
			return moduleExports;
		}, (moduleExports) => {
			this._httpsPatched = false;
			if (moduleExports === void 0) return;
			if (!this.getConfig().disableOutgoingRequestInstrumentation) {
				this._unwrap(moduleExports, "request");
				this._unwrap(moduleExports, "get");
			}
			if (!this.getConfig().disableIncomingRequestInstrumentation) this._unwrap(moduleExports.Server.prototype, "emit");
		});
	}
	/**
	* Creates spans for incoming requests, restoring spans' context if applied.
	*/
	_getPatchIncomingRequestFunction(component) {
		return (original) => {
			return this._incomingRequestFunction(component, original);
		};
	}
	/**
	* Creates spans for outgoing requests, sending spans' context for distributed
	* tracing.
	*/
	_getPatchOutgoingRequestFunction(component) {
		return (original) => {
			return this._outgoingRequestFunction(component, original);
		};
	}
	_getPatchOutgoingGetFunction(clientRequest) {
		return (_original) => {
			return function outgoingGetRequest(options, ...args) {
				const req = clientRequest(options, ...args);
				req.end();
				return req;
			};
		};
	}
	/** Patches HTTPS outgoing requests */
	_getPatchHttpsOutgoingRequestFunction(component) {
		return (original) => {
			const instrumentation = this;
			return function httpsOutgoingRequest(options, ...args) {
				if (component === "https" && typeof options === "object" && options?.constructor?.name !== "URL") {
					options = Object.assign({}, options);
					instrumentation._setDefaultOptions(options);
				}
				return instrumentation._getPatchOutgoingRequestFunction(component)(original)(options, ...args);
			};
		};
	}
	_setDefaultOptions(options) {
		options.protocol = options.protocol || "https:";
		options.port = options.port || 443;
	}
	/** Patches HTTPS outgoing get requests */
	_getPatchHttpsOutgoingGetFunction(clientRequest) {
		return (original) => {
			const instrumentation = this;
			return function httpsOutgoingRequest(options, ...args) {
				return instrumentation._getPatchOutgoingGetFunction(clientRequest)(original)(options, ...args);
			};
		};
	}
	/**
	* Attach event listeners to a client request to end span and add span attributes.
	*
	* @param request The original request object.
	* @param span representing the current operation
	* @param startTime representing the start time of the request to calculate duration in Metric
	* @param metricAttributes metric attributes for the request duration metric
	*/
	_traceClientRequest(request, span, startTime, metricAttributes) {
		if (this.getConfig().requestHook) this._callRequestHook(span, request);
		/**
		* Determines if the request has errored or the response has ended/errored.
		*/
		let responseFinished = false;
		request.prependListener("response", (response) => {
			this._diag.debug("outgoingRequest on response()");
			if (request.listenerCount("response") <= 1) response.resume();
			const responseAttributes = getOutgoingRequestAttributesOnResponse(response);
			span.setAttributes(responseAttributes);
			metricAttributes = Object.assign(metricAttributes, getOutgoingStableRequestMetricAttributesOnResponse(responseAttributes));
			span.setStatus({ code: parseResponseStatus(SpanKind.CLIENT, response.statusCode) });
			const errorType = parseErrorType(SpanKind.CLIENT, response.statusCode);
			if (errorType !== void 0) span.setAttribute(ATTR_ERROR_TYPE, errorType);
			if (this.getConfig().responseHook) this._callResponseHook(span, response);
			span.setAttributes(this._headerCapture.client.captureRequestHeaders((header) => request.getHeader(header)));
			span.setAttributes(this._headerCapture.client.captureResponseHeaders((header) => response.headers[header]));
			context.bind(context.active(), response);
			const endHandler = () => {
				this._diag.debug("outgoingRequest on end()");
				if (responseFinished) return;
				responseFinished = true;
				if (response.aborted && !response.complete) span.setStatus({ code: SpanStatusCode.ERROR });
				if (this.getConfig().applyCustomAttributesOnSpan) safeExecuteInTheMiddle(() => this.getConfig().applyCustomAttributesOnSpan(span, request, response), () => {}, true);
				this._closeHttpSpan(span, SpanKind.CLIENT, startTime, metricAttributes);
			};
			response.on("end", endHandler);
			response.on(errorMonitor, (error) => {
				this._diag.debug("outgoingRequest on error()", error);
				if (responseFinished) return;
				responseFinished = true;
				this._onOutgoingRequestError(span, metricAttributes, startTime, error);
			});
		});
		request.on("close", () => {
			this._diag.debug("outgoingRequest on request close()");
			if (request.aborted || responseFinished) return;
			responseFinished = true;
			this._closeHttpSpan(span, SpanKind.CLIENT, startTime, metricAttributes);
		});
		request.on(errorMonitor, (error) => {
			this._diag.debug("outgoingRequest on request error()", error);
			if (responseFinished) return;
			responseFinished = true;
			this._onOutgoingRequestError(span, metricAttributes, startTime, error);
		});
		this._diag.debug("http.ClientRequest return request");
		return request;
	}
	_incomingRequestFunction(component, original) {
		const instrumentation = this;
		return function incomingRequest(event, ...args) {
			if (event !== "request") return original.apply(this, [event, ...args]);
			const request = args[0];
			const response = args[1];
			const method = request.method || "GET";
			instrumentation._diag.debug(`${component} instrumentation incomingRequest`);
			if (safeExecuteInTheMiddle(() => instrumentation.getConfig().ignoreIncomingRequestHook?.(request), (e) => {
				if (e != null) instrumentation._diag.error("caught ignoreIncomingRequestHook error: ", e);
			}, true)) return context.with(suppressTracing(context.active()), () => {
				context.bind(context.active(), request);
				context.bind(context.active(), response);
				return original.apply(this, [event, ...args]);
			});
			const headers = request.headers;
			const spanAttributes = getIncomingRequestAttributes(request, {
				component,
				hookAttributes: instrumentation._callStartSpanHook(request, instrumentation.getConfig().startIncomingSpanHook),
				enableSyntheticSourceDetection: instrumentation.getConfig().enableSyntheticSourceDetection || false,
				redactedQueryParams: instrumentation.getConfig().redactedQueryParamsServer ?? Array.from(DEFAULT_QUERY_STRINGS_TO_REDACT)
			}, instrumentation._diag);
			Object.assign(spanAttributes, instrumentation._headerCapture.server.captureRequestHeaders((header) => request.headers[header]));
			const spanOptions = {
				kind: SpanKind.SERVER,
				attributes: spanAttributes
			};
			const startTime = performance.now();
			const metricAttributes = {
				[ATTR_HTTP_REQUEST_METHOD]: spanAttributes[ATTR_HTTP_REQUEST_METHOD],
				[ATTR_URL_SCHEME]: spanAttributes[ATTR_URL_SCHEME]
			};
			if (spanAttributes[ATTR_NETWORK_PROTOCOL_VERSION]) metricAttributes[ATTR_NETWORK_PROTOCOL_VERSION] = spanAttributes[ATTR_NETWORK_PROTOCOL_VERSION];
			const ctx = propagation.extract(ROOT_CONTEXT, headers);
			const span = instrumentation._startHttpSpan(method, spanOptions, ctx);
			const rpcMetadata = {
				type: RPCType.HTTP,
				span
			};
			return context.with(setRPCMetadata(trace.setSpan(ctx, span), rpcMetadata), () => {
				context.bind(context.active(), request);
				context.bind(context.active(), response);
				if (instrumentation.getConfig().requestHook) instrumentation._callRequestHook(span, request);
				if (instrumentation.getConfig().responseHook) instrumentation._callResponseHook(span, response);
				let spanEnded = false;
				response.on("close", () => {
					if (spanEnded) return;
					spanEnded = true;
					instrumentation._onServerResponseFinish(request, response, span, metricAttributes, startTime);
				});
				response.on(errorMonitor, (err) => {
					if (spanEnded) return;
					spanEnded = true;
					instrumentation._onServerResponseError(span, metricAttributes, startTime, err);
				});
				return safeExecuteInTheMiddle(() => original.apply(this, [event, ...args]), (error) => {
					if (error) {
						if (!spanEnded) {
							spanEnded = true;
							instrumentation._onServerResponseError(span, metricAttributes, startTime, error);
						}
						throw error;
					}
				});
			});
		};
	}
	_outgoingRequestFunction(component, original) {
		const instrumentation = this;
		return function outgoingRequest(options, ...args) {
			if (!isValidOptionsType(options)) return original.apply(this, [options, ...args]);
			const extraOptions = typeof args[0] === "object" && (typeof options === "string" || isURLLike(options)) ? args.shift() : void 0;
			const { method, invalidUrl, optionsParsed } = getRequestInfo(instrumentation._diag, options, extraOptions);
			if (safeExecuteInTheMiddle(() => instrumentation.getConfig().ignoreOutgoingRequestHook?.(optionsParsed), (e) => {
				if (e != null) instrumentation._diag.error("caught ignoreOutgoingRequestHook error: ", e);
			}, true)) return original.apply(this, [optionsParsed, ...args]);
			const { hostname, port } = extractHostnameAndPort(optionsParsed);
			const attributes = getOutgoingRequestAttributes(optionsParsed, {
				component,
				port,
				hostname,
				hookAttributes: instrumentation._callStartSpanHook(optionsParsed, instrumentation.getConfig().startOutgoingSpanHook),
				redactedQueryParams: instrumentation.getConfig().redactedQueryParams
			}, instrumentation.getConfig().enableSyntheticSourceDetection || false);
			const startTime = performance.now();
			const metricAttributes = {
				[ATTR_HTTP_REQUEST_METHOD]: attributes[ATTR_HTTP_REQUEST_METHOD],
				[ATTR_SERVER_ADDRESS]: attributes[ATTR_SERVER_ADDRESS],
				[ATTR_SERVER_PORT]: attributes[ATTR_SERVER_PORT]
			};
			if (attributes[ATTR_HTTP_RESPONSE_STATUS_CODE]) metricAttributes[ATTR_HTTP_RESPONSE_STATUS_CODE] = attributes[ATTR_HTTP_RESPONSE_STATUS_CODE];
			if (attributes[ATTR_NETWORK_PROTOCOL_VERSION]) metricAttributes[ATTR_NETWORK_PROTOCOL_VERSION] = attributes[ATTR_NETWORK_PROTOCOL_VERSION];
			const spanOptions = {
				kind: SpanKind.CLIENT,
				attributes
			};
			const span = instrumentation._startHttpSpan(method, spanOptions);
			const parentContext = context.active();
			const requestContext = trace.setSpan(parentContext, span);
			if (!optionsParsed.headers) optionsParsed.headers = {};
			else optionsParsed.headers = Object.assign({}, optionsParsed.headers);
			propagation.inject(requestContext, optionsParsed.headers);
			return context.with(requestContext, () => {
				const cb = args[args.length - 1];
				if (typeof cb === "function") args[args.length - 1] = context.bind(parentContext, cb);
				const request = safeExecuteInTheMiddle(() => {
					if (invalidUrl) return original.apply(this, [options, ...args]);
					else return original.apply(this, [optionsParsed, ...args]);
				}, (error) => {
					if (error) {
						instrumentation._onOutgoingRequestError(span, metricAttributes, startTime, error);
						throw error;
					}
				});
				instrumentation._diag.debug(`${component} instrumentation outgoingRequest`);
				context.bind(parentContext, request);
				return instrumentation._traceClientRequest(request, span, startTime, metricAttributes);
			});
		};
	}
	_onServerResponseFinish(request, response, span, metricAttributes, startTime) {
		const attributes = getIncomingRequestAttributesOnResponse(response);
		metricAttributes = Object.assign(metricAttributes, getIncomingStableRequestMetricAttributesOnResponse(attributes));
		span.setAttributes(this._headerCapture.server.captureResponseHeaders((header) => response.getHeader(header)));
		span.setAttributes(attributes).setStatus({ code: parseResponseStatus(SpanKind.SERVER, response.statusCode) });
		const errorType = parseErrorType(SpanKind.SERVER, response.statusCode);
		if (errorType !== void 0) span.setAttribute(ATTR_ERROR_TYPE, errorType);
		const route = attributes[ATTR_HTTP_ROUTE];
		if (route) span.updateName(`${request.method || "GET"} ${route}`);
		if (this.getConfig().applyCustomAttributesOnSpan) safeExecuteInTheMiddle(() => this.getConfig().applyCustomAttributesOnSpan(span, request, response), () => {}, true);
		this._closeHttpSpan(span, SpanKind.SERVER, startTime, metricAttributes);
	}
	_onOutgoingRequestError(span, metricAttributes, startTime, error) {
		setSpanWithError(span, error);
		metricAttributes[ATTR_ERROR_TYPE] = error.name;
		this._closeHttpSpan(span, SpanKind.CLIENT, startTime, metricAttributes);
	}
	_onServerResponseError(span, metricAttributes, startTime, error) {
		setSpanWithError(span, error);
		metricAttributes[ATTR_ERROR_TYPE] = error.name;
		this._closeHttpSpan(span, SpanKind.SERVER, startTime, metricAttributes);
	}
	_startHttpSpan(name, options, ctx = context.active()) {
		const requireParent = options.kind === SpanKind.CLIENT ? this.getConfig().requireParentforOutgoingSpans : this.getConfig().requireParentforIncomingSpans;
		let span;
		const currentSpan = trace.getSpan(ctx);
		if (requireParent === true && (!currentSpan || !trace.isSpanContextValid(currentSpan.spanContext()))) span = trace.wrapSpanContext(INVALID_SPAN_CONTEXT);
		else if (requireParent === true && currentSpan?.spanContext().isRemote) span = currentSpan;
		else span = this.tracer.startSpan(name, options, ctx);
		return span;
	}
	_closeHttpSpan(span, spanKind, startTime, metricAttributes) {
		span.end();
		const duration = performance.now() - startTime;
		if (spanKind === SpanKind.SERVER) this._recordServerDuration(duration, metricAttributes);
		else if (spanKind === SpanKind.CLIENT) this._recordClientDuration(duration, metricAttributes);
	}
	_callResponseHook(span, response) {
		safeExecuteInTheMiddle(() => this.getConfig().responseHook(span, response), () => {}, true);
	}
	_callRequestHook(span, request) {
		safeExecuteInTheMiddle(() => this.getConfig().requestHook(span, request), () => {}, true);
	}
	_callStartSpanHook(request, hookFunc) {
		if (typeof hookFunc === "function") return safeExecuteInTheMiddle(() => hookFunc(request), () => {}, true);
	}
	_createHeaderCapture() {
		const config = this.getConfig();
		return {
			client: {
				captureRequestHeaders: headerCapture("request", config.headersToSpanAttributes?.client?.requestHeaders ?? []),
				captureResponseHeaders: headerCapture("response", config.headersToSpanAttributes?.client?.responseHeaders ?? [])
			},
			server: {
				captureRequestHeaders: headerCapture("request", config.headersToSpanAttributes?.server?.requestHeaders ?? []),
				captureResponseHeaders: headerCapture("response", config.headersToSpanAttributes?.server?.responseHeaders ?? [])
			}
		};
	}
};
export { HttpInstrumentation };

//# sourceMappingURL=http.mjs.map