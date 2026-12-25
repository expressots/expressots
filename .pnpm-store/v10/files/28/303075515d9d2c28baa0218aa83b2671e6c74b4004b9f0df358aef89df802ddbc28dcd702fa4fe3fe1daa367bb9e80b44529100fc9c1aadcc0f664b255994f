let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
let _opentelemetry_core = require("@opentelemetry/core");
const require_ResourceAttributesEnvDetector = require("./ResourceAttributesEnvDetector.cjs");
// src/detectors/EnvDetector.ts
/**
* EnvDetector reads attributes from OTEL_RESOURCE_ATTRIBUTES and
* OTEL_SERVICE_NAME.
*
* @deprecated Use {ResourceAttributesEnvDetector} and {ServiceNameEnvDetector}
*/
var EnvDetector = class extends require_ResourceAttributesEnvDetector.ResourceAttributesEnvDetector {
	/**
	* Returns a {@link Resource} populated with attributes from the
	* OTEL_RESOURCE_ATTRIBUTES environment variable. Note this is an async
	* function to conform to the Detector interface.
	*
	* @param config The resource detection config
	*/
	detect(_config) {
		const attributes = {};
		const rawAttributes = (0, _opentelemetry_core.getStringFromEnv)("OTEL_RESOURCE_ATTRIBUTES");
		const serviceName = (0, _opentelemetry_core.getStringFromEnv)("OTEL_SERVICE_NAME");
		if (rawAttributes) try {
			const parsedAttributes = this._parseResourceAttributes(rawAttributes);
			Object.assign(attributes, parsedAttributes);
		} catch (e) {
			_opentelemetry_api.diag.debug(`EnvDetector failed: ${e instanceof Error ? e.message : e}`);
		}
		if (serviceName) attributes[_opentelemetry_semantic_conventions.ATTR_SERVICE_NAME] = serviceName;
		return { attributes };
	}
};
/**
* @deprecated Use {resourceAttributesEnvDetector} and {serviceNameEnvDetector}
*/
const envDetector = new EnvDetector();
exports.envDetector = envDetector;

//# sourceMappingURL=EnvDetector.cjs.map