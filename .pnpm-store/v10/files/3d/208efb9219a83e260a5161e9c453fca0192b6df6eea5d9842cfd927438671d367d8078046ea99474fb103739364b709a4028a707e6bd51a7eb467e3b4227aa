import { promises } from "fs";
import { execFileAsync } from "./execAsync.mjs";
import { diag } from "@opentelemetry/api";
// src/detectors/platform/node/machine-id/getMachineId-bsd.ts
const EXEC_TIMEOUT_MS = 5e3;
async function getMachineId() {
	try {
		return (await promises.readFile("/etc/hostid", { encoding: "utf8" })).trim();
	} catch (e) {
		diag.debug(`error reading machine id: ${e}`);
	}
	try {
		return (await execFileAsync("/bin/kenv", ["-q", "smbios.system.uuid"], { timeout: EXEC_TIMEOUT_MS })).stdout.trim();
	} catch (e) {
		diag.debug(`error reading machine id: ${e}`);
	}
}
export { getMachineId };

//# sourceMappingURL=getMachineId-bsd.mjs.map