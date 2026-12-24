const require_runtime = require("../_virtual/_rolldown/runtime.cjs");
let _opentelemetry_core = require("@opentelemetry/core");
const require_grpc_exporter_transport = require("../grpc-exporter-transport.cjs");
let _opentelemetry_otlp_exporter_base_node_http = require("@opentelemetry/otlp-exporter-base/node-http");
let fs = require("fs");
let path = require("path");
let _opentelemetry_api = require("@opentelemetry/api");
fs = require_runtime.__toESM(fs);
path = require_runtime.__toESM(path);
// src/configuration/otlp-grpc-env-configuration.ts
function fallbackIfNullishOrBlank(signalSpecific, nonSignalSpecific) {
	if (signalSpecific != null && signalSpecific !== "") return signalSpecific;
	if (nonSignalSpecific != null && nonSignalSpecific !== "") return nonSignalSpecific;
}
function getMetadataFromEnv(signalIdentifier) {
	const signalSpecificRawHeaders = process.env[`OTEL_EXPORTER_OTLP_${signalIdentifier}_HEADERS`]?.trim();
	const nonSignalSpecificRawHeaders = process.env["OTEL_EXPORTER_OTLP_HEADERS"]?.trim();
	const signalSpecificHeaders = (0, _opentelemetry_core.parseKeyPairsIntoRecord)(signalSpecificRawHeaders);
	const nonSignalSpecificHeaders = (0, _opentelemetry_core.parseKeyPairsIntoRecord)(nonSignalSpecificRawHeaders);
	if (Object.keys(signalSpecificHeaders).length === 0 && Object.keys(nonSignalSpecificHeaders).length === 0) return;
	const mergeHeaders = Object.assign({}, nonSignalSpecificHeaders, signalSpecificHeaders);
	const metadata = require_grpc_exporter_transport.createEmptyMetadata();
	let added = 0;
	for (const [key, value] of Object.entries(mergeHeaders)) try {
		metadata.set(key, value);
		added++;
	} catch {
		_opentelemetry_api.diag.warn(`Configuration: ignoring header '${key}' from the OTLP headers environment variables, the key or value is not valid gRPC metadata`);
	}
	return added > 0 ? metadata : void 0;
}
function getMetadataProviderFromEnv(signalIdentifier) {
	const metadata = getMetadataFromEnv(signalIdentifier);
	if (metadata == null) return;
	return () => metadata;
}
function getUrlFromEnv(signalIdentifier) {
	return fallbackIfNullishOrBlank(process.env[`OTEL_EXPORTER_OTLP_${signalIdentifier}_ENDPOINT`]?.trim(), process.env["OTEL_EXPORTER_OTLP_ENDPOINT"]?.trim());
}
/**
* Determines whether the env var for insecure credentials is set to {@code true}.
*
* It will allow the following values as {@code true}
* - 'true'
* - 'true   '
* - '   true'
* - 'TrUE'
* - 'TRUE'
*
* It will not allow:
* - 'true false'
* - 'false true'
* - 'true!'
* - 'true,true'
* - '1'
* - ' '
*
* @param signalIdentifier
*/
function getInsecureSettingFromEnv(signalIdentifier) {
	return fallbackIfNullishOrBlank(process.env[`OTEL_EXPORTER_OTLP_${signalIdentifier}_INSECURE`]?.toLowerCase().trim(), process.env["OTEL_EXPORTER_OTLP_INSECURE"]?.toLowerCase().trim()) === "true";
}
function readFileFromEnv(signalSpecificEnvVar, nonSignalSpecificEnvVar, warningMessage) {
	const filePath = fallbackIfNullishOrBlank(process.env[signalSpecificEnvVar]?.trim(), process.env[nonSignalSpecificEnvVar]?.trim());
	if (filePath != null) try {
		return fs.readFileSync(path.resolve(process.cwd(), filePath));
	} catch {
		_opentelemetry_api.diag.warn(warningMessage);
		return;
	}
	else return;
}
function getClientCertificateFromEnv(signalIdentifier) {
	return readFileFromEnv(`OTEL_EXPORTER_OTLP_${signalIdentifier}_CLIENT_CERTIFICATE`, "OTEL_EXPORTER_OTLP_CLIENT_CERTIFICATE", "Failed to read client certificate chain file");
}
function getClientKeyFromEnv(signalIdentifier) {
	return readFileFromEnv(`OTEL_EXPORTER_OTLP_${signalIdentifier}_CLIENT_KEY`, "OTEL_EXPORTER_OTLP_CLIENT_KEY", "Failed to read client certificate private key file");
}
function getRootCertificateFromEnv(signalIdentifier) {
	return readFileFromEnv(`OTEL_EXPORTER_OTLP_${signalIdentifier}_CERTIFICATE`, "OTEL_EXPORTER_OTLP_CERTIFICATE", "Failed to read root certificate file");
}
function getCredentialsFromEnvIgnoreInsecure(signalIdentifier) {
	const clientKey = getClientKeyFromEnv(signalIdentifier);
	const clientCertificate = getClientCertificateFromEnv(signalIdentifier);
	const rootCertificate = getRootCertificateFromEnv(signalIdentifier);
	if (clientKey != null !== (clientCertificate != null)) {
		_opentelemetry_api.diag.warn("Client key and certificate must both be provided, but one was missing - attempting to create credentials from just the root certificate");
		return require_grpc_exporter_transport.createSslCredentials(rootCertificate);
	}
	return require_grpc_exporter_transport.createSslCredentials(rootCertificate, clientKey, clientCertificate);
}
function getCredentialsFromEnv(signalIdentifier) {
	if (getInsecureSettingFromEnv(signalIdentifier)) return require_grpc_exporter_transport.createInsecureCredentials();
	return getCredentialsFromEnvIgnoreInsecure(signalIdentifier);
}
function getOtlpGrpcConfigurationFromEnv(signalIdentifier) {
	return {
		...(0, _opentelemetry_otlp_exporter_base_node_http.getSharedConfigurationFromEnvironment)(signalIdentifier),
		metadata: getMetadataProviderFromEnv(signalIdentifier),
		url: getUrlFromEnv(signalIdentifier),
		credentials: (finalResolvedUrl) => {
			if (finalResolvedUrl.startsWith("http://")) return () => {
				return require_grpc_exporter_transport.createInsecureCredentials();
			};
			else if (finalResolvedUrl.startsWith("https://")) return () => {
				return getCredentialsFromEnvIgnoreInsecure(signalIdentifier);
			};
			return () => {
				return getCredentialsFromEnv(signalIdentifier);
			};
		}
	};
}
exports.getOtlpGrpcConfigurationFromEnv = getOtlpGrpcConfigurationFromEnv;

//# sourceMappingURL=otlp-grpc-env-configuration.cjs.map