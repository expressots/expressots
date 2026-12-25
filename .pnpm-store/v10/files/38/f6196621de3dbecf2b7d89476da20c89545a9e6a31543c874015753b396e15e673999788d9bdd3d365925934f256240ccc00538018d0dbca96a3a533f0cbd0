"use strict";
const require_runtime = require("../_virtual/_rolldown/runtime.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
let gcp_metadata = require("gcp-metadata");
gcp_metadata = require_runtime.__toESM(gcp_metadata);
// src/detectors/gce.ts
/**
* Implementation in this file copied from
* https://github.com/GoogleCloudPlatform/opentelemetry-operations-go/blob/v1.8.0/detectors/gcp/gce.go
*/
const MACHINE_TYPE_METADATA_ATTR = "machine-type";
const ID_METADATA_ATTR = "id";
const HOST_NAME_METADATA_ATTR = "name";
const INSTANCE_HOSTNAME_METADATA_ATTR = "hostname";
const ZONE_METADATA_ATTR = "zone";
const CREATED_BY_METADATA_ATTR = "attributes/created-by";
const CREATED_BY_MIG_RE = /^projects\/[^/]+\/(?<type>zones|regions)\/(?<location>[^/]+)\/instanceGroupManagers\/(?<name>[^/]+)$/;
async function onGce() {
	try {
		await gcp_metadata.instance(MACHINE_TYPE_METADATA_ATTR);
		return true;
	} catch (err) {
		_opentelemetry_api.diag.debug("Could not fetch metadata attribute %s, assuming not on GCE. Error was %s", MACHINE_TYPE_METADATA_ATTR, err);
		return false;
	}
}
/**
* The machine type of the instance on which this program is running. Check that {@link
* onGce()} is true before calling this, or it may throw exceptions.
*/
async function hostType() {
	return gcp_metadata.instance(MACHINE_TYPE_METADATA_ATTR);
}
/**
* The instance ID of the instance on which this program is running. Check that {@link onGce()}
* is true before calling this, or it may throw exceptions.
*/
async function hostId() {
	return (await gcp_metadata.instance(ID_METADATA_ATTR)).toString();
}
/**
* The instance ID of the instance on which this program is running. Check that {@link onGce()}
* is true before calling this, or it may throw exceptions.
*/
async function hostName() {
	return gcp_metadata.instance(HOST_NAME_METADATA_ATTR);
}
/**
* The full hostname of the GCE instance on which this program is running, or
* undefined if the metadata attribute is unavailable.
*/
async function instanceHostname() {
	try {
		return await gcp_metadata.instance(INSTANCE_HOSTNAME_METADATA_ATTR) || void 0;
	} catch (err) {
		_opentelemetry_api.diag.debug("Could not fetch metadata attribute %s. Error was %s", INSTANCE_HOSTNAME_METADATA_ATTR, err);
		return;
	}
}
/**
* The Managed Instance Group (MIG) that created this GCE instance, if any.
* Returns undefined if the instance is not part of a MIG or the metadata
* attribute is unavailable or unrecognized.
*/
async function managedInstanceGroup() {
	let createdBy;
	try {
		createdBy = await gcp_metadata.instance(CREATED_BY_METADATA_ATTR);
	} catch (err) {
		_opentelemetry_api.diag.debug("Could not fetch metadata attribute %s, assuming not in a MIG. Error was %s", CREATED_BY_METADATA_ATTR, err);
		return;
	}
	if (typeof createdBy !== "string") return;
	const match = CREATED_BY_MIG_RE.exec(createdBy.trim());
	if (!match?.groups) return;
	const { type, location, name } = match.groups;
	return {
		name,
		location,
		type: type === "zones" ? "zone" : "region"
	};
}
/**
* The zone and region in which this program is running. Check that {@link onGce()} is true
* before calling this, or it may throw exceptions.
*/
async function availabilityZoneAndRegion() {
	const fullZone = await gcp_metadata.instance(ZONE_METADATA_ATTR);
	const { zone, region } = fullZone.match(/projects\/\d+\/zones\/(?<zone>(?<region>\w+-\w+)-\w+)/)?.groups ?? {};
	if (!zone || !region) throw new Error(`zone was not in the expected format: projects/PROJECT_NUM/zones/COUNTRY-REGION-ZONE. Got ${fullZone}`);
	return {
		zone,
		region
	};
}
exports.availabilityZoneAndRegion = availabilityZoneAndRegion;
exports.hostId = hostId;
exports.hostName = hostName;
exports.hostType = hostType;
exports.instanceHostname = instanceHostname;
exports.managedInstanceGroup = managedInstanceGroup;
exports.onGce = onGce;

//# sourceMappingURL=gce.cjs.map