import "./semconv.mjs";
import { NETWORK_TRANSPORT_VALUE_PIPE, NETWORK_TRANSPORT_VALUE_UNIX } from "@opentelemetry/semantic-conventions";
import { platform } from "os";
platform();
const STABLE_IPC_TRANSPORT_VALUE = platform() === "win32" ? NETWORK_TRANSPORT_VALUE_PIPE : NETWORK_TRANSPORT_VALUE_UNIX;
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
export { STABLE_IPC_TRANSPORT_VALUE, getNormalizedArgs };

//# sourceMappingURL=utils.mjs.map