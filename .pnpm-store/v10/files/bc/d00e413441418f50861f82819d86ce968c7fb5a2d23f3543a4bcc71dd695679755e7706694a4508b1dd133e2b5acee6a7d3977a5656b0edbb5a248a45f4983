import { ATTR_CLOUD_PLATFORM, ATTR_CLOUD_PROVIDER, ATTR_CLOUD_REGION, ATTR_HOST_ID, ATTR_HOST_NAME, ATTR_HOST_TYPE, ATTR_OS_VERSION, CLOUD_PLATFORM_VALUE_AZURE_VM, CLOUD_PROVIDER_VALUE_AZURE } from "../semconv.mjs";
import { AZURE_VM_METADATA_HOST, AZURE_VM_METADATA_PATH, AZURE_VM_SCALE_SET_NAME_ATTRIBUTE, AZURE_VM_SKU_ATTRIBUTE, CLOUD_RESOURCE_ID_RESOURCE_ATTRIBUTE } from "../types.mjs";
import { context, diag } from "@opentelemetry/api";
import * as http from "http";
import { suppressTracing } from "@opentelemetry/core";
// src/detectors/AzureVmDetector.ts
/**
* The AzureVmDetector can be used to detect if a process is running in an Azure VM.
* @returns a {@link Resource} populated with data about the environment or an empty Resource if detection fails.
*/
var AzureVmResourceDetector = class {
	detect() {
		const dataPromise = context.with(suppressTracing(context.active()), () => this.getAzureVmMetadata());
		const attrNames = [
			AZURE_VM_SCALE_SET_NAME_ATTRIBUTE,
			AZURE_VM_SKU_ATTRIBUTE,
			ATTR_CLOUD_PLATFORM,
			ATTR_CLOUD_PROVIDER,
			ATTR_CLOUD_REGION,
			CLOUD_RESOURCE_ID_RESOURCE_ATTRIBUTE,
			ATTR_HOST_ID,
			ATTR_HOST_NAME,
			ATTR_HOST_TYPE,
			ATTR_OS_VERSION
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
				host: AZURE_VM_METADATA_HOST,
				path: AZURE_VM_METADATA_PATH,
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
				[AZURE_VM_SCALE_SET_NAME_ATTRIBUTE]: metadata["vmScaleSetName"],
				[AZURE_VM_SKU_ATTRIBUTE]: metadata["sku"],
				[ATTR_CLOUD_PLATFORM]: CLOUD_PLATFORM_VALUE_AZURE_VM,
				[ATTR_CLOUD_PROVIDER]: CLOUD_PROVIDER_VALUE_AZURE,
				[ATTR_CLOUD_REGION]: metadata["location"],
				[CLOUD_RESOURCE_ID_RESOURCE_ATTRIBUTE]: metadata["resourceId"],
				[ATTR_HOST_ID]: metadata["vmId"],
				[ATTR_HOST_NAME]: metadata["name"],
				[ATTR_HOST_TYPE]: metadata["vmSize"],
				[ATTR_OS_VERSION]: metadata["version"]
			};
		} catch (err) {
			diag.debug("AzureVmResourceDetector: not running in an Azure VM:", err.message);
			return {};
		}
	}
};
const azureVmDetector = new AzureVmResourceDetector();
export { azureVmDetector };

//# sourceMappingURL=AzureVmDetector.mjs.map