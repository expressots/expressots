const require_runtime = require("../../../../_virtual/_rolldown/runtime.cjs");
let process = require("process");
const require_execAsync = require("./execAsync.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
process = require_runtime.__toESM(process);
// src/detectors/platform/node/machine-id/getMachineId-win.ts
async function getMachineId() {
	const args = "QUERY HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Cryptography /v MachineGuid";
	let command = "%windir%\\System32\\REG.exe";
	if (process.arch === "ia32" && "PROCESSOR_ARCHITEW6432" in process.env) command = "%windir%\\sysnative\\cmd.exe /c " + command;
	try {
		const parts = (await require_execAsync.execAsync(`${command} ${args}`)).stdout.split("REG_SZ");
		if (parts.length === 2) return parts[1].trim();
	} catch (e) {
		_opentelemetry_api.diag.debug(`error reading machine id: ${e}`);
	}
}
exports.getMachineId = getMachineId;

//# sourceMappingURL=getMachineId-win.cjs.map