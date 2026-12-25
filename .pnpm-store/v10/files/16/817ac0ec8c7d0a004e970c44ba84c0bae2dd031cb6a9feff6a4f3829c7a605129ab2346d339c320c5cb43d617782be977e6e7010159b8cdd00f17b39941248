"use strict";
const require_runtime = require("../_virtual/_rolldown/runtime.cjs");
const require_gce = require("./gce.cjs");
let gcp_metadata = require("gcp-metadata");
gcp_metadata = require_runtime.__toESM(gcp_metadata);
// src/detectors/gke.ts
/**
* Implementation in this file copied from
* https://github.com/GoogleCloudPlatform/opentelemetry-operations-go/blob/v1.8.0/detectors/gcp/gke.go
*/
const KUBERNETES_SERVICE_HOST_ENV = "KUBERNETES_SERVICE_HOST";
const CLUSTER_NAME_METADATA_ATTR = "attributes/cluster-name";
const CLUSTER_LOCATION_METADATA_ATTR = "attributes/cluster-location";
async function onGke() {
	return process.env[KUBERNETES_SERVICE_HOST_ENV] !== void 0;
}
/**
* The instance ID of the instance on which this program is running. Check that {@link onGke()}
* is true before calling this, or it may throw exceptions.
*/
async function hostId() {
	return await require_gce.hostId();
}
/**
* The name of the GKE cluster in which this program is running. Check that {@link onGke()} is
* true before calling this, or it may throw exceptions.
*/
async function clusterName() {
	return gcp_metadata.instance(CLUSTER_NAME_METADATA_ATTR);
}
/**
* The location of the cluster and whether the cluster is zonal or regional. Check that {@link
* onGke()} is true before calling this, or it may throw exceptions.
*/
async function availabilityZoneOrRegion() {
	const clusterLocation = await gcp_metadata.instance(CLUSTER_LOCATION_METADATA_ATTR);
	switch (countChar(clusterLocation, "-")) {
		case 1: return {
			type: "region",
			value: clusterLocation
		};
		case 2: return {
			type: "zone",
			value: clusterLocation
		};
		default: throw new Error(`unrecognized format for cluster location: ${clusterLocation}`);
	}
}
function countChar(s, char) {
	let count = 0;
	for (let i = 0; i < s.length; i++) if (s[i] === char) count += 1;
	return count;
}
exports.availabilityZoneOrRegion = availabilityZoneOrRegion;
exports.clusterName = clusterName;
exports.hostId = hostId;
exports.onGke = onGke;

//# sourceMappingURL=gke.cjs.map