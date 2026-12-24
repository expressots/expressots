const require_runtime = require("../../../../_virtual/_rolldown/runtime.cjs");
let process = require("process");
process = require_runtime.__toESM(process);
// src/detectors/platform/node/machine-id/getMachineId.ts
let getMachineIdImpl;
async function getMachineId() {
	if (!getMachineIdImpl) switch (process.platform) {
		case "darwin":
			getMachineIdImpl = (await Promise.resolve().then(() => require("./getMachineId-darwin.cjs"))).getMachineId;
			break;
		case "linux":
			getMachineIdImpl = (await Promise.resolve().then(() => require("./getMachineId-linux.cjs"))).getMachineId;
			break;
		case "freebsd":
			getMachineIdImpl = (await Promise.resolve().then(() => require("./getMachineId-bsd.cjs"))).getMachineId;
			break;
		case "win32":
			getMachineIdImpl = (await Promise.resolve().then(() => require("./getMachineId-win.cjs"))).getMachineId;
			break;
		default: getMachineIdImpl = (await Promise.resolve().then(() => require("./getMachineId-unsupported.cjs"))).getMachineId;
	}
	return getMachineIdImpl();
}
exports.getMachineId = getMachineId;

//# sourceMappingURL=getMachineId.cjs.map