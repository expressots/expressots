"use strict";
const require_runtime = require("../_virtual/_rolldown/runtime.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
let gcp_metadata = require("gcp-metadata");
gcp_metadata = require_runtime.__toESM(gcp_metadata);
// src/detectors/faas.ts
/**
* Implementation in this file copied from
* https://github.com/GoogleCloudPlatform/opentelemetry-operations-go/blob/v1.8.0/detectors/gcp/faas.go
*/
const ID_METADATA_ATTR = "id";
const CLOUD_RUN_CONFIG_ENV = "K_CONFIGURATION";
const CLOUD_FUNCTION_TARGET_ENV = "FUNCTION_TARGET";
const CLOUD_RUN_JOB_ENV = "CLOUD_RUN_JOB";
const CLOUD_RUN_EXECUTION_ENV = "CLOUD_RUN_EXECUTION";
const CLOUD_RUN_TASK_INDEX_ENV = "CLOUD_RUN_TASK_INDEX";
const FAAS_SERVICE_ENV = "K_SERVICE";
const FAAS_REVISION_ENV = "K_REVISION";
const REGION_METADATA_ATTR = "region";
async function onCloudRun() {
	return process.env[CLOUD_RUN_CONFIG_ENV] !== void 0;
}
async function onCloudFunctions() {
	return process.env[CLOUD_FUNCTION_TARGET_ENV] !== void 0;
}
async function onCloudRunJob() {
	return process.env[CLOUD_RUN_JOB_ENV] !== void 0;
}
/**
* The name of the Cloud Run or Cloud Function. Check that {@link onCloudRun()} or {@link
* onCloudFunctions()} is true before calling this, or it may throw exceptions.
*/
async function faasName() {
	return lookupEnv(FAAS_SERVICE_ENV);
}
/**
* The version/revision of the Cloud Run or Cloud Function. Check that {@link onCloudRun()} or
* {@link onCloudFunctions()} is true before calling this, or it may throw exceptions.
*/
async function faasVersion() {
	return lookupEnv(FAAS_REVISION_ENV);
}
/**
* The name of the Cloud Run job. Check that {@link onCloudRunJob()} is true before calling this,
* or it may throw exceptions.
*/
async function cloudRunJobName() {
	return lookupEnv(CLOUD_RUN_JOB_ENV);
}
/**
* The execution name of the Cloud Run job, or undefined if unset or empty.
*/
async function cloudRunJobExecution() {
	return process.env[CLOUD_RUN_EXECUTION_ENV] || void 0;
}
/**
* The task index of the Cloud Run job, or undefined if unset, empty, or not an integer.
*/
async function cloudRunJobTaskIndex() {
	const val = process.env[CLOUD_RUN_TASK_INDEX_ENV];
	if (!val) return;
	const trimmed = val.trim();
	if (!/^-?\d+$/.test(trimmed)) {
		_opentelemetry_api.diag.warn("Environment variable %s is not a valid integer: %s", CLOUD_RUN_TASK_INDEX_ENV, val);
		return;
	}
	const parsed = Number.parseInt(trimmed, 10);
	if (!Number.isSafeInteger(parsed)) {
		_opentelemetry_api.diag.warn("Environment variable %s is out of safe integer range: %s", CLOUD_RUN_TASK_INDEX_ENV, val);
		return;
	}
	return parsed;
}
/**
* The ID for the running instance of a Cloud Run or Cloud Function. Check that {@link
* onCloudRun()} or {@link onCloudFunctions()} is true before calling this, or it may throw
* exceptions.
*/
async function faasInstance() {
	return (await gcp_metadata.instance(ID_METADATA_ATTR)).toString();
}
/**
* The cloud region where the running instance of a Cloud Run or Cloud Function is located.
* Check that {@link onCloudRun()} or {@link onCloudFunctions()} is true before calling this,
* or it may throw exceptions.
*/
async function faasCloudRegion() {
	const region = await gcp_metadata.instance(REGION_METADATA_ATTR);
	return region.slice(region.lastIndexOf("/") + 1);
}
function lookupEnv(key) {
	const val = process.env[key];
	if (val === void 0) throw new Error(`Environment variable ${key} not found`);
	return val;
}
exports.cloudRunJobExecution = cloudRunJobExecution;
exports.cloudRunJobName = cloudRunJobName;
exports.cloudRunJobTaskIndex = cloudRunJobTaskIndex;
exports.faasCloudRegion = faasCloudRegion;
exports.faasInstance = faasInstance;
exports.faasName = faasName;
exports.faasVersion = faasVersion;
exports.onCloudFunctions = onCloudFunctions;
exports.onCloudRun = onCloudRun;
exports.onCloudRunJob = onCloudRunJob;

//# sourceMappingURL=faas.cjs.map