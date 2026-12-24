Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
const require_detect_resources = require("./detect-resources.cjs");
const require_ResourceImpl = require("./ResourceImpl.cjs");
const require_ResourceAttributesEnvDetector = require("./detectors/ResourceAttributesEnvDetector.cjs");
const require_EnvDetector = require("./detectors/EnvDetector.cjs");
const require_ServiceNameEnvDetector = require("./detectors/ServiceNameEnvDetector.cjs");
let _platform = require("#platform");
exports.defaultResource = require_ResourceImpl.defaultResource;
Object.defineProperty(exports, "defaultServiceName", {
	enumerable: true,
	get: function() {
		return _platform.defaultServiceName;
	}
});
exports.detectResources = require_detect_resources.detectResources;
exports.emptyResource = require_ResourceImpl.emptyResource;
exports.envDetector = require_EnvDetector.envDetector;
Object.defineProperty(exports, "hostDetector", {
	enumerable: true,
	get: function() {
		return _platform.hostDetector;
	}
});
Object.defineProperty(exports, "osDetector", {
	enumerable: true,
	get: function() {
		return _platform.osDetector;
	}
});
Object.defineProperty(exports, "processDetector", {
	enumerable: true,
	get: function() {
		return _platform.processDetector;
	}
});
exports.resourceAttributesEnvDetector = require_ResourceAttributesEnvDetector.resourceAttributesEnvDetector;
exports.resourceFromAttributes = require_ResourceImpl.resourceFromAttributes;
Object.defineProperty(exports, "serviceInstanceIdDetector", {
	enumerable: true,
	get: function() {
		return _platform.serviceInstanceIdDetector;
	}
});
exports.serviceNameEnvDetector = require_ServiceNameEnvDetector.serviceNameEnvDetector;
