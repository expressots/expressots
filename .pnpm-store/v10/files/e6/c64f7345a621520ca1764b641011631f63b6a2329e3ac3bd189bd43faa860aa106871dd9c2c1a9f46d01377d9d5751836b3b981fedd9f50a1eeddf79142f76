import "./types.mjs";
import { STABLE_IPC_TRANSPORT_VALUE, getNormalizedArgs } from "./utils.mjs";
import { PACKAGE_NAME, PACKAGE_VERSION } from "./version.mjs";
import { SpanStatusCode, context, trace } from "@opentelemetry/api";
import { InstrumentationBase, InstrumentationNodeModuleDefinition, isWrapped, safeExecuteInTheMiddle } from "@opentelemetry/instrumentation";
import { ATTR_NETWORK_LOCAL_ADDRESS, ATTR_NETWORK_LOCAL_PORT, ATTR_NETWORK_PEER_ADDRESS, ATTR_NETWORK_TRANSPORT, ATTR_SERVER_ADDRESS, ATTR_SERVER_PORT, NETWORK_TRANSPORT_VALUE_TCP } from "@opentelemetry/semantic-conventions";
import { TLSSocket } from "tls";
// src/instrumentation.ts
/** @knipignore */
var NetInstrumentation = class extends InstrumentationBase {
	constructor(config = {}) {
		super(PACKAGE_NAME, PACKAGE_VERSION, config);
	}
	init() {
		return [new InstrumentationNodeModuleDefinition("net", ["*"], (moduleExports) => {
			if (isWrapped(moduleExports.Socket.prototype.connect)) this._unwrap(moduleExports.Socket.prototype, "connect");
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
				const options = getNormalizedArgs(args);
				const span = this instanceof TLSSocket ? plugin._startTLSSpan(options, this) : plugin._startSpan(options, this);
				return safeExecuteInTheMiddle(() => original.apply(this, args), (error) => {
					if (error !== void 0) {
						span.setStatus({
							code: SpanStatusCode.ERROR,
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
		const netSpan = context.with(trace.setSpan(context.active(), tlsSpan), () => {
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
				code: SpanStatusCode.ERROR,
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
		attributes[ATTR_NETWORK_TRANSPORT] = STABLE_IPC_TRANSPORT_VALUE;
		attributes[ATTR_SERVER_ADDRESS] = options.path;
		const span = this.tracer.startSpan("ipc.connect", { attributes });
		registerListeners(socket, span, false);
		return span;
	}
	_startTcpSpan(options, socket) {
		const attributes = {};
		attributes[ATTR_NETWORK_TRANSPORT] = NETWORK_TRANSPORT_VALUE_TCP;
		attributes[ATTR_SERVER_ADDRESS] = options.host;
		attributes[ATTR_SERVER_PORT] = options.port;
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
			code: SpanStatusCode.ERROR,
			message: e.message
		});
	};
}
function registerListeners(socket, span, hostAttributes) {
	const setSpanError = spanErrorHandler(span);
	const setSpanEnd = spanEndHandler(span);
	const setHostAttributes = () => {
		const attributes = {};
		attributes[ATTR_NETWORK_PEER_ADDRESS] = socket.remoteAddress;
		attributes[ATTR_NETWORK_LOCAL_ADDRESS] = socket.localAddress;
		attributes[ATTR_NETWORK_LOCAL_PORT] = socket.localPort;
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
export { NetInstrumentation };

//# sourceMappingURL=instrumentation.mjs.map