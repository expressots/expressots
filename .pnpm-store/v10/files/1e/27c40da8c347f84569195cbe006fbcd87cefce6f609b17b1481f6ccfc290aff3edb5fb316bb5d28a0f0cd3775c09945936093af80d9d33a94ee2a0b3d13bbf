import { ATTR_CLOUD_PLATFORM, ATTR_CLOUD_PROVIDER, ATTR_SERVICE_INSTANCE_ID, ATTR_SERVICE_NAMESPACE, CLOUD_PLATFORM_VALUE_AWS_ELASTIC_BEANSTALK } from "../semconv.mjs";
import { context, diag } from "@opentelemetry/api";
import { suppressTracing } from "@opentelemetry/core";
import { ATTR_SERVICE_NAME, ATTR_SERVICE_VERSION } from "@opentelemetry/semantic-conventions";
import * as fs from "fs";
import * as util from "util";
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
		const dataPromise = context.with(suppressTracing(context.active()), () => this._gatherData());
		const attrNames = [
			ATTR_CLOUD_PROVIDER,
			ATTR_CLOUD_PLATFORM,
			ATTR_SERVICE_NAME,
			ATTR_SERVICE_NAMESPACE,
			ATTR_SERVICE_VERSION,
			ATTR_SERVICE_INSTANCE_ID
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
				[ATTR_CLOUD_PROVIDER]: "aws",
				[ATTR_CLOUD_PLATFORM]: CLOUD_PLATFORM_VALUE_AWS_ELASTIC_BEANSTALK,
				[ATTR_SERVICE_NAME]: CLOUD_PLATFORM_VALUE_AWS_ELASTIC_BEANSTALK,
				[ATTR_SERVICE_NAMESPACE]: parsedData.environment_name,
				[ATTR_SERVICE_VERSION]: parsedData.version_label,
				[ATTR_SERVICE_INSTANCE_ID]: parsedData.deployment_id
			};
		} catch (e) {
			diag.debug(`AwsBeanstalkDetector: did not detect resource: ${e.message}`);
			return {};
		}
	}
};
const awsBeanstalkDetector = new AwsBeanstalkDetector();
export { AwsBeanstalkDetector, awsBeanstalkDetector };

//# sourceMappingURL=AwsBeanstalkDetector.mjs.map