import { ATTR_SERVICE_INSTANCE_ID } from "../../../semconv.mjs";
import { randomUUID } from "crypto";
// src/detectors/platform/node/ServiceInstanceIdDetector.ts
/**
* ServiceInstanceIdDetector detects the resources related to the service instance ID.
*/
var ServiceInstanceIdDetector = class {
	_serviceInstanceId;
	detect(_config) {
		if (!this._serviceInstanceId) this._serviceInstanceId = randomUUID();
		return { attributes: { [ATTR_SERVICE_INSTANCE_ID]: this._serviceInstanceId } };
	}
};
const serviceInstanceIdDetector = new ServiceInstanceIdDetector();
export { serviceInstanceIdDetector };

//# sourceMappingURL=ServiceInstanceIdDetector.mjs.map