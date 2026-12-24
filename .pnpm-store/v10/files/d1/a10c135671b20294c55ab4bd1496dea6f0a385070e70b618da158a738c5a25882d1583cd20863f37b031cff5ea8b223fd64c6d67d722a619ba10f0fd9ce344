"use strict";
const require_runtime = require("../_virtual/_rolldown/runtime.cjs");
const require_semconv = require("../semconv.cjs");
const require_types = require("../types.cjs");
let fs = require("fs");
fs = require_runtime.__toESM(fs);
let path = require("path");
path = require_runtime.__toESM(path);
let _opentelemetry_api = require("@opentelemetry/api");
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
				[require_semconv.ATTR_CLOUD_PROVIDER]: require_semconv.CLOUD_PROVIDER_VALUE_AZURE,
				[require_semconv.ATTR_CLOUD_PLATFORM]: require_semconv.CLOUD_PLATFORM_VALUE_AZURE_AKS
			};
			if (metadata.name) attributes = {
				...attributes,
				[require_semconv.ATTR_K8S_CLUSTER_NAME]: metadata.name
			};
			if (metadata.resourceId) attributes = {
				...attributes,
				[require_types.CLOUD_RESOURCE_ID_RESOURCE_ATTRIBUTE]: metadata.resourceId
			};
			const podName = process.env[require_types.K8S_POD_NAME];
			if (podName) attributes = {
				...attributes,
				[require_semconv.ATTR_K8S_POD_NAME]: podName
			};
			const podUid = process.env[require_types.K8S_POD_UID];
			if (podUid) attributes = {
				...attributes,
				[require_semconv.ATTR_K8S_POD_UID]: podUid
			};
			_opentelemetry_api.diag.debug("AzureAksDetector: detected AKS cluster:", metadata);
		}
		return { attributes };
	}
	getAksMetadata() {
		const clusterResourceId = process.env[require_types.AKS_CLUSTER_RESOURCE_ID];
		if (clusterResourceId) return {
			name: require_types.extractClusterNameFromResourceId(clusterResourceId),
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
			_opentelemetry_api.diag.debug("AzureAksDetector: failed to read AKS metadata file:", err.message);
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
		const stats = fs.statSync(require_types.AKS_METADATA_FILE_PATH, { throwIfNoEntry: false });
		if (!stats) return;
		if (stats.isDirectory()) {
			const keyPath = path.join(require_types.AKS_METADATA_FILE_PATH, require_types.AKS_CLUSTER_RESOURCE_ID_KEY);
			if (!fs.existsSync(keyPath)) return;
			return fs.readFileSync(keyPath, "utf8");
		}
		return fs.readFileSync(require_types.AKS_METADATA_FILE_PATH, "utf8");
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
			metadata.name = require_types.extractClusterNameFromResourceId(resourceId);
		}
		return metadata;
	}
};
const azureAksDetector = new AzureAksDetector();
exports.azureAksDetector = azureAksDetector;

//# sourceMappingURL=AzureAksDetector.cjs.map