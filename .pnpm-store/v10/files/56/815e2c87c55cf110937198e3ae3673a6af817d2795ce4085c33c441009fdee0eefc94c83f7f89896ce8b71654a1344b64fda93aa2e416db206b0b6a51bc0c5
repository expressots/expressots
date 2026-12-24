const require_semconv = require("../../../semconv.cjs");
let crypto = require("crypto");
// src/detectors/platform/node/ServiceInstanceIdDetector.ts
/**
* ServiceInstanceIdDetector detects the resources related to the service instance ID.
*/
var ServiceInstanceIdDetector = class {
	_serviceInstanceId;
	detect(_config) {
		if (!this._serviceInstanceId) this._serviceInstanceId = (0, crypto.randomUUID)();
		return { attributes: { [require_semconv.ATTR_SERVICE_INSTANCE_ID]: this._serviceInstanceId } };
	}
};
const serviceInstanceIdDetector = new ServiceInstanceIdDetector();
exports.serviceInstanceIdDetector = serviceInstanceIdDetector;

//# sourceMappingURL=ServiceInstanceIdDetector.cjs.map