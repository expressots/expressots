const require_semconv = require("../../../semconv.cjs");
let os = require("os");
const require_utils = require("./utils.cjs");
// src/detectors/platform/node/OSDetector.ts
/**
* OSDetector detects the resources related to the operating system (OS) on
* which the process represented by this resource is running.
*/
var OSDetector = class {
	detect(_config) {
		return { attributes: {
			[require_semconv.ATTR_OS_TYPE]: require_utils.normalizeType((0, os.platform)()),
			[require_semconv.ATTR_OS_VERSION]: (0, os.release)()
		} };
	}
};
const osDetector = new OSDetector();
exports.osDetector = osDetector;

//# sourceMappingURL=OSDetector.cjs.map