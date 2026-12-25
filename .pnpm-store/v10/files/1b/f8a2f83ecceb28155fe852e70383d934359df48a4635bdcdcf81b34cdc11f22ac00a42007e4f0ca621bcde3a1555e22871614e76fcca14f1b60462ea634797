import { getStringFromEnv } from "@opentelemetry/core";
import { ATTR_SERVICE_NAME } from "@opentelemetry/semantic-conventions";
// src/detectors/ServiceNameEnvDetector.ts
/**
* ServiceNameEnvDetector detects 'service.name' from OTEL_SERVICE_NAME.
*/
var ServiceNameEnvDetector = class {
	detect() {
		const attributes = {};
		const serviceName = getStringFromEnv("OTEL_SERVICE_NAME");
		if (serviceName) attributes[ATTR_SERVICE_NAME] = serviceName;
		return { attributes };
	}
};
const serviceNameEnvDetector = new ServiceNameEnvDetector();
export { serviceNameEnvDetector };

//# sourceMappingURL=ServiceNameEnvDetector.mjs.map