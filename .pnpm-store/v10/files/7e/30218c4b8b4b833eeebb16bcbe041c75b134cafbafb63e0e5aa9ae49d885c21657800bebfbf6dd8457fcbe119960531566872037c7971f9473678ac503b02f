import { ATTR_CLOUD_PLATFORM, ATTR_CLOUD_PROVIDER, ATTR_HOST_NAME, CLOUD_PLATFORM_VALUE_AZURE_CONTAINER_APPS, CLOUD_PROVIDER_VALUE_AZURE } from "../semconv.mjs";
import { isAzureContainerApps } from "../utils.mjs";
import { AZURE_CONTAINER_APP_INSTANCE_ID, AZURE_CONTAINER_APP_NAME, AZURE_CONTAINER_APP_VERSION, CONTAINER_APP_HOSTNAME, CONTAINER_APP_NAME, CONTAINER_APP_REPLICA_NAME, CONTAINER_APP_REVISION } from "../types.mjs";
// src/detectors/AzureContainerAppsDetector.ts
const CONTAINER_APP_ATTRIBUTE_ENV_VARS = {
	[ATTR_HOST_NAME]: CONTAINER_APP_HOSTNAME,
	[AZURE_CONTAINER_APP_INSTANCE_ID]: CONTAINER_APP_REPLICA_NAME,
	[AZURE_CONTAINER_APP_NAME]: CONTAINER_APP_NAME,
	[AZURE_CONTAINER_APP_VERSION]: CONTAINER_APP_REVISION
};
var AzureContainerAppsDetector = class {
	detect() {
		let attributes = {};
		if (isAzureContainerApps()) {
			attributes = {
				[ATTR_CLOUD_PLATFORM]: CLOUD_PLATFORM_VALUE_AZURE_CONTAINER_APPS,
				[ATTR_CLOUD_PROVIDER]: CLOUD_PROVIDER_VALUE_AZURE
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
export { azureContainerAppsDetector };

//# sourceMappingURL=AzureContainerAppsDetector.mjs.map