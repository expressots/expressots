let fs = require("fs");
let _opentelemetry_api = require("@opentelemetry/api");
// src/detectors/platform/node/machine-id/getMachineId-linux.ts
async function getMachineId() {
	for (const path of ["/etc/machine-id", "/var/lib/dbus/machine-id"]) try {
		return (await fs.promises.readFile(path, { encoding: "utf8" })).trim();
	} catch (e) {
		_opentelemetry_api.diag.debug(`error reading machine id: ${e}`);
	}
}
exports.getMachineId = getMachineId;

//# sourceMappingURL=getMachineId-linux.cjs.map