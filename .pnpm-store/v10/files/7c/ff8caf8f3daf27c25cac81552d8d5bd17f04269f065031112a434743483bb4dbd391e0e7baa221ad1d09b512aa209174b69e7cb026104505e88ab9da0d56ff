import { promises } from "fs";
import { diag } from "@opentelemetry/api";
// src/detectors/platform/node/machine-id/getMachineId-linux.ts
async function getMachineId() {
	for (const path of ["/etc/machine-id", "/var/lib/dbus/machine-id"]) try {
		return (await promises.readFile(path, { encoding: "utf8" })).trim();
	} catch (e) {
		diag.debug(`error reading machine id: ${e}`);
	}
}
export { getMachineId };

//# sourceMappingURL=getMachineId-linux.mjs.map