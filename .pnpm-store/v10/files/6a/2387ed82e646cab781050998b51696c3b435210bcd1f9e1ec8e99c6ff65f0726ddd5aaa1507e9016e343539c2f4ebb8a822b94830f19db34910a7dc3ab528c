"use strict";
const require_runtime = require("./_virtual/_rolldown/runtime.cjs");
const require_version = require("./version.cjs");
const require_redact_url = require("./redact-url.cjs");
let diagnostics_channel = require("diagnostics_channel");
diagnostics_channel = require_runtime.__toESM(diagnostics_channel);
let url = require("url");
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_core = require("@opentelemetry/core");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
// src/undici.ts
/** @knipignore */
var UndiciInstrumentation = class extends _opentelemetry_instrumentation.InstrumentationBase {
	_recordFromReq = /* @__PURE__ */ new WeakMap();
	constructor(config = {}) {
		super(require_version.PACKAGE_NAME, require_version.PACKAGE_VERSION, config);
	}
	/** Merges settings from declarative config into the current config. */
	setConfigProvider(configProvider) {
		const config = (0, _opentelemetry_instrumentation.readDeclarativeConfig)({
			configProvider,
			instrumentationName: this.instrumentationName,
			currentConfig: this.getConfig(),
			diag: this._diag,
			reader: (own, general) => ({
				requireParentforSpans: own.getBoolean("require_parent_for_spans"),
				headersToSpanAttributes: {
					requestHeaders: general.getStringArray("http.client.request_captured_headers"),
					responseHeaders: general.getStringArray("http.client.response_captured_headers")
				}
			})
		});
		if (Object.keys(config).length > 0) this.setConfig({
			...this.getConfig(),
			...config
		});
	}
	init() {}
	disable() {
		super.disable();
		this._channelSubs.forEach((sub) => sub.unsubscribe());
		this._channelSubs.length = 0;
	}
	enable() {
		super.enable();
		this._channelSubs = this._channelSubs || [];
		if (this._channelSubs.length > 0) return;
		this.subscribeToChannel("undici:request:create", this.onRequestCreated.bind(this));
		this.subscribeToChannel("undici:client:sendHeaders", this.onRequestHeaders.bind(this));
		this.subscribeToChannel("undici:request:headers", this.onResponseHeaders.bind(this));
		this.subscribeToChannel("undici:request:trailers", this.onDone.bind(this));
		this.subscribeToChannel("undici:request:error", this.onError.bind(this));
	}
	_updateMetricInstruments() {
		this._httpClientDurationHistogram = this.meter.createHistogram(_opentelemetry_semantic_conventions.METRIC_HTTP_CLIENT_REQUEST_DURATION, {
			description: "Measures the duration of outbound HTTP requests.",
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
	subscribeToChannel(diagnosticChannel, onMessage) {
		diagnostics_channel.subscribe(diagnosticChannel, onMessage);
		const unsubscribe = () => diagnostics_channel.unsubscribe(diagnosticChannel, onMessage);
		this._channelSubs.push({
			name: diagnosticChannel,
			unsubscribe
		});
	}
	parseRequestHeaders(request) {
		const result = /* @__PURE__ */ new Map();
		if (Array.isArray(request.headers)) for (let i = 0; i < request.headers.length; i += 2) {
			const key = request.headers[i];
			const value = request.headers[i + 1];
			if (typeof key === "string") result.set(key.toLowerCase(), value);
		}
		else if (typeof request.headers === "string") {
			const headers = request.headers.split("\r\n");
			for (const line of headers) {
				if (!line) continue;
				const colonIndex = line.indexOf(":");
				if (colonIndex === -1) continue;
				const key = line.substring(0, colonIndex).toLowerCase();
				const value = line.substring(colonIndex + 1).trim();
				const allValues = result.get(key);
				if (allValues && Array.isArray(allValues)) allValues.push(value);
				else if (allValues) result.set(key, [allValues, value]);
				else result.set(key, value);
			}
		}
		return result;
	}
	onRequestCreated({ request }) {
		const config = this.getConfig();
		const enabled = config.enabled !== false;
		if ((0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => !enabled || request.method === "CONNECT" || config.ignoreRequestHook?.(request), (e) => e && this._diag.error("caught ignoreRequestHook error: ", e), true)) return;
		const startTime = (0, _opentelemetry_core.hrTime)();
		let requestUrl;
		try {
			requestUrl = new url.URL(request.path, request.origin);
		} catch (err) {
			this._diag.warn("could not determine url.full:", err);
			return;
		}
		const urlScheme = requestUrl.protocol.replace(":", "");
		const requestMethod = this.getRequestMethod(request.method);
		const attributes = {
			[_opentelemetry_semantic_conventions.ATTR_HTTP_REQUEST_METHOD]: requestMethod,
			[_opentelemetry_semantic_conventions.ATTR_HTTP_REQUEST_METHOD_ORIGINAL]: request.method,
			[_opentelemetry_semantic_conventions.ATTR_URL_FULL]: require_redact_url.redactUrl(requestUrl.toString()),
			[_opentelemetry_semantic_conventions.ATTR_URL_PATH]: requestUrl.pathname,
			[_opentelemetry_semantic_conventions.ATTR_URL_SCHEME]: urlScheme
		};
		if (requestUrl.search) attributes[_opentelemetry_semantic_conventions.ATTR_URL_QUERY] = require_redact_url.redactQueryString(requestUrl.search.slice(1));
		const schemePorts = {
			https: "443",
			http: "80"
		};
		const serverAddress = requestUrl.hostname;
		const serverPort = requestUrl.port || schemePorts[urlScheme];
		attributes[_opentelemetry_semantic_conventions.ATTR_SERVER_ADDRESS] = serverAddress;
		if (serverPort && !isNaN(Number(serverPort))) attributes[_opentelemetry_semantic_conventions.ATTR_SERVER_PORT] = Number(serverPort);
		const userAgentValues = this.parseRequestHeaders(request).get("user-agent");
		if (userAgentValues) {
			const userAgent = Array.isArray(userAgentValues) ? userAgentValues[userAgentValues.length - 1] : userAgentValues;
			attributes[_opentelemetry_semantic_conventions.ATTR_USER_AGENT_ORIGINAL] = userAgent;
		}
		const hookAttributes = (0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => config.startSpanHook?.(request), (e) => e && this._diag.error("caught startSpanHook error: ", e), true);
		if (hookAttributes) Object.entries(hookAttributes).forEach(([key, val]) => {
			attributes[key] = val;
		});
		const activeCtx = _opentelemetry_api.context.active();
		const currentSpan = _opentelemetry_api.trace.getSpan(activeCtx);
		let span;
		if (config.requireParentforSpans && (!currentSpan || !_opentelemetry_api.trace.isSpanContextValid(currentSpan.spanContext()))) span = _opentelemetry_api.trace.wrapSpanContext(_opentelemetry_api.INVALID_SPAN_CONTEXT);
		else span = this.tracer.startSpan(requestMethod === "_OTHER" ? "HTTP" : requestMethod, {
			kind: _opentelemetry_api.SpanKind.CLIENT,
			attributes
		}, activeCtx);
		(0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => config.requestHook?.(span, request), (e) => e && this._diag.error("caught requestHook error: ", e), true);
		const requestContext = _opentelemetry_api.trace.setSpan(_opentelemetry_api.context.active(), span);
		const addedHeaders = {};
		_opentelemetry_api.propagation.inject(requestContext, addedHeaders);
		const headerEntries = Object.entries(addedHeaders);
		for (let i = 0; i < headerEntries.length; i++) {
			const [k, v] = headerEntries[i];
			if (typeof request.addHeader === "function") request.addHeader(k, v);
			else if (typeof request.headers === "string") request.headers += `${k}: ${v}\r\n`;
			else if (Array.isArray(request.headers)) request.headers.push(k, v);
		}
		this._recordFromReq.set(request, {
			span,
			attributes,
			startTime
		});
	}
	onRequestHeaders({ request, socket }) {
		const record = this._recordFromReq.get(request);
		if (!record) return;
		const config = this.getConfig();
		const { span } = record;
		const { remoteAddress, remotePort, alpnProtocol } = socket;
		const spanAttributes = {
			[_opentelemetry_semantic_conventions.ATTR_NETWORK_PEER_ADDRESS]: remoteAddress,
			[_opentelemetry_semantic_conventions.ATTR_NETWORK_PEER_PORT]: remotePort,
			[_opentelemetry_semantic_conventions.ATTR_NETWORK_PROTOCOL_VERSION]: alpnProtocol === "h2" ? "2" : "1.1"
		};
		if (config.headersToSpanAttributes?.requestHeaders) {
			const headersToAttribs = new Set(config.headersToSpanAttributes.requestHeaders.map((n) => n.toLowerCase()));
			const headersMap = this.parseRequestHeaders(request);
			for (const [name, value] of headersMap.entries()) if (headersToAttribs.has(name)) {
				const attrValue = Array.isArray(value) ? value : [value];
				spanAttributes[`http.request.header.${name}`] = attrValue;
			}
		}
		span.setAttributes(spanAttributes);
		record.attributes = Object.assign(record.attributes, spanAttributes);
	}
	onResponseHeaders({ request, response }) {
		const record = this._recordFromReq.get(request);
		if (!record) return;
		const { span, attributes } = record;
		const isError = response.statusCode >= 400;
		const spanAttributes = { [_opentelemetry_semantic_conventions.ATTR_HTTP_RESPONSE_STATUS_CODE]: response.statusCode };
		if (isError) spanAttributes[_opentelemetry_semantic_conventions.ATTR_ERROR_TYPE] = String(response.statusCode);
		const config = this.getConfig();
		(0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => config.responseHook?.(span, {
			request,
			response
		}), (e) => e && this._diag.error("caught responseHook error: ", e), true);
		if (config.headersToSpanAttributes?.responseHeaders) {
			const headersToAttribs = /* @__PURE__ */ new Set();
			config.headersToSpanAttributes?.responseHeaders.forEach((name) => headersToAttribs.add(name.toLowerCase()));
			for (let idx = 0; idx < response.headers.length; idx = idx + 2) {
				const name = response.headers[idx].toString().toLowerCase();
				const value = response.headers[idx + 1];
				if (headersToAttribs.has(name)) {
					const attrName = `http.response.header.${name}`;
					if (!Object.hasOwn(spanAttributes, attrName)) spanAttributes[attrName] = [value.toString()];
					else spanAttributes[attrName].push(value.toString());
				}
			}
		}
		span.setAttributes(spanAttributes);
		span.setStatus({ code: isError ? _opentelemetry_api.SpanStatusCode.ERROR : _opentelemetry_api.SpanStatusCode.UNSET });
		record.attributes = Object.assign(attributes, spanAttributes);
	}
	onDone({ request }) {
		const record = this._recordFromReq.get(request);
		if (!record) return;
		const { span, attributes, startTime } = record;
		span.end();
		this._recordFromReq.delete(request);
		this.recordRequestDuration(attributes, startTime);
	}
	onError({ request, error }) {
		const record = this._recordFromReq.get(request);
		if (!record) return;
		const { span, attributes, startTime } = record;
		if (error.name === "AbortError" || typeof DOMException !== "undefined" && error instanceof DOMException && error.code === DOMException.ABORT_ERR) span.end();
		else {
			const errorType = error.code || error.name || "Error";
			attributes[_opentelemetry_semantic_conventions.ATTR_ERROR_TYPE] = errorType;
			span.setAttribute(_opentelemetry_semantic_conventions.ATTR_ERROR_TYPE, errorType);
			span.recordException(error);
			span.setStatus({
				code: _opentelemetry_api.SpanStatusCode.ERROR,
				message: error.message
			});
			span.end();
		}
		this._recordFromReq.delete(request);
		this.recordRequestDuration(attributes, startTime);
	}
	recordRequestDuration(attributes, startTime) {
		const metricsAttributes = {};
		[
			_opentelemetry_semantic_conventions.ATTR_HTTP_RESPONSE_STATUS_CODE,
			_opentelemetry_semantic_conventions.ATTR_HTTP_REQUEST_METHOD,
			_opentelemetry_semantic_conventions.ATTR_SERVER_ADDRESS,
			_opentelemetry_semantic_conventions.ATTR_SERVER_PORT,
			_opentelemetry_semantic_conventions.ATTR_URL_SCHEME,
			_opentelemetry_semantic_conventions.ATTR_ERROR_TYPE,
			_opentelemetry_semantic_conventions.ATTR_NETWORK_PROTOCOL_VERSION
		].forEach((key) => {
			if (key in attributes) metricsAttributes[key] = attributes[key];
		});
		const durationSeconds = (0, _opentelemetry_core.hrTimeToMilliseconds)((0, _opentelemetry_core.hrTimeDuration)(startTime, (0, _opentelemetry_core.hrTime)())) / 1e3;
		this._httpClientDurationHistogram.record(durationSeconds, metricsAttributes);
	}
	getRequestMethod(original) {
		if (original.toUpperCase() in {
			CONNECT: true,
			OPTIONS: true,
			HEAD: true,
			GET: true,
			POST: true,
			PUT: true,
			PATCH: true,
			DELETE: true,
			TRACE: true,
			QUERY: true
		}) return original.toUpperCase();
		return "_OTHER";
	}
};
exports.UndiciInstrumentation = UndiciInstrumentation;

//# sourceMappingURL=undici.cjs.map