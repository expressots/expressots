const require_runtime = require("../../../_virtual/_rolldown/runtime.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
const require_semconv = require("../../../semconv.cjs");
let os = require("os");
os = require_runtime.__toESM(os);
// src/detectors/platform/node/ProcessDetector.ts
/**
* ProcessDetector will be used to detect the resources related current process running
* and being instrumented from the NodeJS Process module.
*/
var ProcessDetector = class {
	detect(_config) {
		const attributes = {
			[require_semconv.ATTR_PROCESS_PID]: process.pid,
			[require_semconv.ATTR_PROCESS_EXECUTABLE_NAME]: process.title,
			[require_semconv.ATTR_PROCESS_EXECUTABLE_PATH]: process.execPath,
			[require_semconv.ATTR_PROCESS_COMMAND_ARGS]: [
				process.argv[0],
				...process.execArgv,
				...process.argv.slice(1)
			],
			[require_semconv.ATTR_PROCESS_RUNTIME_VERSION]: process.versions.node,
			[require_semconv.ATTR_PROCESS_RUNTIME_NAME]: "nodejs",
			[require_semconv.ATTR_PROCESS_RUNTIME_DESCRIPTION]: "Node.js"
		};
		if (process.argv.length > 1) attributes[require_semconv.ATTR_PROCESS_COMMAND] = process.argv[1];
		try {
			const userInfo = os.userInfo();
			attributes[require_semconv.ATTR_PROCESS_OWNER] = userInfo.username;
		} catch (e) {
			_opentelemetry_api.diag.debug(`error obtaining process owner: ${e}`);
		}
		return { attributes };
	}
};
const processDetector = new ProcessDetector();
exports.processDetector = processDetector;

//# sourceMappingURL=ProcessDetector.cjs.map