let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
const require_semconv = require("./semconv.cjs");
let _opentelemetry_core = require("@opentelemetry/core");
const require_internal_types = require("./internal-types.cjs");
let forwarded_parse = require("forwarded-parse");
// src/utils.ts
const defaultQueryStringsToRedact = Array.from(require_internal_types.DEFAULT_QUERY_STRINGS_TO_REDACT);
/**
* Coerce a value to a port number. Returns the port when it is an integer in
* [0, 65535], or undefined otherwise.
*/
function parsePort(value) {
	if (value == null) return void 0;
	const port = Number(value);
	if (Number.isInteger(port) && port >= 0 && port <= 65535) return port;
}
/**
* Redacts sensitive query parameters from a query string (without leading '?').
* Returns the input unchanged if it cannot be parsed.
*/
const redactQueryString = (searchParams, paramsToRedact) => {
	const params = new URLSearchParams(searchParams);
	for (const param of paramsToRedact) if (params.has(param)) params.set(param, require_internal_types.STR_REDACTED);
	return params.toString();
};
/**
* Get an absolute url
*/
const getAbsoluteUrl = (requestUrl, headers, fallbackProtocol = "http:", redactedQueryParams = Array.from(require_internal_types.DEFAULT_QUERY_STRINGS_TO_REDACT)) => {
	const reqUrlObject = requestUrl || {};
	const protocol = reqUrlObject.protocol || fallbackProtocol;
	const port = (reqUrlObject.port || "").toString();
	let path = reqUrlObject.path || "/";
	let host = typeof reqUrlObject.host === "string" && reqUrlObject.host || typeof reqUrlObject.hostname === "string" && reqUrlObject.hostname || typeof headers.host === "string" && headers.host || "localhost";
	if (host.indexOf(":") === -1 && port && port !== "80" && port !== "443") host += `:${port}`;
	if (typeof path === "string" && path.includes("?")) try {
		const parsedUrl = new URL(path, "http://localhost");
		const redacted = redactQueryString(parsedUrl.searchParams, redactedQueryParams);
		path = `${parsedUrl.pathname}?${redacted}`;
	} catch {}
	return `${protocol}//${reqUrlObject.auth ? `${require_internal_types.STR_REDACTED}:${require_internal_types.STR_REDACTED}@` : ""}${host}${path}`;
};
/**
* Parse status code from HTTP response. [More details](https://github.com/open-telemetry/opentelemetry-specification/blob/master/specification/data-http.md#status)
*/
const parseResponseStatus = (kind, statusCode) => {
	const upperBound = kind === _opentelemetry_api.SpanKind.CLIENT ? 400 : 500;
	if (statusCode && statusCode >= 100 && statusCode < upperBound) return _opentelemetry_api.SpanStatusCode.UNSET;
	return _opentelemetry_api.SpanStatusCode.ERROR;
};
/**
* Returns the `error.type` value for a response status code, or undefined when
* the code is not an error for this span kind. Semconv asks for the status code
* as a string once a response was received.
*/
const parseErrorType = (kind, statusCode) => {
	const lowerBound = kind === _opentelemetry_api.SpanKind.CLIENT ? 400 : 500;
	if (typeof statusCode === "number" && statusCode >= lowerBound && statusCode < 600) return String(statusCode);
};
/**
* Sets the span with the error passed in params
* @param {Span} span the span that need to be set
* @param {Error} error error that will be set to span
*/
const setSpanWithError = (span, error) => {
	const message = error.message;
	span.setAttribute(_opentelemetry_semantic_conventions.ATTR_ERROR_TYPE, error.name);
	span.setStatus({
		code: _opentelemetry_api.SpanStatusCode.ERROR,
		message
	});
	span.recordException(error);
};
/**
* Mimics Node.js conversion of URL strings to RequestOptions expected by
* `http.request` and `https.request` APIs.
*
* See https://github.com/nodejs/node/blob/2505e217bba05fc581b572c685c5cf280a16c5a3/lib/internal/url.js#L1415-L1437
*
* @param stringUrl
* @throws TypeError if the URL is not valid.
*/
function stringUrlToHttpOptions(stringUrl) {
	const { hostname, pathname, port, username, password, search, protocol, hash, href, origin, host } = new URL(stringUrl);
	const options = {
		protocol,
		hostname: hostname && hostname[0] === "[" ? hostname.slice(1, -1) : hostname,
		hash,
		search,
		pathname,
		path: `${pathname || ""}${search || ""}`,
		href,
		origin,
		host
	};
	if (port !== "") options.port = Number(port);
	if (username || password) options.auth = `${decodeURIComponent(username)}:${decodeURIComponent(password)}`;
	return options;
}
/**
* Mirrors how Node.js detects WHATWG `URL` objects passed to `http.request`
* and `https.request`: by shape rather than by `instanceof`, so that URL
* objects from other realms (e.g. `vm` contexts) or WHATWG URL polyfills are
* handled the same way Node.js handles them.
*
* This mirrors Node's `isURL()` predicate exactly. The `auth`/`path` guards
* matter: they keep options objects and legacy `url.parse()` results (both
* carry `path`) off the URL code path.
*
* See https://github.com/nodejs/node/blob/2505e217bba05fc581b572c685c5cf280a16c5a3/lib/internal/url.js#L756-L773
*/
const isURLLike = (value) => {
	const candidate = value;
	return Boolean(candidate?.href && candidate.protocol && candidate.auth === void 0 && candidate.path === void 0);
};
/**
* Makes sure options is an url object
* return an object with default value and parsed options
* @param logger component logger
* @param options original options for the request
* @param [extraOptions] additional options for the request
*/
const getRequestInfo = (logger, options, extraOptions) => {
	let pathname;
	let origin;
	let optionsParsed;
	let invalidUrl = false;
	if (typeof options === "string") {
		try {
			const convertedOptions = stringUrlToHttpOptions(options);
			optionsParsed = convertedOptions;
			pathname = convertedOptions.pathname || "/";
		} catch (e) {
			invalidUrl = true;
			logger.verbose("Unable to parse URL provided to HTTP request, using fallback to determine path. Original error:", e);
			optionsParsed = { path: options };
			pathname = optionsParsed.path || "/";
		}
		origin = `${optionsParsed.protocol || "http:"}//${optionsParsed.host}`;
		if (extraOptions !== void 0) Object.assign(optionsParsed, extraOptions);
	} else if (isURLLike(options)) {
		optionsParsed = {
			protocol: options.protocol,
			hostname: typeof options.hostname === "string" && options.hostname.startsWith("[") ? options.hostname.slice(1, -1) : options.hostname,
			path: `${options.pathname || ""}${options.search || ""}`
		};
		if (options.port !== "") optionsParsed.port = Number(options.port);
		if (options.username || options.password) optionsParsed.auth = `${options.username}:${options.password}`;
		pathname = options.pathname;
		origin = options.origin;
		if (extraOptions !== void 0) Object.assign(optionsParsed, extraOptions);
	} else {
		optionsParsed = Object.assign({ protocol: options.host ? "http:" : void 0 }, options);
		const hostname = optionsParsed.host || (optionsParsed.port != null ? `${optionsParsed.hostname}${optionsParsed.port}` : optionsParsed.hostname);
		origin = `${optionsParsed.protocol || "http:"}//${hostname}`;
		pathname = options.pathname;
		if (!pathname && optionsParsed.path) try {
			pathname = new URL(optionsParsed.path, origin).pathname || "/";
		} catch {
			pathname = "/";
		}
	}
	const method = optionsParsed.method && typeof optionsParsed.method === "string" ? optionsParsed.method.toUpperCase() : "GET";
	return {
		origin,
		pathname,
		method,
		optionsParsed,
		invalidUrl
	};
};
/**
* Makes sure options is of type string or object
* @param options for the request
*/
const isValidOptionsType = (options) => {
	if (!options) return false;
	const type = typeof options;
	return type === "string" || type === "object" && !Array.isArray(options);
};
const extractHostnameAndPort = (requestOptions) => {
	const optionsHostname = typeof requestOptions.hostname === "string" ? requestOptions.hostname : void 0;
	const optionsHost = typeof requestOptions.host === "string" ? requestOptions.host : void 0;
	const optionsPort = typeof requestOptions.port === "string" || typeof requestOptions.port === "number" ? requestOptions.port : void 0;
	if (optionsHostname && optionsPort) return {
		hostname: optionsHostname,
		port: optionsPort
	};
	const matches = optionsHost?.match(/^([^:/ ]+)(:\d{1,5})?/) || null;
	const hostname = optionsHostname || (matches === null ? "localhost" : matches[1]);
	let port = optionsPort;
	if (!port) {
		if (matches && matches[2]) port = matches[2].substring(1);
		else port = requestOptions.protocol === "https:" ? "443" : "80";
	}
	return {
		hostname,
		port
	};
};
/**
* Returns outgoing request attributes scoped to the options passed to the request
* @param {ParsedRequestOptions} requestOptions the same options used to make the request
* @param {{ component: string, hostname: string, hookAttributes?: Attributes }} options used to pass data needed to create attributes
*/
const getOutgoingRequestAttributes = (requestOptions, options, enableSyntheticSourceDetection) => {
	const hostname = options.hostname;
	const port = options.port;
	const method = requestOptions.method ?? "GET";
	const normalizedMethod = normalizeMethod(method);
	const headers = requestOptions.headers || {};
	const userAgent = headers["user-agent"];
	const urlFull = getAbsoluteUrl(requestOptions, headers, `${options.component}:`, options.redactedQueryParams);
	const attributes = {
		[_opentelemetry_semantic_conventions.ATTR_HTTP_REQUEST_METHOD]: normalizedMethod,
		[_opentelemetry_semantic_conventions.ATTR_SERVER_ADDRESS]: hostname,
		[_opentelemetry_semantic_conventions.ATTR_URL_FULL]: urlFull,
		[_opentelemetry_semantic_conventions.ATTR_USER_AGENT_ORIGINAL]: userAgent
	};
	const parsedPort = parsePort(port);
	if (parsedPort !== void 0) attributes[_opentelemetry_semantic_conventions.ATTR_SERVER_PORT] = parsedPort;
	if (method !== normalizedMethod) attributes[_opentelemetry_semantic_conventions.ATTR_HTTP_REQUEST_METHOD_ORIGINAL] = method;
	if (enableSyntheticSourceDetection && userAgent) attributes[require_semconv.ATTR_USER_AGENT_SYNTHETIC_TYPE] = getSyntheticType(userAgent);
	return Object.assign(attributes, options.hookAttributes);
};
/**
* Returns the type of synthetic source based on the user agent
* @param {OutgoingHttpHeader} userAgent the user agent string
*/
const getSyntheticType = (userAgent) => {
	const userAgentString = String(userAgent).toLowerCase();
	for (const name of require_internal_types.SYNTHETIC_TEST_NAMES) if (userAgentString.includes(name)) return require_semconv.USER_AGENT_SYNTHETIC_TYPE_VALUE_TEST;
	for (const name of require_internal_types.SYNTHETIC_BOT_NAMES) if (userAgentString.includes(name)) return "bot";
};
/**
* Returns outgoing request attributes scoped to the response data
* @param {IncomingMessage} response the response object
*/
const getOutgoingRequestAttributesOnResponse = (response) => {
	const { statusCode, socket } = response;
	const attributes = {};
	if (statusCode != null) attributes[_opentelemetry_semantic_conventions.ATTR_HTTP_RESPONSE_STATUS_CODE] = statusCode;
	if (socket) {
		const { remoteAddress, remotePort } = socket;
		attributes[_opentelemetry_semantic_conventions.ATTR_NETWORK_PEER_ADDRESS] = remoteAddress;
		attributes[_opentelemetry_semantic_conventions.ATTR_NETWORK_PEER_PORT] = remotePort;
		attributes[_opentelemetry_semantic_conventions.ATTR_NETWORK_PROTOCOL_VERSION] = response.httpVersion;
	}
	return attributes;
};
/**
* Returns outgoing request Metric attributes scoped to the response data
* @param {Attributes} spanAttributes the span attributes
*/
const getOutgoingStableRequestMetricAttributesOnResponse = (spanAttributes) => {
	const metricAttributes = {};
	if (spanAttributes[_opentelemetry_semantic_conventions.ATTR_NETWORK_PROTOCOL_VERSION]) metricAttributes[_opentelemetry_semantic_conventions.ATTR_NETWORK_PROTOCOL_VERSION] = spanAttributes[_opentelemetry_semantic_conventions.ATTR_NETWORK_PROTOCOL_VERSION];
	const statusCode = spanAttributes[_opentelemetry_semantic_conventions.ATTR_HTTP_RESPONSE_STATUS_CODE];
	if (statusCode) {
		metricAttributes[_opentelemetry_semantic_conventions.ATTR_HTTP_RESPONSE_STATUS_CODE] = statusCode;
		const errorType = parseErrorType(_opentelemetry_api.SpanKind.CLIENT, statusCode);
		if (errorType !== void 0) metricAttributes[_opentelemetry_semantic_conventions.ATTR_ERROR_TYPE] ??= errorType;
	}
	return metricAttributes;
};
function parseHostHeader(hostHeader, proto) {
	const parts = hostHeader.split(":");
	if (parts.length === 1) {
		if (proto === "http") return {
			host: parts[0],
			port: "80"
		};
		if (proto === "https") return {
			host: parts[0],
			port: "443"
		};
		return { host: parts[0] };
	}
	if (parts.length === 2) return {
		host: parts[0],
		port: parts[1]
	};
	if (parts[0].startsWith("[")) {
		if (parts[parts.length - 1].endsWith("]")) {
			if (proto === "http") return {
				host: hostHeader,
				port: "80"
			};
			if (proto === "https") return {
				host: hostHeader,
				port: "443"
			};
		} else if (parts[parts.length - 2].endsWith("]")) return {
			host: parts.slice(0, -1).join(":"),
			port: parts[parts.length - 1]
		};
	}
	return { host: hostHeader };
}
/**
* Get server.address and port according to http semconv 1.27
* https://github.com/open-telemetry/semantic-conventions/blob/bf0a2c1134f206f034408b201dbec37960ed60ec/docs/http/http-spans.md#setting-serveraddress-and-serverport-attributes
*/
function getServerAddress(request, component) {
	const forwardedHeader = request.headers["forwarded"];
	if (forwardedHeader) {
		for (const entry of parseForwardedHeader(forwardedHeader)) if (entry.host) return parseHostHeader(entry.host, entry.proto);
	}
	const xForwardedHost = request.headers["x-forwarded-host"];
	if (typeof xForwardedHost === "string") {
		if (typeof request.headers["x-forwarded-proto"] === "string") return parseHostHeader(xForwardedHost, request.headers["x-forwarded-proto"]);
		if (Array.isArray(request.headers["x-forwarded-proto"])) return parseHostHeader(xForwardedHost, request.headers["x-forwarded-proto"][0]);
		return parseHostHeader(xForwardedHost);
	} else if (Array.isArray(xForwardedHost) && typeof xForwardedHost[0] === "string" && xForwardedHost[0].length > 0) {
		if (typeof request.headers["x-forwarded-proto"] === "string") return parseHostHeader(xForwardedHost[0], request.headers["x-forwarded-proto"]);
		if (Array.isArray(request.headers["x-forwarded-proto"])) return parseHostHeader(xForwardedHost[0], request.headers["x-forwarded-proto"][0]);
		return parseHostHeader(xForwardedHost[0]);
	}
	const host = request.headers["host"];
	if (typeof host === "string" && host.length > 0) return parseHostHeader(host, component);
	return null;
}
/**
* Get server.address and port according to http semconv 1.27
* https://github.com/open-telemetry/semantic-conventions/blob/bf0a2c1134f206f034408b201dbec37960ed60ec/docs/http/http-spans.md#setting-serveraddress-and-serverport-attributes
*/
function getRemoteClientAddress(request) {
	const forwardedHeader = request.headers["forwarded"];
	if (forwardedHeader) {
		for (const entry of parseForwardedHeader(forwardedHeader)) if (entry.for) return removePortFromAddress(entry.for);
	}
	const xForwardedFor = request.headers["x-forwarded-for"];
	if (xForwardedFor) {
		let xForwardedForVal;
		if (typeof xForwardedFor === "string") xForwardedForVal = xForwardedFor;
		else if (Array.isArray(xForwardedFor)) xForwardedForVal = xForwardedFor[0];
		if (typeof xForwardedForVal === "string") {
			xForwardedForVal = xForwardedForVal.split(",")[0].trim();
			return removePortFromAddress(xForwardedForVal);
		}
	}
	const remote = request.socket.remoteAddress;
	if (remote) return remote;
	return null;
}
function removePortFromAddress(input) {
	try {
		const { hostname: address } = new URL(`http://${input}`);
		if (address.startsWith("[") && address.endsWith("]")) return address.slice(1, -1);
		return address;
	} catch {
		return input;
	}
}
function getInfoFromIncomingMessage(component, request, logger) {
	try {
		if (request.headers.host) return new URL(request.url ?? "/", `${component}://${request.headers.host}`);
		else {
			const unsafeParsedUrl = new URL(request.url ?? "/", `${component}://localhost`);
			return {
				pathname: unsafeParsedUrl.pathname,
				search: unsafeParsedUrl.search,
				toString: function() {
					return unsafeParsedUrl.pathname + unsafeParsedUrl.search;
				}
			};
		}
	} catch (e) {
		logger.verbose("Unable to get URL from request", e);
		return {};
	}
}
/**
* Returns incoming request attributes scoped to the request data
* @param {IncomingMessage} request the request object
* @param {{ component: string, hookAttributes?: Attributes, enableSyntheticSourceDetection: boolean }} options used to pass data needed to create attributes
*/
const getIncomingRequestAttributes = (request, options, logger) => {
	const { component, enableSyntheticSourceDetection, hookAttributes, redactedQueryParams } = options;
	const { headers, method } = request;
	const { "user-agent": userAgent } = headers;
	const parsedUrl = getInfoFromIncomingMessage(component, request, logger);
	const normalizedMethod = normalizeMethod(method);
	const serverAddress = getServerAddress(request, component);
	const remoteClientAddress = getRemoteClientAddress(request);
	const attributes = {
		[_opentelemetry_semantic_conventions.ATTR_HTTP_REQUEST_METHOD]: normalizedMethod,
		[_opentelemetry_semantic_conventions.ATTR_URL_SCHEME]: component,
		[_opentelemetry_semantic_conventions.ATTR_SERVER_ADDRESS]: serverAddress?.host,
		[_opentelemetry_semantic_conventions.ATTR_NETWORK_PEER_ADDRESS]: request.socket.remoteAddress,
		[_opentelemetry_semantic_conventions.ATTR_NETWORK_PEER_PORT]: request.socket.remotePort,
		[_opentelemetry_semantic_conventions.ATTR_NETWORK_PROTOCOL_VERSION]: request.httpVersion,
		[_opentelemetry_semantic_conventions.ATTR_USER_AGENT_ORIGINAL]: userAgent
	};
	if (parsedUrl.pathname != null) attributes[_opentelemetry_semantic_conventions.ATTR_URL_PATH] = parsedUrl.pathname;
	if (parsedUrl.search) {
		const paramsToRedact = redactedQueryParams ?? defaultQueryStringsToRedact;
		attributes[_opentelemetry_semantic_conventions.ATTR_URL_QUERY] = redactQueryString(new URLSearchParams(parsedUrl.search.slice(1)), paramsToRedact);
	}
	if (remoteClientAddress != null) attributes[_opentelemetry_semantic_conventions.ATTR_CLIENT_ADDRESS] = remoteClientAddress;
	const parsedServerPort = parsePort(serverAddress?.port);
	if (parsedServerPort !== void 0) attributes[_opentelemetry_semantic_conventions.ATTR_SERVER_PORT] = parsedServerPort;
	if (method !== normalizedMethod) attributes[_opentelemetry_semantic_conventions.ATTR_HTTP_REQUEST_METHOD_ORIGINAL] = method;
	if (enableSyntheticSourceDetection && userAgent) attributes[require_semconv.ATTR_USER_AGENT_SYNTHETIC_TYPE] = getSyntheticType(userAgent);
	return Object.assign(attributes, hookAttributes);
};
/**
* Returns incoming request attributes scoped to the response data
* @param {(ServerResponse & { socket: Socket; })} response the response object
*/
const getIncomingRequestAttributesOnResponse = (response) => {
	const { statusCode } = response;
	const attributes = { [_opentelemetry_semantic_conventions.ATTR_HTTP_RESPONSE_STATUS_CODE]: statusCode };
	const rpcMetadata = (0, _opentelemetry_core.getRPCMetadata)(_opentelemetry_api.context.active());
	if (rpcMetadata?.type === _opentelemetry_core.RPCType.HTTP && rpcMetadata.route !== void 0) attributes[_opentelemetry_semantic_conventions.ATTR_HTTP_ROUTE] = rpcMetadata.route;
	return attributes;
};
/**
* Returns incoming stable request Metric attributes scoped to the request data
* @param {Attributes} spanAttributes the span attributes
*/
const getIncomingStableRequestMetricAttributesOnResponse = (spanAttributes) => {
	const metricAttributes = {};
	if (spanAttributes[_opentelemetry_semantic_conventions.ATTR_HTTP_ROUTE] !== void 0) metricAttributes[_opentelemetry_semantic_conventions.ATTR_HTTP_ROUTE] = spanAttributes[_opentelemetry_semantic_conventions.ATTR_HTTP_ROUTE];
	const statusCode = spanAttributes[_opentelemetry_semantic_conventions.ATTR_HTTP_RESPONSE_STATUS_CODE];
	if (statusCode) {
		metricAttributes[_opentelemetry_semantic_conventions.ATTR_HTTP_RESPONSE_STATUS_CODE] = statusCode;
		const errorType = parseErrorType(_opentelemetry_api.SpanKind.SERVER, statusCode);
		if (errorType !== void 0) metricAttributes[_opentelemetry_semantic_conventions.ATTR_ERROR_TYPE] ??= errorType;
	}
	return metricAttributes;
};
function headerCapture(type, headers) {
	const normalizedHeaders = /* @__PURE__ */ new Map();
	for (let i = 0, len = headers.length; i < len; i++) {
		const capturedHeader = headers[i].toLowerCase();
		normalizedHeaders.set(capturedHeader, capturedHeader);
	}
	return (getHeader) => {
		const attributes = {};
		for (const capturedHeader of normalizedHeaders.keys()) {
			const value = getHeader(capturedHeader);
			if (value === void 0) continue;
			const key = `http.${type}.header.${normalizedHeaders.get(capturedHeader)}`;
			if (typeof value === "string") attributes[key] = [value];
			else if (Array.isArray(value)) attributes[key] = value;
			else attributes[key] = [value];
		}
		return attributes;
	};
}
const KNOWN_METHODS = /* @__PURE__ */ new Set([
	"GET",
	"HEAD",
	"POST",
	"PUT",
	"DELETE",
	"CONNECT",
	"OPTIONS",
	"TRACE",
	"PATCH",
	"QUERY"
]);
function normalizeMethod(method) {
	if (method == null) return "GET";
	const upper = method.toUpperCase();
	if (KNOWN_METHODS.has(upper)) return upper;
	return "_OTHER";
}
function parseForwardedHeader(header) {
	try {
		return (0, forwarded_parse.parse)(header);
	} catch {
		return [];
	}
}
exports.extractHostnameAndPort = extractHostnameAndPort;
exports.getAbsoluteUrl = getAbsoluteUrl;
exports.getIncomingRequestAttributes = getIncomingRequestAttributes;
exports.getIncomingRequestAttributesOnResponse = getIncomingRequestAttributesOnResponse;
exports.getIncomingStableRequestMetricAttributesOnResponse = getIncomingStableRequestMetricAttributesOnResponse;
exports.getOutgoingRequestAttributes = getOutgoingRequestAttributes;
exports.getOutgoingRequestAttributesOnResponse = getOutgoingRequestAttributesOnResponse;
exports.getOutgoingStableRequestMetricAttributesOnResponse = getOutgoingStableRequestMetricAttributesOnResponse;
exports.getRemoteClientAddress = getRemoteClientAddress;
exports.getRequestInfo = getRequestInfo;
exports.headerCapture = headerCapture;
exports.isURLLike = isURLLike;
exports.isValidOptionsType = isValidOptionsType;
exports.parseErrorType = parseErrorType;
exports.parsePort = parsePort;
exports.parseResponseStatus = parseResponseStatus;
exports.redactQueryString = redactQueryString;
exports.setSpanWithError = setSpanWithError;

//# sourceMappingURL=utils.cjs.map