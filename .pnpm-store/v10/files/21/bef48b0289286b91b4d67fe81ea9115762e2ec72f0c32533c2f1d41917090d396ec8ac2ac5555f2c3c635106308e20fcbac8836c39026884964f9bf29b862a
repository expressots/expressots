import { ATTR_OS_TYPE, ATTR_OS_VERSION } from "../../../semconv.mjs";
import { platform, release } from "os";
import { normalizeType } from "./utils.mjs";
// src/detectors/platform/node/OSDetector.ts
/**
* OSDetector detects the resources related to the operating system (OS) on
* which the process represented by this resource is running.
*/
var OSDetector = class {
	detect(_config) {
		return { attributes: {
			[ATTR_OS_TYPE]: normalizeType(platform()),
			[ATTR_OS_VERSION]: release()
		} };
	}
};
const osDetector = new OSDetector();
export { osDetector };

//# sourceMappingURL=OSDetector.mjs.map