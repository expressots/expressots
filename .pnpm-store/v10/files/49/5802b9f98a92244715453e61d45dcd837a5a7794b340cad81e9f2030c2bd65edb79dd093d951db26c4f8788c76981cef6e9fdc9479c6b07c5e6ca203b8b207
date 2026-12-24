"use strict";
const require_semconv = require("../semconv.cjs");
const require_utils = require("../utils.cjs");
const require_types = require("../types.cjs");
// src/detectors/AzureContainerAppsDetector.ts
const CONTAINER_APP_ATTRIBUTE_ENV_VARS = {
	[require_semconv.ATTR_HOST_NAME]: require_types.CONTAINER_APP_HOSTNAME,
	[require_types.AZURE_CONTAINER_APP_INSTANCE_ID]: require_types.CONTAINER_APP_REPLICA_NAME,
	[require_types.AZURE_CONTAINER_APP_NAME]: require_types.CONTAINER_APP_NAME,
	[require_types.AZURE_CONTAINER_APP_VERSION]: require_types.CONTAINER_APP_REVISION
};
var AzureContainerAppsDetector = class {
	detect() {
		let attributes = {};
		if (require_utils.isAzureContainerApps()) {
			attributes = {
				[require_semconv.ATTR_CLOUD_PLATFORM]: require_semconv.CLOUD_PLATFORM_VALUE_AZURE_CONTAINER_APPS,
				[require_semconv.ATTR_CLOUD_PROVIDER]: require_semconv.CLOUD_PROVIDER_VALUE_AZURE
			};
			for (const [key, value] of Object.entries(CONTAINER_APP_ATTRIBUTE_ENV_VARS)) {
				const envVar = process.env[value];
				if (envVar) attributes = {
					...attributes,
					[key]: envVar
				};
			}
		}
		return { attributes };
	}
};
const azureContainerAppsDetector = new AzureContainerAppsDetector();
exports.azureContainerAppsDetector = azureContainerAppsDetector;

//# sourceMappingURL=AzureContainerAppsDetector.cjs.map