import * as process from "process";
// src/detectors/platform/node/machine-id/getMachineId.ts
let getMachineIdImpl;
async function getMachineId() {
	if (!getMachineIdImpl) switch (process.platform) {
		case "darwin":
			getMachineIdImpl = (await import("./getMachineId-darwin.mjs")).getMachineId;
			break;
		case "linux":
			getMachineIdImpl = (await import("./getMachineId-linux.mjs")).getMachineId;
			break;
		case "freebsd":
			getMachineIdImpl = (await import("./getMachineId-bsd.mjs")).getMachineId;
			break;
		case "win32":
			getMachineIdImpl = (await import("./getMachineId-win.mjs")).getMachineId;
			break;
		default: getMachineIdImpl = (await import("./getMachineId-unsupported.mjs")).getMachineId;
	}
	return getMachineIdImpl();
}
export { getMachineId };

//# sourceMappingURL=getMachineId.mjs.map