import { ATTR_CLOUD_ACCOUNT_ID, ATTR_CLOUD_AVAILABILITY_ZONE, ATTR_CLOUD_PLATFORM, ATTR_CLOUD_PROVIDER, ATTR_CLOUD_REGION, ATTR_CLOUD_RESOURCE_ID, ATTR_FAAS_INSTANCE, ATTR_FAAS_NAME, ATTR_FAAS_VERSION, ATTR_GCP_CLOUD_RUN_JOB_EXECUTION, ATTR_GCP_CLOUD_RUN_JOB_TASK_INDEX, ATTR_GCP_GCE_INSTANCE_GROUP_MANAGER_NAME, ATTR_GCP_GCE_INSTANCE_GROUP_MANAGER_REGION, ATTR_GCP_GCE_INSTANCE_GROUP_MANAGER_ZONE, ATTR_GCP_GCE_INSTANCE_HOSTNAME, ATTR_GCP_GCE_INSTANCE_NAME, ATTR_HOST_ID, ATTR_HOST_NAME, ATTR_HOST_TYPE, ATTR_K8S_CLUSTER_NAME, CLOUD_PLATFORM_VALUE_GCP_APP_ENGINE, CLOUD_PLATFORM_VALUE_GCP_CLOUD_FUNCTIONS, CLOUD_PLATFORM_VALUE_GCP_CLOUD_RUN, CLOUD_PLATFORM_VALUE_GCP_COMPUTE_ENGINE, CLOUD_PLATFORM_VALUE_GCP_KUBERNETES_ENGINE } from "../semconv.mjs";
import { cloudRunJobExecution, cloudRunJobName, cloudRunJobTaskIndex, faasCloudRegion, faasInstance, faasName, faasVersion, onCloudFunctions, onCloudRun, onCloudRunJob } from "./faas.mjs";
import { onAppEngine, onAppEngineStandard, serviceInstance, serviceName, serviceVersion, standardAvailabilityZone, standardCloudRegion } from "./gae.mjs";
import { availabilityZoneAndRegion, hostId, hostName, hostType, instanceHostname, managedInstanceGroup, onGce } from "./gce.mjs";
import { availabilityZoneOrRegion, clusterName, hostId as hostId$1, onGke } from "./gke.mjs";
import { context } from "@opentelemetry/api";
import { suppressTracing } from "@opentelemetry/core";
import { emptyResource, resourceFromAttributes } from "@opentelemetry/resources";
import * as metadata from "gcp-metadata";
// src/detectors/GcpDetector.ts
const ATTRIBUTE_NAMES = [
	ATTR_CLOUD_PLATFORM,
	ATTR_CLOUD_AVAILABILITY_ZONE,
	ATTR_CLOUD_REGION,
	ATTR_CLOUD_RESOURCE_ID,
	ATTR_K8S_CLUSTER_NAME,
	ATTR_HOST_TYPE,
	ATTR_HOST_ID,
	ATTR_HOST_NAME,
	ATTR_CLOUD_PROVIDER,
	ATTR_CLOUD_ACCOUNT_ID,
	ATTR_FAAS_NAME,
	ATTR_FAAS_VERSION,
	ATTR_FAAS_INSTANCE,
	ATTR_GCP_CLOUD_RUN_JOB_EXECUTION,
	ATTR_GCP_CLOUD_RUN_JOB_TASK_INDEX,
	ATTR_GCP_GCE_INSTANCE_NAME,
	ATTR_GCP_GCE_INSTANCE_HOSTNAME,
	ATTR_GCP_GCE_INSTANCE_GROUP_MANAGER_NAME,
	ATTR_GCP_GCE_INSTANCE_GROUP_MANAGER_REGION,
	ATTR_GCP_GCE_INSTANCE_GROUP_MANAGER_ZONE
];
async function detect() {
	if (!await metadata.isAvailable()) return emptyResource();
	if (await onGke()) return await gkeResource();
	else if (await onCloudFunctions()) return await cloudFunctionsResource();
	else if (await onCloudRun()) return await cloudRunResource();
	else if (await onCloudRunJob()) return await cloudRunJobResource();
	else if (await onAppEngine()) return await gaeResource();
	else if (await onGce()) return await gceResource();
	return emptyResource();
}
async function gkeResource() {
	const [zoneOrRegion, k8sClusterName, hostId] = await Promise.all([
		availabilityZoneOrRegion(),
		clusterName(),
		hostId$1()
	]);
	return await makeResource({
		[ATTR_CLOUD_PLATFORM]: CLOUD_PLATFORM_VALUE_GCP_KUBERNETES_ENGINE,
		[zoneOrRegion.type === "zone" ? ATTR_CLOUD_AVAILABILITY_ZONE : ATTR_CLOUD_REGION]: zoneOrRegion.value,
		[ATTR_K8S_CLUSTER_NAME]: k8sClusterName,
		[ATTR_HOST_ID]: hostId
	});
}
async function cloudRunResource() {
	const [faasName$1, faasVersion$1] = await Promise.all([faasName(), faasVersion()]);
	return await faasResource(CLOUD_PLATFORM_VALUE_GCP_CLOUD_RUN, faasName$1, { [ATTR_FAAS_VERSION]: faasVersion$1 }, "services");
}
async function cloudRunJobResource() {
	const [faasName, jobExecution, jobTaskIndex] = await Promise.all([
		cloudRunJobName(),
		cloudRunJobExecution(),
		cloudRunJobTaskIndex()
	]);
	const extraAttrs = {};
	if (jobExecution !== void 0) extraAttrs[ATTR_GCP_CLOUD_RUN_JOB_EXECUTION] = jobExecution;
	if (jobTaskIndex !== void 0) extraAttrs[ATTR_GCP_CLOUD_RUN_JOB_TASK_INDEX] = jobTaskIndex;
	return await faasResource(CLOUD_PLATFORM_VALUE_GCP_CLOUD_RUN, faasName, extraAttrs, "jobs");
}
async function cloudFunctionsResource() {
	const [faasName$2, faasVersion$2] = await Promise.all([faasName(), faasVersion()]);
	return await faasResource(CLOUD_PLATFORM_VALUE_GCP_CLOUD_FUNCTIONS, faasName$2, { [ATTR_FAAS_VERSION]: faasVersion$2 });
}
async function faasResource(cloudPlatform, faasName, extraAttrs, cloudRunCollection) {
	const [faasInstance$1, faasCloudRegion$1, projectId] = await Promise.all([
		faasInstance(),
		faasCloudRegion(),
		metadata.project("project-id")
	]);
	const attrs = {
		[ATTR_CLOUD_PLATFORM]: cloudPlatform,
		[ATTR_FAAS_NAME]: faasName,
		[ATTR_FAAS_INSTANCE]: faasInstance$1,
		[ATTR_CLOUD_REGION]: faasCloudRegion$1,
		...extraAttrs
	};
	if (cloudRunCollection && projectId && faasCloudRegion$1 && faasName) attrs[ATTR_CLOUD_RESOURCE_ID] = `//run.googleapis.com/projects/${projectId}/locations/${faasCloudRegion$1}/${cloudRunCollection}/${faasName}`;
	return await makeResource(attrs, projectId);
}
async function gaeResource() {
	let zone, region;
	if (await onAppEngineStandard()) [zone, region] = await Promise.all([standardAvailabilityZone(), standardCloudRegion()]);
	else ({zone, region} = await availabilityZoneAndRegion());
	const [faasName, faasVersion, faasInstance] = await Promise.all([
		serviceName(),
		serviceVersion(),
		serviceInstance()
	]);
	return await makeResource({
		[ATTR_CLOUD_PLATFORM]: CLOUD_PLATFORM_VALUE_GCP_APP_ENGINE,
		[ATTR_FAAS_NAME]: faasName,
		[ATTR_FAAS_VERSION]: faasVersion,
		[ATTR_FAAS_INSTANCE]: faasInstance,
		[ATTR_CLOUD_AVAILABILITY_ZONE]: zone,
		[ATTR_CLOUD_REGION]: region
	});
}
async function gceResource() {
	const [zoneAndRegion, hostType$1, hostId$2, hostName$1, instanceHostname$1, mig] = await Promise.all([
		availabilityZoneAndRegion(),
		hostType(),
		hostId(),
		hostName(),
		instanceHostname(),
		managedInstanceGroup()
	]);
	const attrs = {
		[ATTR_CLOUD_PLATFORM]: CLOUD_PLATFORM_VALUE_GCP_COMPUTE_ENGINE,
		[ATTR_CLOUD_AVAILABILITY_ZONE]: zoneAndRegion.zone,
		[ATTR_CLOUD_REGION]: zoneAndRegion.region,
		[ATTR_HOST_TYPE]: hostType$1,
		[ATTR_HOST_ID]: hostId$2,
		[ATTR_HOST_NAME]: hostName$1,
		[ATTR_GCP_GCE_INSTANCE_NAME]: hostName$1
	};
	if (instanceHostname$1 !== void 0) attrs[ATTR_GCP_GCE_INSTANCE_HOSTNAME] = instanceHostname$1;
	if (mig !== void 0) {
		attrs[ATTR_GCP_GCE_INSTANCE_GROUP_MANAGER_NAME] = mig.name;
		if (mig.type === "zone") attrs[ATTR_GCP_GCE_INSTANCE_GROUP_MANAGER_ZONE] = mig.location;
		else attrs[ATTR_GCP_GCE_INSTANCE_GROUP_MANAGER_REGION] = mig.location;
	}
	return await makeResource(attrs);
}
async function makeResource(attrs, projectId) {
	const project = projectId ?? await metadata.project("project-id");
	return resourceFromAttributes({
		[ATTR_CLOUD_PROVIDER]: "gcp",
		[ATTR_CLOUD_ACCOUNT_ID]: project,
		...attrs
	});
}
/**
* Google Cloud resource detector which populates attributes based on the environment this
* process is running in. If not on GCP, returns an empty resource.
*/
var GcpDetector = class {
	async _asyncAttributes() {
		return (await context.with(suppressTracing(context.active()), detect)).attributes;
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
export { GcpDetector, gcpDetector };

//# sourceMappingURL=GcpDetector.mjs.map