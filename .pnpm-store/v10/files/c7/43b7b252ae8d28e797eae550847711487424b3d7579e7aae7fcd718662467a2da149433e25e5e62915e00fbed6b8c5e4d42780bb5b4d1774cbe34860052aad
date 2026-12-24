let _opentelemetry_api = require("@opentelemetry/api");
const require_ResourceImpl = require("./ResourceImpl.cjs");
// src/detect-resources.ts
/**
* Runs all resource detectors and returns the results merged into a single Resource.
*
* @param config Configuration for resource detection
*/
const detectResources = (config = {}) => {
	return (config.detectors || []).map((d) => {
		try {
			const resource = require_ResourceImpl.resourceFromDetectedResource(d.detect(config));
			_opentelemetry_api.diag.debug(`${d.constructor.name} found resource.`, resource);
			return resource;
		} catch (e) {
			_opentelemetry_api.diag.debug(`${d.constructor.name} failed: ${e.message}`);
			return require_ResourceImpl.emptyResource();
		}
	}).reduce((acc, resource) => acc.merge(resource), require_ResourceImpl.emptyResource());
};
exports.detectResources = detectResources;

//# sourceMappingURL=detect-resources.cjs.map