import { ATTR_CLOUD_PLATFORM, ATTR_CLOUD_PROVIDER, ATTR_CLOUD_REGION, ATTR_FAAS_INSTANCE, ATTR_FAAS_MAX_MEMORY, ATTR_PROCESS_PID, CLOUD_PLATFORM_VALUE_AZURE_FUNCTIONS, CLOUD_PROVIDER_VALUE_AZURE } from "../semconv.mjs";
import { CLOUD_RESOURCE_ID_RESOURCE_ATTRIBUTE, FUNCTIONS_MEM_LIMIT, REGION_NAME, WEBSITE_INSTANCE_ID, WEBSITE_SITE_NAME } from "../types.mjs";
import { getAzureResourceUri, isAzureFunction } from "../utils.mjs";
import { ATTR_SERVICE_NAME } from "@opentelemetry/semantic-conventions";
// src/detectors/AzureFunctionsDetector.ts
const AZURE_FUNCTIONS_ATTRIBUTE_ENV_VARS = {
	[ATTR_SERVICE_NAME]: WEBSITE_SITE_NAME,
	[ATTR_FAAS_INSTANCE]: WEBSITE_INSTANCE_ID,
	[ATTR_FAAS_MAX_MEMORY]: FUNCTIONS_MEM_LIMIT
};
/**
* The AzureFunctionsDetector can be used to detect if a process is running in Azure Functions
* @returns a {@link Resource} populated with data about the environment or an empty Resource if detection fails.
*/
var AzureFunctionsDetector = class {
	detect() {
		let attributes = {};
		const serviceName = process.env[WEBSITE_SITE_NAME];
		/**
		* Checks that we are operating within an Azure Function using the function version since WEBSITE_SITE_NAME
		* will exist in Azure App Service as well and detectors should be mutually exclusive.
		* If the function version is not present, we check for the website sku to determine if it is a function.
		*/
		if (serviceName && isAzureFunction()) {
			const functionInstance = process.env[WEBSITE_INSTANCE_ID];
			const functionMemLimit = process.env[FUNCTIONS_MEM_LIMIT];
			attributes = {
				[ATTR_CLOUD_PROVIDER]: CLOUD_PROVIDER_VALUE_AZURE,
				[ATTR_CLOUD_PLATFORM]: CLOUD_PLATFORM_VALUE_AZURE_FUNCTIONS,
				[ATTR_CLOUD_REGION]: process.env[REGION_NAME],
				[ATTR_PROCESS_PID]: process.pid
			};
			if (serviceName) attributes = {
				...attributes,
				[ATTR_SERVICE_NAME]: serviceName
			};
			if (functionInstance) attributes = {
				...attributes,
				[ATTR_FAAS_INSTANCE]: functionInstance
			};
			if (functionMemLimit) attributes = {
				...attributes,
				[ATTR_FAAS_MAX_MEMORY]: functionMemLimit
			};
			const azureResourceUri = getAzureResourceUri(serviceName);
			if (azureResourceUri) attributes = {
				...attributes,
				[CLOUD_RESOURCE_ID_RESOURCE_ATTRIBUTE]: azureResourceUri
			};
			for (const [key, value] of Object.entries(AZURE_FUNCTIONS_ATTRIBUTE_ENV_VARS)) {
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
const azureFunctionsDetector = new AzureFunctionsDetector();
export { azureFunctionsDetector };

//# sourceMappingURL=AzureFunctionsDetector.mjs.map