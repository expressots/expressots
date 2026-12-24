import { ATTR_CLOUD_ACCOUNT_ID, ATTR_CLOUD_AVAILABILITY_ZONE, ATTR_CLOUD_PLATFORM, ATTR_CLOUD_PROVIDER, ATTR_CLOUD_REGION, ATTR_HOST_ID, ATTR_HOST_NAME, ATTR_HOST_TYPE, CLOUD_PLATFORM_VALUE_AWS_EC2 } from "../semconv.mjs";
import { context } from "@opentelemetry/api";
import { suppressTracing } from "@opentelemetry/core";
import * as http from "http";
// src/detectors/AwsEc2Detector.ts
/**
* The AwsEc2Detector can be used to detect if a process is running in AWS EC2
* and return resource attributes with metadata about the EC2 instance.
*/
var AwsEc2Detector = class {
	/**
	* See https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/instance-identity-documents.html
	* for documentation about the AWS instance identity document
	* and standard of IMDSv2.
	*/
	AWS_IDMS_ENDPOINT = "169.254.169.254";
	AWS_INSTANCE_TOKEN_DOCUMENT_PATH = "/latest/api/token";
	AWS_INSTANCE_IDENTITY_DOCUMENT_PATH = "/latest/dynamic/instance-identity/document";
	AWS_INSTANCE_HOST_DOCUMENT_PATH = "/latest/meta-data/hostname";
	AWS_METADATA_TTL_HEADER = "X-aws-ec2-metadata-token-ttl-seconds";
	AWS_METADATA_TOKEN_HEADER = "X-aws-ec2-metadata-token";
	MILLISECOND_TIME_OUT = 5e3;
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
	/**
	* Attempts to connect and obtain an AWS instance Identity document.
	*/
	async _gatherData() {
		try {
			const token = await this._fetchToken();
			const { accountId, instanceId, instanceType, region, availabilityZone } = await this._fetchIdentity(token);
			const hostname = await this._fetchHost(token);
			return {
				[ATTR_CLOUD_PROVIDER]: "aws",
				[ATTR_CLOUD_PLATFORM]: CLOUD_PLATFORM_VALUE_AWS_EC2,
				[ATTR_CLOUD_ACCOUNT_ID]: accountId,
				[ATTR_CLOUD_REGION]: region,
				[ATTR_CLOUD_AVAILABILITY_ZONE]: availabilityZone,
				[ATTR_HOST_ID]: instanceId,
				[ATTR_HOST_TYPE]: instanceType,
				[ATTR_HOST_NAME]: hostname
			};
		} catch {
			return {};
		}
	}
	async _fetchToken() {
		const options = {
			host: this.AWS_IDMS_ENDPOINT,
			path: this.AWS_INSTANCE_TOKEN_DOCUMENT_PATH,
			method: "PUT",
			timeout: this.MILLISECOND_TIME_OUT,
			headers: { [this.AWS_METADATA_TTL_HEADER]: "60" }
		};
		return await this._fetchString(options);
	}
	async _fetchIdentity(token) {
		const options = {
			host: this.AWS_IDMS_ENDPOINT,
			path: this.AWS_INSTANCE_IDENTITY_DOCUMENT_PATH,
			method: "GET",
			timeout: this.MILLISECOND_TIME_OUT,
			headers: { [this.AWS_METADATA_TOKEN_HEADER]: token }
		};
		const identity = await this._fetchString(options);
		return JSON.parse(identity);
	}
	async _fetchHost(token) {
		const options = {
			host: this.AWS_IDMS_ENDPOINT,
			path: this.AWS_INSTANCE_HOST_DOCUMENT_PATH,
			method: "GET",
			timeout: this.MILLISECOND_TIME_OUT,
			headers: { [this.AWS_METADATA_TOKEN_HEADER]: token }
		};
		return await this._fetchString(options);
	}
	/**
	* Establishes an HTTP connection to AWS instance document url.
	* If the application is running on an EC2 instance, we should be able
	* to get back a valid JSON document. Parses that document and stores
	* the identity properties in a local map.
	*/
	async _fetchString(options) {
		return new Promise((resolve, reject) => {
			const timeoutId = setTimeout(() => {
				req.abort();
				reject(/* @__PURE__ */ new Error("EC2 metadata api request timed out."));
			}, this.MILLISECOND_TIME_OUT);
			const req = http.request(options, (res) => {
				clearTimeout(timeoutId);
				const { statusCode } = res;
				res.setEncoding("utf8");
				let rawData = "";
				res.on("data", (chunk) => rawData += chunk);
				res.on("end", () => {
					if (statusCode && statusCode >= 200 && statusCode < 300) try {
						resolve(rawData);
					} catch (e) {
						reject(e);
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
	}
};
const awsEc2Detector = new AwsEc2Detector();
export { awsEc2Detector };

//# sourceMappingURL=AwsEc2Detector.mjs.map