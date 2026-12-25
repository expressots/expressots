// src/types.ts
const AZURE_APP_SERVICE_STAMP_RESOURCE_ATTRIBUTE = "azure.app.service.stamp";
const AZURE_RESOURCE_GROUP_NAME_ATTRIBUTE = "azure.resource_group.name";
const CLOUD_RESOURCE_ID_RESOURCE_ATTRIBUTE = "cloud.resource_id";
const REGION_NAME = "REGION_NAME";
const WEBSITE_HOME_STAMPNAME = "WEBSITE_HOME_STAMPNAME";
const WEBSITE_HOSTNAME = "WEBSITE_HOSTNAME";
const WEBSITE_INSTANCE_ID = "WEBSITE_INSTANCE_ID";
const WEBSITE_OWNER_NAME = "WEBSITE_OWNER_NAME";
const WEBSITE_RESOURCE_GROUP = "WEBSITE_RESOURCE_GROUP";
const WEBSITE_SITE_NAME = "WEBSITE_SITE_NAME";
const WEBSITE_SLOT_NAME = "WEBSITE_SLOT_NAME";
const WEBSITE_SKU = "WEBSITE_SKU";
const FUNCTIONS_VERSION = "FUNCTIONS_EXTENSION_VERSION";
const FUNCTIONS_MEM_LIMIT = "WEBSITE_MEMORY_LIMIT_MB";
const AZURE_VM_METADATA_HOST = "169.254.169.254";
const AZURE_VM_METADATA_PATH = "/metadata/instance/compute?api-version=2021-12-13&format=json";
const AZURE_VM_SCALE_SET_NAME_ATTRIBUTE = "azure.vm.scaleset.name";
const AZURE_VM_SKU_ATTRIBUTE = "azure.vm.sku";
const AZURE_CONTAINER_APP_INSTANCE_ID = "azure.container_app.instance.id";
const AZURE_CONTAINER_APP_NAME = "azure.container_app.name";
const AZURE_CONTAINER_APP_VERSION = "azure.container_app.version";
const CONTAINER_APP_NAME = "CONTAINER_APP_NAME";
const CONTAINER_APP_REVISION = "CONTAINER_APP_REVISION";
const CONTAINER_APP_HOSTNAME = "CONTAINER_APP_HOSTNAME";
const CONTAINER_APP_ENV_DNS_SUFFIX = "CONTAINER_APP_ENV_DNS_SUFFIX";
const CONTAINER_APP_REPLICA_NAME = "CONTAINER_APP_REPLICA_NAME";
const CONTAINER_APP_PORT = "CONTAINER_APP_PORT";
const AKS_CLUSTER_RESOURCE_ID = "CLUSTER_RESOURCE_ID";
const K8S_POD_NAME = "K8S_POD_NAME";
const K8S_POD_UID = "K8S_POD_UID";
const AKS_METADATA_FILE_PATH = "/etc/kubernetes/aks-cluster-metadata";
const AKS_CLUSTER_RESOURCE_ID_KEY = "clusterResourceId";
/**
* Extracts the cluster name from an AKS ARM resource ID.
* @param resourceId The full ARM resource ID, e.g.:
*   /subscriptions/.../resourceGroups/.../providers/Microsoft.ContainerService/managedClusters/my-cluster
* @returns The cluster name (last segment), or undefined if not found
*/
function extractClusterNameFromResourceId(resourceId) {
	if (!resourceId) return void 0;
	const segments = resourceId.split("/");
	const managedClustersIndex = segments.findIndex((s) => s.toLowerCase() === "managedclusters");
	if (managedClustersIndex !== -1 && managedClustersIndex < segments.length - 1) return segments[managedClustersIndex + 1];
	return segments[segments.length - 1] || void 0;
}
export { AKS_CLUSTER_RESOURCE_ID, AKS_CLUSTER_RESOURCE_ID_KEY, AKS_METADATA_FILE_PATH, AZURE_APP_SERVICE_STAMP_RESOURCE_ATTRIBUTE, AZURE_CONTAINER_APP_INSTANCE_ID, AZURE_CONTAINER_APP_NAME, AZURE_CONTAINER_APP_VERSION, AZURE_RESOURCE_GROUP_NAME_ATTRIBUTE, AZURE_VM_METADATA_HOST, AZURE_VM_METADATA_PATH, AZURE_VM_SCALE_SET_NAME_ATTRIBUTE, AZURE_VM_SKU_ATTRIBUTE, CLOUD_RESOURCE_ID_RESOURCE_ATTRIBUTE, CONTAINER_APP_ENV_DNS_SUFFIX, CONTAINER_APP_HOSTNAME, CONTAINER_APP_NAME, CONTAINER_APP_PORT, CONTAINER_APP_REPLICA_NAME, CONTAINER_APP_REVISION, FUNCTIONS_MEM_LIMIT, FUNCTIONS_VERSION, K8S_POD_NAME, K8S_POD_UID, REGION_NAME, WEBSITE_HOME_STAMPNAME, WEBSITE_HOSTNAME, WEBSITE_INSTANCE_ID, WEBSITE_OWNER_NAME, WEBSITE_RESOURCE_GROUP, WEBSITE_SITE_NAME, WEBSITE_SKU, WEBSITE_SLOT_NAME, extractClusterNameFromResourceId };

//# sourceMappingURL=types.mjs.map