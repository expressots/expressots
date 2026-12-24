"use strict";
const require_runtime = require("../_virtual/_rolldown/runtime.cjs");
const require_semconv = require("../semconv.cjs");
const require_types = require("../types.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
let http = require("http");
http = require_runtime.__toESM(http);
let _opentelemetry_core = require("@opentelemetry/core");
// src/detectors/AzureVmDetector.ts
/**
* The AzureVmDetector can be used to detect if a process is running in an Azure VM.
* @returns a {@link Resource} populated with data about the environment or an empty Resource if detection fails.
*/
var AzureVmResourceDetector = class {
	detect() {
		const dataPromise = _opentelemetry_api.context.with((0, _opentelemetry_core.suppressTracing)(_opentelemetry_api.context.active()), () => this.getAzureVmMetadata());
		const attrNames = [
			require_types.AZURE_VM_SCALE_SET_NAME_ATTRIBUTE,
			require_types.AZURE_VM_SKU_ATTRIBUTE,
			require_semconv.ATTR_CLOUD_PLATFORM,
			require_semconv.ATTR_CLOUD_PROVIDER,
			require_semconv.ATTR_CLOUD_REGION,
			require_types.CLOUD_RESOURCE_ID_RESOURCE_ATTRIBUTE,
			require_semconv.ATTR_HOST_ID,
			require_semconv.ATTR_HOST_NAME,
			require_semconv.ATTR_HOST_TYPE,
			require_semconv.ATTR_OS_VERSION
		];
		const attributes = {};
		attrNames.forEach((name) => {
			attributes[name] = dataPromise.then((data) => data[name]);
		});
		return { attributes };
	}
	async getAzureVmMetadata() {
		try {
			const options = {
				host: require_types.AZURE_VM_METADATA_HOST,
				path: require_types.AZURE_VM_METADATA_PATH,
				method: "GET",
				timeout: 5e3,
				headers: { Metadata: "True" }
			};
			const metadata = await new Promise((resolve, reject) => {
				const timeoutId = setTimeout(() => {
					req.destroy();
					reject(/* @__PURE__ */ new Error("Azure metadata service request timed out."));
				}, 1e3);
				const req = http.request(options, (res) => {
					clearTimeout(timeoutId);
					const { statusCode } = res;
					res.setEncoding("utf8");
					let rawData = "";
					res.on("data", (chunk) => rawData += chunk);
					res.on("end", () => {
						if (statusCode && statusCode >= 200 && statusCode < 300) try {
							resolve(JSON.parse(rawData));
						} catch (error) {
							reject(error);
						}
						else reject(/* @__PURE__ */ new Error("Failed to load page, status code: " + statusCode));
					});
				});
				req.on("error", (err) => {
					clearTimeout(timeoutId);
					reject(err);
				});
				req.end();
			});
			return {
				[require_types.AZURE_VM_SCALE_SET_NAME_ATTRIBUTE]: metadata["vmScaleSetName"],
				[require_types.AZURE_VM_SKU_ATTRIBUTE]: metadata["sku"],
				[require_semconv.ATTR_CLOUD_PLATFORM]: require_semconv.CLOUD_PLATFORM_VALUE_AZURE_VM,
				[require_semconv.ATTR_CLOUD_PROVIDER]: require_semconv.CLOUD_PROVIDER_VALUE_AZURE,
				[require_semconv.ATTR_CLOUD_REGION]: metadata["location"],
				[require_types.CLOUD_RESOURCE_ID_RESOURCE_ATTRIBUTE]: metadata["resourceId"],
				[require_semconv.ATTR_HOST_ID]: metadata["vmId"],
				[require_semconv.ATTR_HOST_NAME]: metadata["name"],
				[require_semconv.ATTR_HOST_TYPE]: metadata["vmSize"],
				[require_semconv.ATTR_OS_VERSION]: metadata["version"]
			};
		} catch (err) {
			_opentelemetry_api.diag.debug("AzureVmResourceDetector: not running in an Azure VM:", err.message);
			return {};
		}
	}
};
const azureVmDetector = new AzureVmResourceDetector();
exports.azureVmDetector = azureVmDetector;

//# sourceMappingURL=AzureVmDetector.cjs.map