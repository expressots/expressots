"use strict";
const require_runtime = require("../_virtual/_rolldown/runtime.cjs");
const require_semconv = require("../semconv.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_core = require("@opentelemetry/core");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
let fs = require("fs");
fs = require_runtime.__toESM(fs);
let util = require("util");
util = require_runtime.__toESM(util);
// src/detectors/AwsBeanstalkDetector.ts
/**
* The AwsBeanstalkDetector can be used to detect if a process is running in AWS Elastic
* Beanstalk and return a {@link Resource} populated with data about the beanstalk
* plugins of AWS X-Ray. Returns an empty Resource if detection fails.
*
* See https://docs.amazonaws.cn/en_us/xray/latest/devguide/xray-guide.pdf
* for more details about detecting information of Elastic Beanstalk plugins
*/
const DEFAULT_BEANSTALK_CONF_PATH = "/var/elasticbeanstalk/xray/environment.conf";
const WIN_OS_BEANSTALK_CONF_PATH = "C:\\Program Files\\Amazon\\XRay\\environment.conf";
var AwsBeanstalkDetector = class AwsBeanstalkDetector {
	BEANSTALK_CONF_PATH;
	static readFileAsync = util.promisify(fs.readFile);
	static fileAccessAsync = util.promisify(fs.access);
	constructor() {
		if (process.platform === "win32") this.BEANSTALK_CONF_PATH = WIN_OS_BEANSTALK_CONF_PATH;
		else this.BEANSTALK_CONF_PATH = DEFAULT_BEANSTALK_CONF_PATH;
	}
	detect() {
		const dataPromise = _opentelemetry_api.context.with((0, _opentelemetry_core.suppressTracing)(_opentelemetry_api.context.active()), () => this._gatherData());
		const attrNames = [
			require_semconv.ATTR_CLOUD_PROVIDER,
			require_semconv.ATTR_CLOUD_PLATFORM,
			_opentelemetry_semantic_conventions.ATTR_SERVICE_NAME,
			require_semconv.ATTR_SERVICE_NAMESPACE,
			_opentelemetry_semantic_conventions.ATTR_SERVICE_VERSION,
			require_semconv.ATTR_SERVICE_INSTANCE_ID
		];
		const attributes = {};
		attrNames.forEach((name) => {
			attributes[name] = dataPromise.then((data) => data[name]);
		});
		return { attributes };
	}
	/**
	* Async resource attributes for AWS Beanstalk configuration read from file.
	*/
	async _gatherData() {
		try {
			await AwsBeanstalkDetector.fileAccessAsync(this.BEANSTALK_CONF_PATH, fs.constants.R_OK);
			const rawData = await AwsBeanstalkDetector.readFileAsync(this.BEANSTALK_CONF_PATH, "utf8");
			const parsedData = JSON.parse(rawData);
			return {
				[require_semconv.ATTR_CLOUD_PROVIDER]: "aws",
				[require_semconv.ATTR_CLOUD_PLATFORM]: require_semconv.CLOUD_PLATFORM_VALUE_AWS_ELASTIC_BEANSTALK,
				[_opentelemetry_semantic_conventions.ATTR_SERVICE_NAME]: require_semconv.CLOUD_PLATFORM_VALUE_AWS_ELASTIC_BEANSTALK,
				[require_semconv.ATTR_SERVICE_NAMESPACE]: parsedData.environment_name,
				[_opentelemetry_semantic_conventions.ATTR_SERVICE_VERSION]: parsedData.version_label,
				[require_semconv.ATTR_SERVICE_INSTANCE_ID]: parsedData.deployment_id
			};
		} catch (e) {
			_opentelemetry_api.diag.debug(`AwsBeanstalkDetector: did not detect resource: ${e.message}`);
			return {};
		}
	}
};
const awsBeanstalkDetector = new AwsBeanstalkDetector();
exports.AwsBeanstalkDetector = AwsBeanstalkDetector;
exports.awsBeanstalkDetector = awsBeanstalkDetector;

//# sourceMappingURL=AwsBeanstalkDetector.cjs.map