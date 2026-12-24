"use strict";
const require_runtime = require("../_virtual/_rolldown/runtime.cjs");
const require_faas = require("./faas.cjs");
let gcp_metadata = require("gcp-metadata");
gcp_metadata = require_runtime.__toESM(gcp_metadata);
// src/detectors/gae.ts
/**
* Implementation in this file copied from
* https://github.com/GoogleCloudPlatform/opentelemetry-operations-go/blob/v1.8.0/detectors/gcp/app_engine.go
*/
const GAE_SERVICE_ENV = "GAE_SERVICE";
const GAE_VERSION_ENV = "GAE_VERSION";
const GAE_INSTANCE_ENV = "GAE_INSTANCE";
const GAE_ENV = "GAE_ENV";
const GAE_STANDARD = "standard";
const ZONE_METADATA_ATTR = "zone";
async function onAppEngineStandard() {
	return process.env[GAE_ENV] === GAE_STANDARD;
}
async function onAppEngine() {
	return process.env[GAE_SERVICE_ENV] !== void 0;
}
/**
* The service name of the app engine service. Check that {@link onAppEngine()} is true before
* calling this, or it may throw exceptions.
*/
async function serviceName() {
	return lookupEnv(GAE_SERVICE_ENV);
}
/**
* The service version of the app engine service. Check that {@link onAppEngine()} is true
* before calling this, or it may throw exceptions.
*/
async function serviceVersion() {
	return lookupEnv(GAE_VERSION_ENV);
}
/**
* The service instance of the app engine service. Check that {@link onAppEngine()} is true
* before calling this, or it may throw exceptions.
*/
async function serviceInstance() {
	return lookupEnv(GAE_INSTANCE_ENV);
}
/**
* The zone the app engine service is running in. Check that {@link onAppEngineStandard()} is
* true before calling this, or it may throw exceptions.
*/
async function standardAvailabilityZone() {
	const zone = await gcp_metadata.instance(ZONE_METADATA_ATTR);
	return zone.slice(zone.lastIndexOf("/") + 1);
}
/**
* The region the app engine service is running in. Check that {@link onAppEngineStandard()} is
* true before calling this, or it may throw exceptions.
*/
async function standardCloudRegion() {
	return await require_faas.faasCloudRegion();
}
function lookupEnv(key) {
	const val = process.env[key];
	if (val === void 0) throw new Error(`Environment variable ${key} not found`);
	return val;
}
exports.onAppEngine = onAppEngine;
exports.onAppEngineStandard = onAppEngineStandard;
exports.serviceInstance = serviceInstance;
exports.serviceName = serviceName;
exports.serviceVersion = serviceVersion;
exports.standardAvailabilityZone = standardAvailabilityZone;
exports.standardCloudRegion = standardCloudRegion;

//# sourceMappingURL=gae.cjs.map