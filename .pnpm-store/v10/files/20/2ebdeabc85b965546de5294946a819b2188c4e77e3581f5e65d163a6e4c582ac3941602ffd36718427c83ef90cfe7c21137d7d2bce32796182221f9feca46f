const require_execAsync = require("./execAsync.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
// src/detectors/platform/node/machine-id/getMachineId-darwin.ts
const EXEC_TIMEOUT_MS = 5e3;
async function getMachineId() {
	try {
		const idLine = (await require_execAsync.execFileAsync("/usr/sbin/ioreg", [
			"-rd1",
			"-c",
			"IOPlatformExpertDevice"
		], { timeout: EXEC_TIMEOUT_MS })).stdout.split("\n").find((line) => line.includes("IOPlatformUUID"));
		if (!idLine) return;
		const parts = idLine.split("\" = \"");
		if (parts.length === 2) return parts[1].slice(0, -1);
	} catch (e) {
		_opentelemetry_api.diag.debug(`error reading machine id: ${e}`);
	}
}
exports.getMachineId = getMachineId;

//# sourceMappingURL=getMachineId-darwin.cjs.map