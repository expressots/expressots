let fs = require("fs");
const require_execAsync = require("./execAsync.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
// src/detectors/platform/node/machine-id/getMachineId-bsd.ts
const EXEC_TIMEOUT_MS = 5e3;
async function getMachineId() {
	try {
		return (await fs.promises.readFile("/etc/hostid", { encoding: "utf8" })).trim();
	} catch (e) {
		_opentelemetry_api.diag.debug(`error reading machine id: ${e}`);
	}
	try {
		return (await require_execAsync.execFileAsync("/bin/kenv", ["-q", "smbios.system.uuid"], { timeout: EXEC_TIMEOUT_MS })).stdout.trim();
	} catch (e) {
		_opentelemetry_api.diag.debug(`error reading machine id: ${e}`);
	}
}
exports.getMachineId = getMachineId;

//# sourceMappingURL=getMachineId-bsd.cjs.map