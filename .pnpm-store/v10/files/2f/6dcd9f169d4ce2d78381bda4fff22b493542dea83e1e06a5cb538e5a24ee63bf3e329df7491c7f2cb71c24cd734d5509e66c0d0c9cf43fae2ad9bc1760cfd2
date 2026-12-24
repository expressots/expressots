let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_core = require("@opentelemetry/core");
const require_version = require("./version.cjs");
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
let events = require("events");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
const require_utils = require("./utils.cjs");
const require_internal_types = require("./internal-types.cjs");
// src/http.ts
/**
* `node:http` and `node:https` instrumentation for OpenTelemetry
*/
var HttpInstrumentation = class extends _opentelemetry_instrumentation.InstrumentationBase {
	_headerCapture;
	_httpPatched = false;
	_httpsPatched = false;
	constructor(config = {}) {
		super("@opentelemetry/instrumentation-http", require_version.VERSION, config);
		this._headerCapture = this._createHeaderCapture();
	}
	_updateMetricInstruments() {
		this._httpServerDurationHistogram = this.meter.createHistogram(_opentelemetry_semantic_conventions.METRIC_HTTP_SERVER_REQUEST_DURATION, {
			description: "Duration of HTTP server requests.",
			unit: "s",
			valueType: _opentelemetry_api.ValueType.DOUBLE,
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
		this._httpClientDurationHistogram = this.meter.createHistogram(_opentelemetry_semantic_conventions.METRIC_HTTP_CLIENT_REQUEST_DURATION, {
			description: "Duration of HTTP client requests.",
			unit: "s",
			valueType: _opentelemetry_api.ValueType.DOUBLE,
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
		const config = (0, _opentelemetry_instrumentation.readDeclarativeConfig)({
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
		return new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition("http", ["*"], (moduleExports) => {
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
		return new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition("https", ["*"], (moduleExports) => {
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
				if (!Object.prototype.hasOwnProperty.call(serverPrototype, "emit") && (0, _opentelemetry_instrumentation.isWrapped)(emit)) Object.defineProperty(serverPrototype, "emit", {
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
			const responseAttributes = require_utils.getOutgoingRequestAttributesOnResponse(response);
			span.setAttributes(responseAttributes);
			metricAttributes = Object.assign(metricAttributes, require_utils.getOutgoingStableRequestMetricAttributesOnResponse(responseAttributes));
			span.setStatus({ code: require_utils.parseResponseStatus(_opentelemetry_api.SpanKind.CLIENT, response.statusCode) });
			const errorType = require_utils.parseErrorType(_opentelemetry_api.SpanKind.CLIENT, response.statusCode);
			if (errorType !== void 0) span.setAttribute(_opentelemetry_semantic_conventions.ATTR_ERROR_TYPE, errorType);
			if (this.getConfig().responseHook) this._callResponseHook(span, response);
			span.setAttributes(this._headerCapture.client.captureRequestHeaders((header) => request.getHeader(header)));
			span.setAttributes(this._headerCapture.client.captureResponseHeaders((header) => response.headers[header]));
			_opentelemetry_api.context.bind(_opentelemetry_api.context.active(), response);
			const endHandler = () => {
				this._diag.debug("outgoingRequest on end()");
				if (responseFinished) return;
				responseFinished = true;
				if (response.aborted && !response.complete) span.setStatus({ code: _opentelemetry_api.SpanStatusCode.ERROR });
				if (this.getConfig().applyCustomAttributesOnSpan) (0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => this.getConfig().applyCustomAttributesOnSpan(span, request, response), () => {}, true);
				this._closeHttpSpan(span, _opentelemetry_api.SpanKind.CLIENT, startTime, metricAttributes);
			};
			response.on("end", endHandler);
			response.on(events.errorMonitor, (error) => {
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
			this._closeHttpSpan(span, _opentelemetry_api.SpanKind.CLIENT, startTime, metricAttributes);
		});
		request.on(events.errorMonitor, (error) => {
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
			if ((0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => instrumentation.getConfig().ignoreIncomingRequestHook?.(request), (e) => {
				if (e != null) instrumentation._diag.error("caught ignoreIncomingRequestHook error: ", e);
			}, true)) return _opentelemetry_api.context.with((0, _opentelemetry_core.suppressTracing)(_opentelemetry_api.context.active()), () => {
				_opentelemetry_api.context.bind(_opentelemetry_api.context.active(), request);
				_opentelemetry_api.context.bind(_opentelemetry_api.context.active(), response);
				return original.apply(this, [event, ...args]);
			});
			const headers = request.headers;
			const spanAttributes = require_utils.getIncomingRequestAttributes(request, {
				component,
				hookAttributes: instrumentation._callStartSpanHook(request, instrumentation.getConfig().startIncomingSpanHook),
				enableSyntheticSourceDetection: instrumentation.getConfig().enableSyntheticSourceDetection || false,
				redactedQueryParams: instrumentation.getConfig().redactedQueryParamsServer ?? Array.from(require_internal_types.DEFAULT_QUERY_STRINGS_TO_REDACT)
			}, instrumentation._diag);
			Object.assign(spanAttributes, instrumentation._headerCapture.server.captureRequestHeaders((header) => request.headers[header]));
			const spanOptions = {
				kind: _opentelemetry_api.SpanKind.SERVER,
				attributes: spanAttributes
			};
			const startTime = performance.now();
			const metricAttributes = {
				[_opentelemetry_semantic_conventions.ATTR_HTTP_REQUEST_METHOD]: spanAttributes[_opentelemetry_semantic_conventions.ATTR_HTTP_REQUEST_METHOD],
				[_opentelemetry_semantic_conventions.ATTR_URL_SCHEME]: spanAttributes[_opentelemetry_semantic_conventions.ATTR_URL_SCHEME]
			};
			if (spanAttributes[_opentelemetry_semantic_conventions.ATTR_NETWORK_PROTOCOL_VERSION]) metricAttributes[_opentelemetry_semantic_conventions.ATTR_NETWORK_PROTOCOL_VERSION] = spanAttributes[_opentelemetry_semantic_conventions.ATTR_NETWORK_PROTOCOL_VERSION];
			const ctx = _opentelemetry_api.propagation.extract(_opentelemetry_api.ROOT_CONTEXT, headers);
			const span = instrumentation._startHttpSpan(method, spanOptions, ctx);
			const rpcMetadata = {
				type: _opentelemetry_core.RPCType.HTTP,
				span
			};
			return _opentelemetry_api.context.with((0, _opentelemetry_core.setRPCMetadata)(_opentelemetry_api.trace.setSpan(ctx, span), rpcMetadata), () => {
				_opentelemetry_api.context.bind(_opentelemetry_api.context.active(), request);
				_opentelemetry_api.context.bind(_opentelemetry_api.context.active(), response);
				if (instrumentation.getConfig().requestHook) instrumentation._callRequestHook(span, request);
				if (instrumentation.getConfig().responseHook) instrumentation._callResponseHook(span, response);
				let spanEnded = false;
				response.on("close", () => {
					if (spanEnded) return;
					spanEnded = true;
					instrumentation._onServerResponseFinish(request, response, span, metricAttributes, startTime);
				});
				response.on(events.errorMonitor, (err) => {
					if (spanEnded) return;
					spanEnded = true;
					instrumentation._onServerResponseError(span, metricAttributes, startTime, err);
				});
				return (0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => original.apply(this, [event, ...args]), (error) => {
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
			if (!require_utils.isValidOptionsType(options)) return original.apply(this, [options, ...args]);
			const extraOptions = typeof args[0] === "object" && (typeof options === "string" || require_utils.isURLLike(options)) ? args.shift() : void 0;
			const { method, invalidUrl, optionsParsed } = require_utils.getRequestInfo(instrumentation._diag, options, extraOptions);
			if ((0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => instrumentation.getConfig().ignoreOutgoingRequestHook?.(optionsParsed), (e) => {
				if (e != null) instrumentation._diag.error("caught ignoreOutgoingRequestHook error: ", e);
			}, true)) return original.apply(this, [optionsParsed, ...args]);
			const { hostname, port } = require_utils.extractHostnameAndPort(optionsParsed);
			const attributes = require_utils.getOutgoingRequestAttributes(optionsParsed, {
				component,
				port,
				hostname,
				hookAttributes: instrumentation._callStartSpanHook(optionsParsed, instrumentation.getConfig().startOutgoingSpanHook),
				redactedQueryParams: instrumentation.getConfig().redactedQueryParams
			}, instrumentation.getConfig().enableSyntheticSourceDetection || false);
			const startTime = performance.now();
			const metricAttributes = {
				[_opentelemetry_semantic_conventions.ATTR_HTTP_REQUEST_METHOD]: attributes[_opentelemetry_semantic_conventions.ATTR_HTTP_REQUEST_METHOD],
				[_opentelemetry_semantic_conventions.ATTR_SERVER_ADDRESS]: attributes[_opentelemetry_semantic_conventions.ATTR_SERVER_ADDRESS],
				[_opentelemetry_semantic_conventions.ATTR_SERVER_PORT]: attributes[_opentelemetry_semantic_conventions.ATTR_SERVER_PORT]
			};
			if (attributes[_opentelemetry_semantic_conventions.ATTR_HTTP_RESPONSE_STATUS_CODE]) metricAttributes[_opentelemetry_semantic_conventions.ATTR_HTTP_RESPONSE_STATUS_CODE] = attributes[_opentelemetry_semantic_conventions.ATTR_HTTP_RESPONSE_STATUS_CODE];
			if (attributes[_opentelemetry_semantic_conventions.ATTR_NETWORK_PROTOCOL_VERSION]) metricAttributes[_opentelemetry_semantic_conventions.ATTR_NETWORK_PROTOCOL_VERSION] = attributes[_opentelemetry_semantic_conventions.ATTR_NETWORK_PROTOCOL_VERSION];
			const spanOptions = {
				kind: _opentelemetry_api.SpanKind.CLIENT,
				attributes
			};
			const span = instrumentation._startHttpSpan(method, spanOptions);
			const parentContext = _opentelemetry_api.context.active();
			const requestContext = _opentelemetry_api.trace.setSpan(parentContext, span);
			if (!optionsParsed.headers) optionsParsed.headers = {};
			else optionsParsed.headers = Object.assign({}, optionsParsed.headers);
			_opentelemetry_api.propagation.inject(requestContext, optionsParsed.headers);
			return _opentelemetry_api.context.with(requestContext, () => {
				const cb = args[args.length - 1];
				if (typeof cb === "function") args[args.length - 1] = _opentelemetry_api.context.bind(parentContext, cb);
				const request = (0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => {
					if (invalidUrl) return original.apply(this, [options, ...args]);
					else return original.apply(this, [optionsParsed, ...args]);
				}, (error) => {
					if (error) {
						instrumentation._onOutgoingRequestError(span, metricAttributes, startTime, error);
						throw error;
					}
				});
				instrumentation._diag.debug(`${component} instrumentation outgoingRequest`);
				_opentelemetry_api.context.bind(parentContext, request);
				return instrumentation._traceClientRequest(request, span, startTime, metricAttributes);
			});
		};
	}
	_onServerResponseFinish(request, response, span, metricAttributes, startTime) {
		const attributes = require_utils.getIncomingRequestAttributesOnResponse(response);
		metricAttributes = Object.assign(metricAttributes, require_utils.getIncomingStableRequestMetricAttributesOnResponse(attributes));
		span.setAttributes(this._headerCapture.server.captureResponseHeaders((header) => response.getHeader(header)));
		span.setAttributes(attributes).setStatus({ code: require_utils.parseResponseStatus(_opentelemetry_api.SpanKind.SERVER, response.statusCode) });
		const errorType = require_utils.parseErrorType(_opentelemetry_api.SpanKind.SERVER, response.statusCode);
		if (errorType !== void 0) span.setAttribute(_opentelemetry_semantic_conventions.ATTR_ERROR_TYPE, errorType);
		const route = attributes[_opentelemetry_semantic_conventions.ATTR_HTTP_ROUTE];
		if (route) span.updateName(`${request.method || "GET"} ${route}`);
		if (this.getConfig().applyCustomAttributesOnSpan) (0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => this.getConfig().applyCustomAttributesOnSpan(span, request, response), () => {}, true);
		this._closeHttpSpan(span, _opentelemetry_api.SpanKind.SERVER, startTime, metricAttributes);
	}
	_onOutgoingRequestError(span, metricAttributes, startTime, error) {
		require_utils.setSpanWithError(span, error);
		metricAttributes[_opentelemetry_semantic_conventions.ATTR_ERROR_TYPE] = error.name;
		this._closeHttpSpan(span, _opentelemetry_api.SpanKind.CLIENT, startTime, metricAttributes);
	}
	_onServerResponseError(span, metricAttributes, startTime, error) {
		require_utils.setSpanWithError(span, error);
		metricAttributes[_opentelemetry_semantic_conventions.ATTR_ERROR_TYPE] = error.name;
		this._closeHttpSpan(span, _opentelemetry_api.SpanKind.SERVER, startTime, metricAttributes);
	}
	_startHttpSpan(name, options, ctx = _opentelemetry_api.context.active()) {
		const requireParent = options.kind === _opentelemetry_api.SpanKind.CLIENT ? this.getConfig().requireParentforOutgoingSpans : this.getConfig().requireParentforIncomingSpans;
		let span;
		const currentSpan = _opentelemetry_api.trace.getSpan(ctx);
		if (requireParent === true && (!currentSpan || !_opentelemetry_api.trace.isSpanContextValid(currentSpan.spanContext()))) span = _opentelemetry_api.trace.wrapSpanContext(_opentelemetry_api.INVALID_SPAN_CONTEXT);
		else if (requireParent === true && currentSpan?.spanContext().isRemote) span = currentSpan;
		else span = this.tracer.startSpan(name, options, ctx);
		return span;
	}
	_closeHttpSpan(span, spanKind, startTime, metricAttributes) {
		span.end();
		const duration = performance.now() - startTime;
		if (spanKind === _opentelemetry_api.SpanKind.SERVER) this._recordServerDuration(duration, metricAttributes);
		else if (spanKind === _opentelemetry_api.SpanKind.CLIENT) this._recordClientDuration(duration, metricAttributes);
	}
	_callResponseHook(span, response) {
		(0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => this.getConfig().responseHook(span, response), () => {}, true);
	}
	_callRequestHook(span, request) {
		(0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => this.getConfig().requestHook(span, request), () => {}, true);
	}
	_callStartSpanHook(request, hookFunc) {
		if (typeof hookFunc === "function") return (0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => hookFunc(request), () => {}, true);
	}
	_createHeaderCapture() {
		const config = this.getConfig();
		return {
			client: {
				captureRequestHeaders: require_utils.headerCapture("request", config.headersToSpanAttributes?.client?.requestHeaders ?? []),
				captureResponseHeaders: require_utils.headerCapture("response", config.headersToSpanAttributes?.client?.responseHeaders ?? [])
			},
			server: {
				captureRequestHeaders: require_utils.headerCapture("request", config.headersToSpanAttributes?.server?.requestHeaders ?? []),
				captureResponseHeaders: require_utils.headerCapture("response", config.headersToSpanAttributes?.server?.responseHeaders ?? [])
			}
		};
	}
};
exports.HttpInstrumentation = HttpInstrumentation;

//# sourceMappingURL=http.cjs.map