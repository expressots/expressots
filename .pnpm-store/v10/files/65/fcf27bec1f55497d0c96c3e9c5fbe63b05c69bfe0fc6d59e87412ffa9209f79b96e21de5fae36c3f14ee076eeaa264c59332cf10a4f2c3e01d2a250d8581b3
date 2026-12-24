import { AZURE_APP_SERVICE_STAMP_RESOURCE_ATTRIBUTE, AZURE_RESOURCE_GROUP_NAME_ATTRIBUTE, CLOUD_RESOURCE_ID_RESOURCE_ATTRIBUTE, REGION_NAME, WEBSITE_HOME_STAMPNAME, WEBSITE_HOSTNAME, WEBSITE_INSTANCE_ID, WEBSITE_RESOURCE_GROUP, WEBSITE_SITE_NAME, WEBSITE_SLOT_NAME } from "../types.mjs";
import { ATTR_CLOUD_ACCOUNT_ID, ATTR_CLOUD_PLATFORM, ATTR_CLOUD_PROVIDER, ATTR_CLOUD_REGION, ATTR_DEPLOYMENT_ENVIRONMENT_NAME, ATTR_HOST_ID, ATTR_SERVICE_INSTANCE_ID, CLOUD_PLATFORM_VALUE_AZURE_APP_SERVICE, CLOUD_PROVIDER_VALUE_AZURE } from "../semconv.mjs";
import { getAzureResourceUri, getAzureSubscriptionId, isAzureContainerApps, isAzureFunction } from "../utils.mjs";
import { ATTR_SERVICE_NAME } from "@opentelemetry/semantic-conventions";
// src/detectors/AzureAppServiceDetector.ts
const APP_SERVICE_ATTRIBUTE_ENV_VARS = {
	[AZURE_RESOURCE_GROUP_NAME_ATTRIBUTE]: WEBSITE_RESOURCE_GROUP,
	[ATTR_CLOUD_REGION]: REGION_NAME,
	[ATTR_DEPLOYMENT_ENVIRONMENT_NAME]: WEBSITE_SLOT_NAME,
	[ATTR_HOST_ID]: WEBSITE_HOSTNAME,
	[ATTR_SERVICE_INSTANCE_ID]: WEBSITE_INSTANCE_ID,
	[AZURE_APP_SERVICE_STAMP_RESOURCE_ATTRIBUTE]: WEBSITE_HOME_STAMPNAME
};
/**
* The AzureAppServiceDetector can be used to detect if a process is running in an Azure App Service
* @returns a {@link Resource} populated with data about the environment or an empty Resource if detection fails.
*/
var AzureAppServiceDetector = class {
	detect() {
		let attributes = {};
		const websiteSiteName = process.env[WEBSITE_SITE_NAME];
		if (websiteSiteName && !isAzureFunction() && !isAzureContainerApps()) {
			attributes = {
				...attributes,
				[ATTR_SERVICE_NAME]: websiteSiteName
			};
			attributes = {
				...attributes,
				[ATTR_CLOUD_PROVIDER]: CLOUD_PROVIDER_VALUE_AZURE
			};
			attributes = {
				...attributes,
				[ATTR_CLOUD_PLATFORM]: CLOUD_PLATFORM_VALUE_AZURE_APP_SERVICE
			};
			const azureResourceUri = getAzureResourceUri(websiteSiteName);
			if (azureResourceUri) attributes = {
				...attributes,
				[CLOUD_RESOURCE_ID_RESOURCE_ATTRIBUTE]: azureResourceUri
			};
			const subscriptionId = getAzureSubscriptionId();
			if (subscriptionId) attributes = {
				...attributes,
				[ATTR_CLOUD_ACCOUNT_ID]: subscriptionId
			};
			for (const [key, value] of Object.entries(APP_SERVICE_ATTRIBUTE_ENV_VARS)) {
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
const azureAppServiceDetector = new AzureAppServiceDetector();
export { azureAppServiceDetector };

//# sourceMappingURL=AzureAppServiceDetector.mjs.map