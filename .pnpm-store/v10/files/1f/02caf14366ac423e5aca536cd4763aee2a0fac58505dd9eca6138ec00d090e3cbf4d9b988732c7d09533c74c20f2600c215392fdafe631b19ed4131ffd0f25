"use strict";
const require_types = require("../types.cjs");
const require_semconv = require("../semconv.cjs");
const require_utils = require("../utils.cjs");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
// src/detectors/AzureAppServiceDetector.ts
const APP_SERVICE_ATTRIBUTE_ENV_VARS = {
	[require_types.AZURE_RESOURCE_GROUP_NAME_ATTRIBUTE]: require_types.WEBSITE_RESOURCE_GROUP,
	[require_semconv.ATTR_CLOUD_REGION]: require_types.REGION_NAME,
	[require_semconv.ATTR_DEPLOYMENT_ENVIRONMENT_NAME]: require_types.WEBSITE_SLOT_NAME,
	[require_semconv.ATTR_HOST_ID]: require_types.WEBSITE_HOSTNAME,
	[require_semconv.ATTR_SERVICE_INSTANCE_ID]: require_types.WEBSITE_INSTANCE_ID,
	[require_types.AZURE_APP_SERVICE_STAMP_RESOURCE_ATTRIBUTE]: require_types.WEBSITE_HOME_STAMPNAME
};
/**
* The AzureAppServiceDetector can be used to detect if a process is running in an Azure App Service
* @returns a {@link Resource} populated with data about the environment or an empty Resource if detection fails.
*/
var AzureAppServiceDetector = class {
	detect() {
		let attributes = {};
		const websiteSiteName = process.env[require_types.WEBSITE_SITE_NAME];
		if (websiteSiteName && !require_utils.isAzureFunction() && !require_utils.isAzureContainerApps()) {
			attributes = {
				...attributes,
				[_opentelemetry_semantic_conventions.ATTR_SERVICE_NAME]: websiteSiteName
			};
			attributes = {
				...attributes,
				[require_semconv.ATTR_CLOUD_PROVIDER]: require_semconv.CLOUD_PROVIDER_VALUE_AZURE
			};
			attributes = {
				...attributes,
				[require_semconv.ATTR_CLOUD_PLATFORM]: require_semconv.CLOUD_PLATFORM_VALUE_AZURE_APP_SERVICE
			};
			const azureResourceUri = require_utils.getAzureResourceUri(websiteSiteName);
			if (azureResourceUri) attributes = {
				...attributes,
				[require_types.CLOUD_RESOURCE_ID_RESOURCE_ATTRIBUTE]: azureResourceUri
			};
			const subscriptionId = require_utils.getAzureSubscriptionId();
			if (subscriptionId) attributes = {
				...attributes,
				[require_semconv.ATTR_CLOUD_ACCOUNT_ID]: subscriptionId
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
exports.azureAppServiceDetector = azureAppServiceDetector;

//# sourceMappingURL=AzureAppServiceDetector.cjs.map