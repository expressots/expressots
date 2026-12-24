import { ATTR_CLOUD_PLATFORM, ATTR_CLOUD_PROVIDER, ATTR_K8S_CLUSTER_NAME, ATTR_K8S_POD_NAME, ATTR_K8S_POD_UID, CLOUD_PLATFORM_VALUE_AZURE_AKS, CLOUD_PROVIDER_VALUE_AZURE } from "../semconv.mjs";
import { AKS_CLUSTER_RESOURCE_ID, AKS_CLUSTER_RESOURCE_ID_KEY, AKS_METADATA_FILE_PATH, CLOUD_RESOURCE_ID_RESOURCE_ATTRIBUTE, K8S_POD_NAME, K8S_POD_UID, extractClusterNameFromResourceId } from "../types.mjs";
import * as fs from "fs";
import * as path from "path";
import { diag } from "@opentelemetry/api";
// src/detectors/AzureAksDetector.ts
/**
* The AzureAksDetector can be used to detect if a process is running in an Azure Kubernetes Service (AKS) cluster.
* It reads cluster metadata from environment variables populated from the aks-cluster-metadata ConfigMap
* in the kube-public namespace, or from the ConfigMap file if mounted.
*
* The ConfigMap contains a single key 'clusterResourceId' with the full ARM resource ID.
* The cluster name is extracted from this resource ID.
* Pod identity is read from K8S_POD_NAME and K8S_POD_UID environment variables
* populated through the Kubernetes Downward API.
*
* @returns a {@link Resource} populated with data about the AKS environment or an empty Resource if detection fails.
*/
var AzureAksDetector = class {
	detect() {
		let attributes = {};
		const metadata = this.getAksMetadata();
		if (metadata && (metadata.name || metadata.resourceId)) {
			attributes = {
				[ATTR_CLOUD_PROVIDER]: CLOUD_PROVIDER_VALUE_AZURE,
				[ATTR_CLOUD_PLATFORM]: CLOUD_PLATFORM_VALUE_AZURE_AKS
			};
			if (metadata.name) attributes = {
				...attributes,
				[ATTR_K8S_CLUSTER_NAME]: metadata.name
			};
			if (metadata.resourceId) attributes = {
				...attributes,
				[CLOUD_RESOURCE_ID_RESOURCE_ATTRIBUTE]: metadata.resourceId
			};
			const podName = process.env[K8S_POD_NAME];
			if (podName) attributes = {
				...attributes,
				[ATTR_K8S_POD_NAME]: podName
			};
			const podUid = process.env[K8S_POD_UID];
			if (podUid) attributes = {
				...attributes,
				[ATTR_K8S_POD_UID]: podUid
			};
			diag.debug("AzureAksDetector: detected AKS cluster:", metadata);
		}
		return { attributes };
	}
	getAksMetadata() {
		const clusterResourceId = process.env[AKS_CLUSTER_RESOURCE_ID];
		if (clusterResourceId) return {
			name: extractClusterNameFromResourceId(clusterResourceId),
			resourceId: clusterResourceId
		};
		return this.getAksMetadataFromFile();
	}
	getAksMetadataFromFile() {
		try {
			const content = this.readAksMetadataContent();
			if (content === void 0) return;
			const metadata = this.parseAksMetadata(content);
			if (metadata.resourceId) return metadata;
		} catch (err) {
			diag.debug("AzureAksDetector: failed to read AKS metadata file:", err.message);
		}
	}
	/**
	* Reads the raw AKS metadata content, supporting the layouts the
	* aks-cluster-metadata ConfigMap can take inside a pod:
	*
	* - mounted as a volume, where Kubernetes creates a directory containing one
	*   file per key, so the value lives in `<path>/clusterResourceId`
	* - mounted with `subPath`, or written by tooling, where the path is a file
	*   holding either the raw resource ID or `clusterResourceId=<resource ID>`
	*/
	readAksMetadataContent() {
		const stats = fs.statSync(AKS_METADATA_FILE_PATH, { throwIfNoEntry: false });
		if (!stats) return;
		if (stats.isDirectory()) {
			const keyPath = path.join(AKS_METADATA_FILE_PATH, AKS_CLUSTER_RESOURCE_ID_KEY);
			if (!fs.existsSync(keyPath)) return;
			return fs.readFileSync(keyPath, "utf8");
		}
		return fs.readFileSync(AKS_METADATA_FILE_PATH, "utf8");
	}
	parseAksMetadata(content) {
		const metadata = {};
		let keyedResourceId;
		const bareValues = [];
		const lines = content.split("\n");
		for (const line of lines) {
			const trimmedLine = line.trim();
			if (!trimmedLine || trimmedLine.startsWith("#")) continue;
			const separatorIndex = trimmedLine.indexOf("=");
			if (separatorIndex === -1) {
				bareValues.push(trimmedLine);
				continue;
			}
			const key = trimmedLine.slice(0, separatorIndex).trim();
			const value = trimmedLine.slice(separatorIndex + 1).trim();
			if (key === "clusterResourceId" && value) keyedResourceId = value;
		}
		const resourceId = keyedResourceId ?? (bareValues.length === 1 ? bareValues[0] : void 0);
		if (resourceId) {
			metadata.resourceId = resourceId;
			metadata.name = extractClusterNameFromResourceId(resourceId);
		}
		return metadata;
	}
};
const azureAksDetector = new AzureAksDetector();
export { azureAksDetector };

//# sourceMappingURL=AzureAksDetector.mjs.map