"use strict";
const require_runtime = require("../_virtual/_rolldown/runtime.cjs");
const require_semconv = require("../semconv.cjs");
const require_faas = require("./faas.cjs");
const require_gae = require("./gae.cjs");
const require_gce = require("./gce.cjs");
const require_gke = require("./gke.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_core = require("@opentelemetry/core");
let _opentelemetry_resources = require("@opentelemetry/resources");
let gcp_metadata = require("gcp-metadata");
gcp_metadata = require_runtime.__toESM(gcp_metadata);
// src/detectors/GcpDetector.ts
const ATTRIBUTE_NAMES = [
	require_semconv.ATTR_CLOUD_PLATFORM,
	require_semconv.ATTR_CLOUD_AVAILABILITY_ZONE,
	require_semconv.ATTR_CLOUD_REGION,
	require_semconv.ATTR_CLOUD_RESOURCE_ID,
	require_semconv.ATTR_K8S_CLUSTER_NAME,
	require_semconv.ATTR_HOST_TYPE,
	require_semconv.ATTR_HOST_ID,
	require_semconv.ATTR_HOST_NAME,
	require_semconv.ATTR_CLOUD_PROVIDER,
	require_semconv.ATTR_CLOUD_ACCOUNT_ID,
	require_semconv.ATTR_FAAS_NAME,
	require_semconv.ATTR_FAAS_VERSION,
	require_semconv.ATTR_FAAS_INSTANCE,
	require_semconv.ATTR_GCP_CLOUD_RUN_JOB_EXECUTION,
	require_semconv.ATTR_GCP_CLOUD_RUN_JOB_TASK_INDEX,
	require_semconv.ATTR_GCP_GCE_INSTANCE_NAME,
	require_semconv.ATTR_GCP_GCE_INSTANCE_HOSTNAME,
	require_semconv.ATTR_GCP_GCE_INSTANCE_GROUP_MANAGER_NAME,
	require_semconv.ATTR_GCP_GCE_INSTANCE_GROUP_MANAGER_REGION,
	require_semconv.ATTR_GCP_GCE_INSTANCE_GROUP_MANAGER_ZONE
];
async function detect() {
	if (!await gcp_metadata.isAvailable()) return (0, _opentelemetry_resources.emptyResource)();
	if (await require_gke.onGke()) return await gkeResource();
	else if (await require_faas.onCloudFunctions()) return await cloudFunctionsResource();
	else if (await require_faas.onCloudRun()) return await cloudRunResource();
	else if (await require_faas.onCloudRunJob()) return await cloudRunJobResource();
	else if (await require_gae.onAppEngine()) return await gaeResource();
	else if (await require_gce.onGce()) return await gceResource();
	return (0, _opentelemetry_resources.emptyResource)();
}
async function gkeResource() {
	const [zoneOrRegion, k8sClusterName, hostId] = await Promise.all([
		require_gke.availabilityZoneOrRegion(),
		require_gke.clusterName(),
		require_gke.hostId()
	]);
	return await makeResource({
		[require_semconv.ATTR_CLOUD_PLATFORM]: require_semconv.CLOUD_PLATFORM_VALUE_GCP_KUBERNETES_ENGINE,
		[zoneOrRegion.type === "zone" ? require_semconv.ATTR_CLOUD_AVAILABILITY_ZONE : require_semconv.ATTR_CLOUD_REGION]: zoneOrRegion.value,
		[require_semconv.ATTR_K8S_CLUSTER_NAME]: k8sClusterName,
		[require_semconv.ATTR_HOST_ID]: hostId
	});
}
async function cloudRunResource() {
	const [faasName$1, faasVersion$1] = await Promise.all([require_faas.faasName(), require_faas.faasVersion()]);
	return await faasResource(require_semconv.CLOUD_PLATFORM_VALUE_GCP_CLOUD_RUN, faasName$1, { [require_semconv.ATTR_FAAS_VERSION]: faasVersion$1 }, "services");
}
async function cloudRunJobResource() {
	const [faasName, jobExecution, jobTaskIndex] = await Promise.all([
		require_faas.cloudRunJobName(),
		require_faas.cloudRunJobExecution(),
		require_faas.cloudRunJobTaskIndex()
	]);
	const extraAttrs = {};
	if (jobExecution !== void 0) extraAttrs[require_semconv.ATTR_GCP_CLOUD_RUN_JOB_EXECUTION] = jobExecution;
	if (jobTaskIndex !== void 0) extraAttrs[require_semconv.ATTR_GCP_CLOUD_RUN_JOB_TASK_INDEX] = jobTaskIndex;
	return await faasResource(require_semconv.CLOUD_PLATFORM_VALUE_GCP_CLOUD_RUN, faasName, extraAttrs, "jobs");
}
async function cloudFunctionsResource() {
	const [faasName$2, faasVersion$2] = await Promise.all([require_faas.faasName(), require_faas.faasVersion()]);
	return await faasResource(require_semconv.CLOUD_PLATFORM_VALUE_GCP_CLOUD_FUNCTIONS, faasName$2, { [require_semconv.ATTR_FAAS_VERSION]: faasVersion$2 });
}
async function faasResource(cloudPlatform, faasName, extraAttrs, cloudRunCollection) {
	const [faasInstance$1, faasCloudRegion$1, projectId] = await Promise.all([
		require_faas.faasInstance(),
		require_faas.faasCloudRegion(),
		gcp_metadata.project("project-id")
	]);
	const attrs = {
		[require_semconv.ATTR_CLOUD_PLATFORM]: cloudPlatform,
		[require_semconv.ATTR_FAAS_NAME]: faasName,
		[require_semconv.ATTR_FAAS_INSTANCE]: faasInstance$1,
		[require_semconv.ATTR_CLOUD_REGION]: faasCloudRegion$1,
		...extraAttrs
	};
	if (cloudRunCollection && projectId && faasCloudRegion$1 && faasName) attrs[require_semconv.ATTR_CLOUD_RESOURCE_ID] = `//run.googleapis.com/projects/${projectId}/locations/${faasCloudRegion$1}/${cloudRunCollection}/${faasName}`;
	return await makeResource(attrs, projectId);
}
async function gaeResource() {
	let zone, region;
	if (await require_gae.onAppEngineStandard()) [zone, region] = await Promise.all([require_gae.standardAvailabilityZone(), require_gae.standardCloudRegion()]);
	else ({zone, region} = await require_gce.availabilityZoneAndRegion());
	const [faasName, faasVersion, faasInstance] = await Promise.all([
		require_gae.serviceName(),
		require_gae.serviceVersion(),
		require_gae.serviceInstance()
	]);
	return await makeResource({
		[require_semconv.ATTR_CLOUD_PLATFORM]: require_semconv.CLOUD_PLATFORM_VALUE_GCP_APP_ENGINE,
		[require_semconv.ATTR_FAAS_NAME]: faasName,
		[require_semconv.ATTR_FAAS_VERSION]: faasVersion,
		[require_semconv.ATTR_FAAS_INSTANCE]: faasInstance,
		[require_semconv.ATTR_CLOUD_AVAILABILITY_ZONE]: zone,
		[require_semconv.ATTR_CLOUD_REGION]: region
	});
}
async function gceResource() {
	const [zoneAndRegion, hostType$1, hostId$2, hostName$1, instanceHostname$1, mig] = await Promise.all([
		require_gce.availabilityZoneAndRegion(),
		require_gce.hostType(),
		require_gce.hostId(),
		require_gce.hostName(),
		require_gce.instanceHostname(),
		require_gce.managedInstanceGroup()
	]);
	const attrs = {
		[require_semconv.ATTR_CLOUD_PLATFORM]: require_semconv.CLOUD_PLATFORM_VALUE_GCP_COMPUTE_ENGINE,
		[require_semconv.ATTR_CLOUD_AVAILABILITY_ZONE]: zoneAndRegion.zone,
		[require_semconv.ATTR_CLOUD_REGION]: zoneAndRegion.region,
		[require_semconv.ATTR_HOST_TYPE]: hostType$1,
		[require_semconv.ATTR_HOST_ID]: hostId$2,
		[require_semconv.ATTR_HOST_NAME]: hostName$1,
		[require_semconv.ATTR_GCP_GCE_INSTANCE_NAME]: hostName$1
	};
	if (instanceHostname$1 !== void 0) attrs[require_semconv.ATTR_GCP_GCE_INSTANCE_HOSTNAME] = instanceHostname$1;
	if (mig !== void 0) {
		attrs[require_semconv.ATTR_GCP_GCE_INSTANCE_GROUP_MANAGER_NAME] = mig.name;
		if (mig.type === "zone") attrs[require_semconv.ATTR_GCP_GCE_INSTANCE_GROUP_MANAGER_ZONE] = mig.location;
		else attrs[require_semconv.ATTR_GCP_GCE_INSTANCE_GROUP_MANAGER_REGION] = mig.location;
	}
	return await makeResource(attrs);
}
async function makeResource(attrs, projectId) {
	const project = projectId ?? await gcp_metadata.project("project-id");
	return (0, _opentelemetry_resources.resourceFromAttributes)({
		[require_semconv.ATTR_CLOUD_PROVIDER]: "gcp",
		[require_semconv.ATTR_CLOUD_ACCOUNT_ID]: project,
		...attrs
	});
}
/**
* Google Cloud resource detector which populates attributes based on the environment this
* process is running in. If not on GCP, returns an empty resource.
*/
var GcpDetector = class {
	async _asyncAttributes() {
		return (await _opentelemetry_api.context.with((0, _opentelemetry_core.suppressTracing)(_opentelemetry_api.context.active()), detect)).attributes;
	}
	detect() {
		const asyncAttributes = this._asyncAttributes();
		const attributes = {};
		ATTRIBUTE_NAMES.forEach((name) => {
			attributes[name] = asyncAttributes.then((data) => data[name]);
		});
		return { attributes };
	}
};
const gcpDetector = new GcpDetector();
exports.GcpDetector = GcpDetector;
exports.gcpDetector = gcpDetector;

//# sourceMappingURL=GcpDetector.cjs.map