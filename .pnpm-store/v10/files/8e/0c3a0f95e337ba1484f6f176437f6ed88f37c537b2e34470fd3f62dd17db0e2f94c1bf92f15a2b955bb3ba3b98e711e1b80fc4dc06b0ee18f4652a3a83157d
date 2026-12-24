const require_semconv = require("../../../semconv.cjs");
let os = require("os");
const require_getMachineId = require("./machine-id/getMachineId.cjs");
const require_utils = require("./utils.cjs");
// src/detectors/platform/node/HostDetector.ts
/**
* HostDetector detects the resources related to the host current process is
* running on. Currently only non-cloud-based attributes are included.
*/
var HostDetector = class {
	detect(_config) {
		return { attributes: {
			[require_semconv.ATTR_HOST_NAME]: (0, os.hostname)(),
			[require_semconv.ATTR_HOST_ARCH]: require_utils.normalizeArch((0, os.arch)()),
			[require_semconv.ATTR_HOST_ID]: require_getMachineId.getMachineId()
		} };
	}
};
const hostDetector = new HostDetector();
exports.hostDetector = hostDetector;

//# sourceMappingURL=HostDetector.cjs.map