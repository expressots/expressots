"use strict";
const require_runtime = require("../_virtual/_rolldown/runtime.cjs");
const require_semconv = require("../semconv.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_core = require("@opentelemetry/core");
let fs = require("fs");
fs = require_runtime.__toESM(fs);
let util = require("util");
util = require_runtime.__toESM(util);
let http = require("http");
http = require_runtime.__toESM(http);
let os = require("os");
os = require_runtime.__toESM(os);
// src/detectors/AwsEcsDetector.ts
const HTTP_TIMEOUT_IN_MS = 1e3;
/**
* The AwsEcsDetector can be used to detect if a process is running in AWS
* ECS and return a {@link Resource} populated with data about the ECS
* plugins of AWS X-Ray. Returns an empty Resource if detection fails.
*/
var AwsEcsDetector = class AwsEcsDetector {
	static CONTAINER_ID_LENGTH = 64;
	static CONTAINER_ID_LENGTH_MIN = 32;
	static DEFAULT_CGROUP_PATH = "/proc/self/cgroup";
	static readFileAsync = util.promisify(fs.readFile);
	detect() {
		return { attributes: _opentelemetry_api.context.with((0, _opentelemetry_core.suppressTracing)(_opentelemetry_api.context.active()), () => this._getAttributes()) };
	}
	_getAttributes() {
		if (!process.env.ECS_CONTAINER_METADATA_URI_V4 && !process.env.ECS_CONTAINER_METADATA_URI) {
			_opentelemetry_api.diag.debug("AwsEcsDetector: Process is not on ECS");
			return {};
		}
		const dataPromise = this._gatherData();
		const attrNames = [
			require_semconv.ATTR_CLOUD_PROVIDER,
			require_semconv.ATTR_CLOUD_PLATFORM,
			require_semconv.ATTR_CONTAINER_NAME,
			require_semconv.ATTR_CONTAINER_ID,
			require_semconv.ATTR_AWS_ECS_CONTAINER_ARN,
			require_semconv.ATTR_AWS_ECS_CLUSTER_ARN,
			require_semconv.ATTR_AWS_ECS_LAUNCHTYPE,
			require_semconv.ATTR_AWS_ECS_TASK_ARN,
			require_semconv.ATTR_AWS_ECS_TASK_FAMILY,
			require_semconv.ATTR_AWS_ECS_TASK_REVISION,
			require_semconv.ATTR_CLOUD_ACCOUNT_ID,
			require_semconv.ATTR_CLOUD_REGION,
			require_semconv.ATTR_CLOUD_RESOURCE_ID,
			require_semconv.ATTR_CLOUD_AVAILABILITY_ZONE,
			require_semconv.ATTR_AWS_LOG_GROUP_NAMES,
			require_semconv.ATTR_AWS_LOG_GROUP_ARNS,
			require_semconv.ATTR_AWS_LOG_STREAM_NAMES,
			require_semconv.ATTR_AWS_LOG_STREAM_ARNS
		];
		const attributes = {};
		attrNames.forEach((name) => {
			attributes[name] = dataPromise.then((data) => data[name]);
		});
		return attributes;
	}
	async _gatherData() {
		try {
			const data = {
				[require_semconv.ATTR_CLOUD_PROVIDER]: "aws",
				[require_semconv.ATTR_CLOUD_PLATFORM]: require_semconv.CLOUD_PLATFORM_VALUE_AWS_ECS,
				[require_semconv.ATTR_CONTAINER_NAME]: os.hostname(),
				[require_semconv.ATTR_CONTAINER_ID]: await this._getContainerId()
			};
			const metadataUrl = process.env.ECS_CONTAINER_METADATA_URI_V4;
			if (metadataUrl) {
				const [containerMetadata, taskMetadata] = await Promise.all([AwsEcsDetector._getUrlAsJson(metadataUrl), AwsEcsDetector._getUrlAsJson(`${metadataUrl}/task`)]);
				AwsEcsDetector._addMetadataV4Attrs(data, containerMetadata, taskMetadata);
				AwsEcsDetector._addLogAttrs(data, containerMetadata);
			}
			return data;
		} catch {
			return {};
		}
	}
	/**
	* Read container ID from cgroup file
	* In ECS, even if we fail to find target file
	* or target file does not contain container ID
	* we do not throw an error but throw warning message
	* and then return undefined.
	*/
	async _getContainerId() {
		try {
			const lines = (await AwsEcsDetector.readFileAsync(AwsEcsDetector.DEFAULT_CGROUP_PATH, "utf8")).split("\n").map((s) => s.trim()).filter(Boolean);
			for (const line of lines) {
				const id = this._extractPrimaryEcsContainerId(line);
				if (id) return id;
			}
			for (const line of lines) {
				const id = this._extractLastSegmentContainerId(line);
				if (id) return id;
			}
			for (const line of lines) {
				const id = this._extractLegacyContainerId(line);
				if (id) return id;
			}
		} catch (e) {
			_opentelemetry_api.diag.debug("AwsEcsDetector failed to read container ID", e);
		}
	}
	_extractPrimaryEcsContainerId(line) {
		const match = line.match(/\/ecs\/[a-fA-F0-9-]+\/([a-fA-F0-9-]+)$/);
		if (match && match[1] && match[1].length >= AwsEcsDetector.CONTAINER_ID_LENGTH_MIN && match[1].length <= AwsEcsDetector.CONTAINER_ID_LENGTH) return match[1];
	}
	_extractLastSegmentContainerId(line) {
		const parts = line.split("/");
		if (parts.length <= 1) return void 0;
		const last = parts[parts.length - 1];
		if (last && last.length >= AwsEcsDetector.CONTAINER_ID_LENGTH_MIN && last.length <= AwsEcsDetector.CONTAINER_ID_LENGTH && /^[a-fA-F0-9-]+$/.test(last)) return last;
	}
	_extractLegacyContainerId(line) {
		if (line.length > AwsEcsDetector.CONTAINER_ID_LENGTH) return line.substring(line.length - AwsEcsDetector.CONTAINER_ID_LENGTH);
	}
	/**
	* Add metadata-v4-related resource attributes to `data` (in-place)
	*/
	static _addMetadataV4Attrs(data, containerMetadata, taskMetadata) {
		const launchType = taskMetadata["LaunchType"];
		const taskArn = taskMetadata["TaskARN"];
		const baseArn = taskArn.substring(0, taskArn.lastIndexOf(":"));
		const cluster = taskMetadata["Cluster"];
		const accountId = AwsEcsDetector._getAccountFromArn(taskArn);
		const region = AwsEcsDetector._getRegionFromArn(taskArn);
		const availabilityZone = taskMetadata?.AvailabilityZone;
		const clusterArn = cluster.startsWith("arn:") ? cluster : `${baseArn}:cluster/${cluster}`;
		const containerArn = containerMetadata["ContainerARN"];
		data[require_semconv.ATTR_AWS_ECS_CONTAINER_ARN] = containerArn;
		data[require_semconv.ATTR_AWS_ECS_CLUSTER_ARN] = clusterArn;
		data[require_semconv.ATTR_AWS_ECS_LAUNCHTYPE] = launchType?.toLowerCase();
		data[require_semconv.ATTR_AWS_ECS_TASK_ARN] = taskArn;
		data[require_semconv.ATTR_AWS_ECS_TASK_FAMILY] = taskMetadata["Family"];
		data[require_semconv.ATTR_AWS_ECS_TASK_REVISION] = taskMetadata["Revision"];
		data[require_semconv.ATTR_CLOUD_ACCOUNT_ID] = accountId;
		data[require_semconv.ATTR_CLOUD_REGION] = region;
		data[require_semconv.ATTR_CLOUD_RESOURCE_ID] = containerArn;
		if (availabilityZone) data[require_semconv.ATTR_CLOUD_AVAILABILITY_ZONE] = availabilityZone;
	}
	static _addLogAttrs(data, containerMetadata) {
		if (containerMetadata["LogDriver"] !== "awslogs" || !containerMetadata["LogOptions"]) return;
		const containerArn = containerMetadata["ContainerARN"];
		const logOptions = containerMetadata["LogOptions"];
		const logsRegion = logOptions["awslogs-region"] || AwsEcsDetector._getRegionFromArn(containerArn);
		const awsAccount = AwsEcsDetector._getAccountFromArn(containerArn);
		const awsPartition = AwsEcsDetector._getPartitionFromArn(containerArn);
		const logsGroupName = logOptions["awslogs-group"];
		const logsGroupArn = `arn:${awsPartition}:logs:${logsRegion}:${awsAccount}:log-group:${logsGroupName}`;
		const logsStreamName = logOptions["awslogs-stream"];
		const logsStreamArn = `arn:${awsPartition}:logs:${logsRegion}:${awsAccount}:log-group:${logsGroupName}:log-stream:${logsStreamName}`;
		data[require_semconv.ATTR_AWS_LOG_GROUP_NAMES] = [logsGroupName];
		data[require_semconv.ATTR_AWS_LOG_GROUP_ARNS] = [logsGroupArn];
		data[require_semconv.ATTR_AWS_LOG_STREAM_NAMES] = [logsStreamName];
		data[require_semconv.ATTR_AWS_LOG_STREAM_ARNS] = [logsStreamArn];
	}
	static _getAccountFromArn(containerArn) {
		return /arn:[^:]+:ecs:[^:]+:([^:]+):.*/.exec(containerArn)[1];
	}
	static _getRegionFromArn(containerArn) {
		return /arn:[^:]+:ecs:([^:]+):.*/.exec(containerArn)[1];
	}
	static _getPartitionFromArn(containerArn) {
		return /arn:([^:]+):ecs:.*/.exec(containerArn)[1];
	}
	static _getUrlAsJson(url) {
		return new Promise((resolve, reject) => {
			const request = http.get(url, (response) => {
				if (response.statusCode && response.statusCode >= 400) reject(/* @__PURE__ */ new Error(`Request to '${url}' failed with status ${response.statusCode}`));
				let responseBody = "";
				response.on("data", (chunk) => responseBody += chunk.toString());
				response.on("end", () => resolve(responseBody));
				request.on("error", reject);
			});
			request.setTimeout(HTTP_TIMEOUT_IN_MS, () => {
				request.destroy();
			});
			request.on("error", reject);
			request.end();
		}).then((responseBodyRaw) => JSON.parse(responseBodyRaw));
	}
};
const awsEcsDetector = new AwsEcsDetector();
exports.AwsEcsDetector = AwsEcsDetector;
exports.awsEcsDetector = awsEcsDetector;

//# sourceMappingURL=AwsEcsDetector.cjs.map