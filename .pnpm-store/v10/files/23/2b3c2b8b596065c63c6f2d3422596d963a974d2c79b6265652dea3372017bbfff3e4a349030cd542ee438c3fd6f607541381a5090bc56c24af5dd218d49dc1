"use strict";
const require_semconv = require("./semconv.cjs");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
let os = require("os");
(0, os.platform)() === "win32" && require_semconv.NET_TRANSPORT_VALUE_PIPE;
const STABLE_IPC_TRANSPORT_VALUE = (0, os.platform)() === "win32" ? _opentelemetry_semantic_conventions.NETWORK_TRANSPORT_VALUE_PIPE : _opentelemetry_semantic_conventions.NETWORK_TRANSPORT_VALUE_UNIX;
function getHost(args) {
	return typeof args[1] === "string" ? args[1] : "localhost";
}
function getNormalizedArgs(args) {
	const opt = args[0];
	if (!opt) return;
	switch (typeof opt) {
		case "number": return {
			port: opt,
			host: getHost(args)
		};
		case "object":
			if (Array.isArray(opt)) return getNormalizedArgs(opt);
			return opt;
		case "string": {
			const maybePort = Number(opt);
			if (maybePort >= 0) return {
				port: maybePort,
				host: getHost(args)
			};
			return { path: opt };
		}
		default: return;
	}
}
exports.STABLE_IPC_TRANSPORT_VALUE = STABLE_IPC_TRANSPORT_VALUE;
exports.getNormalizedArgs = getNormalizedArgs;

//# sourceMappingURL=utils.cjs.map