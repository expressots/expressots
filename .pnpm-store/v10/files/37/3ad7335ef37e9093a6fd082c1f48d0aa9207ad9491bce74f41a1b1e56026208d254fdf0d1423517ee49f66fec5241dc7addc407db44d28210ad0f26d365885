import { ATTR_HOST_ARCH, ATTR_HOST_ID, ATTR_HOST_NAME } from "../../../semconv.mjs";
import { arch, hostname } from "os";
import { getMachineId } from "./machine-id/getMachineId.mjs";
import { normalizeArch } from "./utils.mjs";
// src/detectors/platform/node/HostDetector.ts
/**
* HostDetector detects the resources related to the host current process is
* running on. Currently only non-cloud-based attributes are included.
*/
var HostDetector = class {
	detect(_config) {
		return { attributes: {
			[ATTR_HOST_NAME]: hostname(),
			[ATTR_HOST_ARCH]: normalizeArch(arch()),
			[ATTR_HOST_ID]: getMachineId()
		} };
	}
};
const hostDetector = new HostDetector();
export { hostDetector };

//# sourceMappingURL=HostDetector.mjs.map