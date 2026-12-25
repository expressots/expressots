"use strict";
const require_semconv = require("./semconv.cjs");
const require_semconv_obsolete = require("./semconv-obsolete.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
// src/utils.ts
const MESSAGE_STORED_SPAN = Symbol("opentelemetry.amqplib.message.stored-span");
const CHANNEL_SPANS_NOT_ENDED = Symbol("opentelemetry.amqplib.channel.spans-not-ended");
const CHANNEL_CONSUME_TIMEOUT_TIMER = Symbol("opentelemetry.amqplib.channel.consumer-timeout-timer");
const CONNECTION_ATTRIBUTES = Symbol("opentelemetry.amqplib.connection.attributes");
const IS_CONFIRM_CHANNEL_CONTEXT_KEY = (0, _opentelemetry_api.createContextKey)("opentelemetry.amqplib.channel.is-confirm-channel");
const normalizeExchange = (exchangeName) => exchangeName !== "" ? exchangeName : "<default>";
const censorPassword = (url) => {
	return url.replace(/:[^:@/]*@/, ":***@");
};
const getPort = (portFromUrl, resolvedProtocol) => {
	return portFromUrl || (resolvedProtocol === "AMQP" ? 5672 : 5671);
};
const getProtocol = (protocolFromUrl) => {
	const resolvedProtocol = protocolFromUrl || "amqp";
	return (resolvedProtocol.endsWith(":") ? resolvedProtocol.substring(0, resolvedProtocol.length - 1) : resolvedProtocol).toUpperCase();
};
const getHostname = (hostnameFromUrl) => {
	return hostnameFromUrl || "localhost";
};
const extractConnectionAttributeOrLog = (url, attributeKey, attributeValue, nameForLog) => {
	if (attributeValue) return { [attributeKey]: attributeValue };
	else {
		_opentelemetry_api.diag.error(`amqplib instrumentation: could not extract connection attribute ${nameForLog} from user supplied url`, { url });
		return {};
	}
};
const getConnectionAttributesFromServer = (conn) => {
	const product = conn.serverProperties.product?.toLowerCase?.();
	if (product) return { [require_semconv.ATTR_MESSAGING_SYSTEM]: product };
	else return {};
};
const getConnectionAttributesFromUrl = (url) => {
	const attributes = { [require_semconv_obsolete.ATTR_MESSAGING_PROTOCOL_VERSION]: "0.9.1" };
	url = url || "amqp://localhost";
	if (typeof url === "object") {
		const connectOptions = url;
		const protocol = getProtocol(connectOptions?.protocol);
		Object.assign(attributes, { ...extractConnectionAttributeOrLog(url, require_semconv_obsolete.ATTR_MESSAGING_PROTOCOL, protocol, "protocol") });
		const hostname = getHostname(connectOptions?.hostname);
		Object.assign(attributes, { ...extractConnectionAttributeOrLog(url, _opentelemetry_semantic_conventions.ATTR_SERVER_ADDRESS, hostname, "hostname") });
		const port = getPort(connectOptions.port, protocol);
		Object.assign(attributes, extractConnectionAttributeOrLog(url, _opentelemetry_semantic_conventions.ATTR_SERVER_PORT, port, "port"));
	} else {
		const censoredUrl = censorPassword(url);
		attributes[require_semconv_obsolete.ATTR_MESSAGING_URL] = censoredUrl;
		try {
			const urlParts = new URL(censoredUrl);
			const protocol = getProtocol(urlParts.protocol);
			Object.assign(attributes, { ...extractConnectionAttributeOrLog(censoredUrl, require_semconv_obsolete.ATTR_MESSAGING_PROTOCOL, protocol, "protocol") });
			const hostname = getHostname(urlParts.hostname);
			Object.assign(attributes, { ...extractConnectionAttributeOrLog(censoredUrl, _opentelemetry_semantic_conventions.ATTR_SERVER_ADDRESS, hostname, "hostname") });
			const port = getPort(urlParts.port ? parseInt(urlParts.port) : void 0, protocol);
			Object.assign(attributes, extractConnectionAttributeOrLog(censoredUrl, _opentelemetry_semantic_conventions.ATTR_SERVER_PORT, port, "port"));
		} catch (err) {
			_opentelemetry_api.diag.error("amqplib instrumentation: error while extracting connection details from connection url", {
				censoredUrl,
				err
			});
		}
	}
	return attributes;
};
const markConfirmChannelTracing = (context) => {
	return context.setValue(IS_CONFIRM_CHANNEL_CONTEXT_KEY, true);
};
const unmarkConfirmChannelTracing = (context) => {
	return context.deleteValue(IS_CONFIRM_CHANNEL_CONTEXT_KEY);
};
const isConfirmChannelTracing = (context) => {
	return context.getValue(IS_CONFIRM_CHANNEL_CONTEXT_KEY) === true;
};
exports.CHANNEL_CONSUME_TIMEOUT_TIMER = CHANNEL_CONSUME_TIMEOUT_TIMER;
exports.CHANNEL_SPANS_NOT_ENDED = CHANNEL_SPANS_NOT_ENDED;
exports.CONNECTION_ATTRIBUTES = CONNECTION_ATTRIBUTES;
exports.MESSAGE_STORED_SPAN = MESSAGE_STORED_SPAN;
exports.getConnectionAttributesFromServer = getConnectionAttributesFromServer;
exports.getConnectionAttributesFromUrl = getConnectionAttributesFromUrl;
exports.isConfirmChannelTracing = isConfirmChannelTracing;
exports.markConfirmChannelTracing = markConfirmChannelTracing;
exports.normalizeExchange = normalizeExchange;
exports.unmarkConfirmChannelTracing = unmarkConfirmChannelTracing;

//# sourceMappingURL=utils.cjs.map