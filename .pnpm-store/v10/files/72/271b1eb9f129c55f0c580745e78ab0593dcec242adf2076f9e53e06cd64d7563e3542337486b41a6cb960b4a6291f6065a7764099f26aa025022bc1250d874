"use strict";
const require_types = require("./types.cjs");
// src/utils.ts
function getAzureSubscriptionId() {
	const websiteOwnerName = process.env[require_types.WEBSITE_OWNER_NAME];
	if (websiteOwnerName && websiteOwnerName.indexOf("+") !== -1) return websiteOwnerName.split("+")[0];
	return websiteOwnerName;
}
function getAzureResourceUri(websiteSiteName) {
	const websiteResourceGroup = process.env[require_types.WEBSITE_RESOURCE_GROUP];
	const subscriptionId = getAzureSubscriptionId();
	if (!subscriptionId) return;
	return `/subscriptions/${subscriptionId}/resourceGroups/${websiteResourceGroup}/providers/Microsoft.Web/sites/${websiteSiteName}`;
}
function isAzureFunction() {
	return !!(process.env["FUNCTIONS_EXTENSION_VERSION"] || process.env["WEBSITE_SKU"] === "FlexConsumption");
}
function isAzureContainerApps() {
	return !!(process.env["CONTAINER_APP_NAME"] && process.env["CONTAINER_APP_REVISION"] && process.env["CONTAINER_APP_HOSTNAME"] && process.env["CONTAINER_APP_ENV_DNS_SUFFIX"] && process.env["CONTAINER_APP_PORT"] && process.env["CONTAINER_APP_REPLICA_NAME"]);
}
exports.getAzureResourceUri = getAzureResourceUri;
exports.getAzureSubscriptionId = getAzureSubscriptionId;
exports.isAzureContainerApps = isAzureContainerApps;
exports.isAzureFunction = isAzureFunction;

//# sourceMappingURL=utils.cjs.map