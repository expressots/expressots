"use strict";
require("./types.cjs");
const require_utils = require("./utils.cjs");
const require_version = require("./version.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
let tls = require("tls");
// src/instrumentation.ts
/** @knipignore */
var NetInstrumentation = class extends _opentelemetry_instrumentation.InstrumentationBase {
	constructor(config = {}) {
		super(require_version.PACKAGE_NAME, require_version.PACKAGE_VERSION, config);
	}
	init() {
		return [new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition("net", ["*"], (moduleExports) => {
			if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports.Socket.prototype.connect)) this._unwrap(moduleExports.Socket.prototype, "connect");
			this._wrap(moduleExports.Socket.prototype, "connect", this._getPatchedConnect());
			return moduleExports;
		}, (moduleExports) => {
			if (moduleExports === void 0) return;
			this._unwrap(moduleExports.Socket.prototype, "connect");
		})];
	}
	_getPatchedConnect() {
		return (original) => {
			const plugin = this;
			return function patchedConnect(...args) {
				const options = require_utils.getNormalizedArgs(args);
				const span = this instanceof tls.TLSSocket ? plugin._startTLSSpan(options, this) : plugin._startSpan(options, this);
				return (0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => original.apply(this, args), (error) => {
					if (error !== void 0) {
						span.setStatus({
							code: _opentelemetry_api.SpanStatusCode.ERROR,
							message: error.message
						});
						span.recordException(error);
						span.end();
					}
				});
			};
		};
	}
	_startSpan(options, socket) {
		if (!options) return this._startGenericSpan(socket);
		if (options.path) return this._startIpcSpan(options, socket);
		return this._startTcpSpan(options, socket);
	}
	_startTLSSpan(options, socket) {
		const tlsSpan = this.tracer.startSpan("tls.connect");
		const netSpan = _opentelemetry_api.context.with(_opentelemetry_api.trace.setSpan(_opentelemetry_api.context.active(), tlsSpan), () => {
			return this._startSpan(options, socket);
		});
		const otelTlsSpanListener = () => {
			const peerCertificate = socket.getPeerCertificate(true);
			const cipher = socket.getCipher();
			const protocol = socket.getProtocol();
			const attributes = {
				["tls.protocol"]: String(protocol),
				["tls.authorized"]: String(socket.authorized),
				["tls.cipher.name"]: cipher.name,
				["tls.cipher.version"]: cipher.version,
				["tls.certificate.fingerprint"]: peerCertificate.fingerprint,
				["tls.certificate.serialNumber"]: peerCertificate.serialNumber,
				["tls.certificate.validFrom"]: peerCertificate.valid_from,
				["tls.certificate.validTo"]: peerCertificate.valid_to,
				["tls.alpnProtocol"]: ""
			};
			if (socket.alpnProtocol) attributes["tls.alpnProtocol"] = socket.alpnProtocol;
			tlsSpan.setAttributes(attributes);
			tlsSpan.end();
		};
		const otelTlsErrorListener = (e) => {
			tlsSpan.setStatus({
				code: _opentelemetry_api.SpanStatusCode.ERROR,
				message: e.message
			});
			tlsSpan.end();
		};
		socket.prependOnceListener("secureConnect", otelTlsSpanListener);
		socket.once("error", otelTlsErrorListener);
		const otelTlsRemoveListeners = () => {
			socket.removeListener("secureConnect", otelTlsSpanListener);
			socket.removeListener("error", otelTlsErrorListener);
			for (const event of SOCKET_EVENTS) socket.removeListener(event, otelTlsRemoveListeners);
		};
		for (const event of [
			"close",
			"error",
			"secureConnect"
		]) socket.once(event, otelTlsRemoveListeners);
		return netSpan;
	}
	_startGenericSpan(socket) {
		const span = this.tracer.startSpan("connect");
		registerListeners(socket, span, false);
		return span;
	}
	_startIpcSpan(options, socket) {
		const attributes = {};
		attributes[_opentelemetry_semantic_conventions.ATTR_NETWORK_TRANSPORT] = require_utils.STABLE_IPC_TRANSPORT_VALUE;
		attributes[_opentelemetry_semantic_conventions.ATTR_SERVER_ADDRESS] = options.path;
		const span = this.tracer.startSpan("ipc.connect", { attributes });
		registerListeners(socket, span, false);
		return span;
	}
	_startTcpSpan(options, socket) {
		const attributes = {};
		attributes[_opentelemetry_semantic_conventions.ATTR_NETWORK_TRANSPORT] = _opentelemetry_semantic_conventions.NETWORK_TRANSPORT_VALUE_TCP;
		attributes[_opentelemetry_semantic_conventions.ATTR_SERVER_ADDRESS] = options.host;
		attributes[_opentelemetry_semantic_conventions.ATTR_SERVER_PORT] = options.port;
		const span = this.tracer.startSpan("tcp.connect", { attributes });
		registerListeners(socket, span, true);
		return span;
	}
};
const SOCKET_EVENTS = [
	"close",
	"connect",
	"error"
];
function spanEndHandler(span) {
	return () => {
		span.end();
	};
}
function spanErrorHandler(span) {
	return (e) => {
		span.setStatus({
			code: _opentelemetry_api.SpanStatusCode.ERROR,
			message: e.message
		});
	};
}
function registerListeners(socket, span, hostAttributes) {
	const setSpanError = spanErrorHandler(span);
	const setSpanEnd = spanEndHandler(span);
	const setHostAttributes = () => {
		const attributes = {};
		attributes[_opentelemetry_semantic_conventions.ATTR_NETWORK_PEER_ADDRESS] = socket.remoteAddress;
		attributes[_opentelemetry_semantic_conventions.ATTR_NETWORK_LOCAL_ADDRESS] = socket.localAddress;
		attributes[_opentelemetry_semantic_conventions.ATTR_NETWORK_LOCAL_PORT] = socket.localPort;
		span.setAttributes(attributes);
	};
	socket.once("error", setSpanError);
	if (hostAttributes) socket.once("connect", setHostAttributes);
	const removeListeners = () => {
		socket.removeListener("error", setSpanError);
		socket.removeListener("connect", setHostAttributes);
		for (const event of SOCKET_EVENTS) {
			socket.removeListener(event, setSpanEnd);
			socket.removeListener(event, removeListeners);
		}
	};
	for (const event of SOCKET_EVENTS) {
		socket.once(event, setSpanEnd);
		socket.once(event, removeListeners);
	}
}
exports.NetInstrumentation = NetInstrumentation;

//# sourceMappingURL=instrumentation.cjs.map