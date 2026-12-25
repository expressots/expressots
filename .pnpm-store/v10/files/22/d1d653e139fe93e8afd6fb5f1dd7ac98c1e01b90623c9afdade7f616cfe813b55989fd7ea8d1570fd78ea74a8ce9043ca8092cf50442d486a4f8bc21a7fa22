import { ATTR_CLOUD_ACCOUNT_ID, ATTR_CLOUD_AVAILABILITY_ZONE, ATTR_CLOUD_PLATFORM, ATTR_CLOUD_PROVIDER, ATTR_CLOUD_REGION, ATTR_HOST_ID, ATTR_HOST_NAME, ATTR_HOST_TYPE, CLOUD_PLATFORM_VALUE_ALIBABA_CLOUD_ECS, CLOUD_PROVIDER_VALUE_ALIBABA_CLOUD } from "../semconv.mjs";
import { context, diag } from "@opentelemetry/api";
import { suppressTracing } from "@opentelemetry/core";
import * as http from "http";
// src/detectors/AlibabaCloudEcsDetector.ts
/**
* The AlibabaCloudEcsDetector can be used to detect if a process is running in
* AlibabaCloud ECS and return a {@link Resource} populated with metadata about
* the ECS instance. Returns an empty Resource if detection fails.
*/
var AlibabaCloudEcsDetector = class {
	/**
	* See https://www.alibabacloud.com/help/doc-detail/67254.htm for
	* documentation about the AlibabaCloud instance identity document.
	*/
	ALIBABA_CLOUD_IDMS_ENDPOINT = "100.100.100.200";
	ALIBABA_CLOUD_INSTANCE_IDENTITY_DOCUMENT_PATH = "/latest/dynamic/instance-identity/document";
	ALIBABA_CLOUD_INSTANCE_HOST_DOCUMENT_PATH = "/latest/meta-data/hostname";
	MILLISECONDS_TIME_OUT = 1e3;
	/**
	* Attempts to connect and obtain an AlibabaCloud instance Identity document.
	* If the connection is successful it returns a promise containing a
	* {@link Resource} populated with instance metadata.
	*
	* @param config (unused) The resource detection config
	*/
	detect() {
		const dataPromise = context.with(suppressTracing(context.active()), () => this._gatherData());
		const attrNames = [
			ATTR_CLOUD_PROVIDER,
			ATTR_CLOUD_PLATFORM,
			ATTR_CLOUD_ACCOUNT_ID,
			ATTR_CLOUD_REGION,
			ATTR_CLOUD_AVAILABILITY_ZONE,
			ATTR_HOST_ID,
			ATTR_HOST_TYPE,
			ATTR_HOST_NAME
		];
		const attributes = {};
		attrNames.forEach((name) => {
			attributes[name] = dataPromise.then((data) => data[name]);
		});
		return { attributes };
	}
	/** Gets identity and host info and returns them as attribs. Empty object if fails */
	async _gatherData() {
		try {
			const { "owner-account-id": accountId, "instance-id": instanceId, "instance-type": instanceType, "region-id": region, "zone-id": availabilityZone } = await this._fetchIdentity();
			const hostname = await this._fetchHost();
			return {
				[ATTR_CLOUD_PROVIDER]: CLOUD_PROVIDER_VALUE_ALIBABA_CLOUD,
				[ATTR_CLOUD_PLATFORM]: CLOUD_PLATFORM_VALUE_ALIBABA_CLOUD_ECS,
				[ATTR_CLOUD_ACCOUNT_ID]: accountId,
				[ATTR_CLOUD_REGION]: region,
				[ATTR_CLOUD_AVAILABILITY_ZONE]: availabilityZone,
				[ATTR_HOST_ID]: instanceId,
				[ATTR_HOST_TYPE]: instanceType,
				[ATTR_HOST_NAME]: hostname
			};
		} catch (err) {
			diag.debug(`${this.constructor.name}: did not detect resource: ${err?.message}`);
			return {};
		}
	}
	/**
	* Fetch AlibabaCloud instance document url with http requests. If the
	* application is running on an ECS instance, we should be able to get back a
	* valid JSON document. Parses that document and stores the identity
	* properties in a local map.
	*/
	async _fetchIdentity() {
		const options = {
			host: this.ALIBABA_CLOUD_IDMS_ENDPOINT,
			path: this.ALIBABA_CLOUD_INSTANCE_IDENTITY_DOCUMENT_PATH,
			method: "GET",
			timeout: this.MILLISECONDS_TIME_OUT
		};
		const identity = await this._fetchString(options);
		return JSON.parse(identity);
	}
	async _fetchHost() {
		const options = {
			host: this.ALIBABA_CLOUD_IDMS_ENDPOINT,
			path: this.ALIBABA_CLOUD_INSTANCE_HOST_DOCUMENT_PATH,
			method: "GET",
			timeout: this.MILLISECONDS_TIME_OUT
		};
		return await this._fetchString(options);
	}
	async _fetchString(options) {
		return new Promise((resolve, reject) => {
			const timeoutId = setTimeout(() => {
				req.destroy(/* @__PURE__ */ new Error("ECS metadata api request timed out."));
			}, this.MILLISECONDS_TIME_OUT);
			const req = http.request(options, (res) => {
				clearTimeout(timeoutId);
				const { statusCode } = res;
				if (typeof statusCode !== "number" || !(statusCode >= 200 && statusCode < 300)) {
					res.destroy();
					return reject(/* @__PURE__ */ new Error(`Failed to load page, status code: ${statusCode}`));
				}
				res.setEncoding("utf8");
				let rawData = "";
				res.on("data", (chunk) => rawData += chunk);
				res.on("error", (err) => {
					reject(err);
				});
				res.on("end", () => {
					resolve(rawData);
				});
			});
			req.on("error", (err) => {
				clearTimeout(timeoutId);
				reject(err);
			});
			req.end();
		});
	}
};
const alibabaCloudEcsDetector = new AlibabaCloudEcsDetector();
export { alibabaCloudEcsDetector };

//# sourceMappingURL=AlibabaCloudEcsDetector.mjs.map