"use strict";
const require_semconv = require("../semconv.cjs");
const require_types = require("../types.cjs");
const require_utils = require("../utils.cjs");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
// src/detectors/AzureFunctionsDetector.ts
const AZURE_FUNCTIONS_ATTRIBUTE_ENV_VARS = {
	[_opentelemetry_semantic_conventions.ATTR_SERVICE_NAME]: require_types.WEBSITE_SITE_NAME,
	[require_semconv.ATTR_FAAS_INSTANCE]: require_types.WEBSITE_INSTANCE_ID,
	[require_semconv.ATTR_FAAS_MAX_MEMORY]: require_types.FUNCTIONS_MEM_LIMIT
};
/**
* The AzureFunctionsDetector can be used to detect if a process is running in Azure Functions
* @returns a {@link Resource} populated with data about the environment or an empty Resource if detection fails.
*/
var AzureFunctionsDetector = class {
	detect() {
		let attributes = {};
		const serviceName = process.env[require_types.WEBSITE_SITE_NAME];
		/**
		* Checks that we are operating within an Azure Function using the function version since WEBSITE_SITE_NAME
		* will exist in Azure App Service as well and detectors should be mutually exclusive.
		* If the function version is not present, we check for the website sku to determine if it is a function.
		*/
		if (serviceName && require_utils.isAzureFunction()) {
			const functionInstance = process.env[require_types.WEBSITE_INSTANCE_ID];
			const functionMemLimit = process.env[require_types.FUNCTIONS_MEM_LIMIT];
			attributes = {
				[require_semconv.ATTR_CLOUD_PROVIDER]: require_semconv.CLOUD_PROVIDER_VALUE_AZURE,
				[require_semconv.ATTR_CLOUD_PLATFORM]: require_semconv.CLOUD_PLATFORM_VALUE_AZURE_FUNCTIONS,
				[require_semconv.ATTR_CLOUD_REGION]: process.env[require_types.REGION_NAME],
				[require_semconv.ATTR_PROCESS_PID]: process.pid
			};
			if (serviceName) attributes = {
				...attributes,
				[_opentelemetry_semantic_conventions.ATTR_SERVICE_NAME]: serviceName
			};
			if (functionInstance) attributes = {
				...attributes,
				[require_semconv.ATTR_FAAS_INSTANCE]: functionInstance
			};
			if (functionMemLimit) attributes = {
				...attributes,
				[require_semconv.ATTR_FAAS_MAX_MEMORY]: functionMemLimit
			};
			const azureResourceUri = require_utils.getAzureResourceUri(serviceName);
			if (azureResourceUri) attributes = {
				...attributes,
				[require_types.CLOUD_RESOURCE_ID_RESOURCE_ATTRIBUTE]: azureResourceUri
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
exports.azureFunctionsDetector = azureFunctionsDetector;

//# sourceMappingURL=AzureFunctionsDetector.cjs.map