import { ATTR_CLOUD_PLATFORM, ATTR_CLOUD_PROVIDER, ATTR_CONTAINER_ID, ATTR_K8S_CLUSTER_NAME, CLOUD_PLATFORM_VALUE_AWS_EKS } from "../semconv.mjs";
import { context, diag } from "@opentelemetry/api";
import { suppressTracing } from "@opentelemetry/core";
import * as fs from "fs";
import * as util from "util";
import * as https from "https";
// src/detectors/AwsEksDetector.ts
/**
* The AwsEksDetector can be used to detect if a process is running in AWS Elastic
* Kubernetes and return a {@link Resource} populated with data about the Kubernetes
* plugins of AWS X-Ray. Returns an empty Resource if detection fails.
*
* See https://docs.amazonaws.cn/en_us/xray/latest/devguide/xray-guide.pdf
* for more details about detecting information for Elastic Kubernetes plugins
*/
var AwsEksDetector = class AwsEksDetector {
	K8S_SVC_URL = "kubernetes.default.svc";
	K8S_TOKEN_PATH = "/var/run/secrets/kubernetes.io/serviceaccount/token";
	K8S_CERT_PATH = "/var/run/secrets/kubernetes.io/serviceaccount/ca.crt";
	AUTH_CONFIGMAP_PATH = "/api/v1/namespaces/kube-system/configmaps/aws-auth";
	CW_CONFIGMAP_PATH = "/api/v1/namespaces/amazon-cloudwatch/configmaps/cluster-info";
	CONTAINER_ID_LENGTH = 64;
	DEFAULT_CGROUP_PATH = "/proc/self/cgroup";
	TIMEOUT_MS = 2e3;
	UTF8_UNICODE = "utf8";
	static readFileAsync = util.promisify(fs.readFile);
	static fileAccessAsync = util.promisify(fs.access);
	detect() {
		const dataPromise = context.with(suppressTracing(context.active()), () => this._gatherData());
		const attrNames = [
			ATTR_CLOUD_PROVIDER,
			ATTR_CLOUD_PLATFORM,
			ATTR_K8S_CLUSTER_NAME,
			ATTR_CONTAINER_ID
		];
		const attributes = {};
		attrNames.forEach((name) => {
			attributes[name] = dataPromise.then((data) => data[name]);
		});
		return { attributes };
	}
	/**
	* The AwsEksDetector can be used to detect if a process is running on Amazon
	* Elastic Kubernetes and returns a promise containing resource attributes
	* determined from with instance metadata, or empty if the connection to
	* kubernetes process or aws config maps fails.
	*/
	async _gatherData() {
		try {
			await AwsEksDetector.fileAccessAsync(this.K8S_TOKEN_PATH);
			const k8scert = await AwsEksDetector.readFileAsync(this.K8S_CERT_PATH);
			if (!await this._isEks(k8scert)) return {};
			const containerId = await this._getContainerId();
			const clusterName = await this._getClusterName(k8scert);
			return !containerId && !clusterName ? {} : {
				[ATTR_CLOUD_PROVIDER]: "aws",
				[ATTR_CLOUD_PLATFORM]: CLOUD_PLATFORM_VALUE_AWS_EKS,
				[ATTR_K8S_CLUSTER_NAME]: clusterName || "",
				[ATTR_CONTAINER_ID]: containerId || ""
			};
		} catch (e) {
			diag.debug("AwsEksDetector: Process is not running on K8S:", e.message);
			return {};
		}
	}
	/**
	* Attempts to make a connection to AWS Config map which will
	* determine whether the process is running on an EKS
	* process if the config map is empty or not
	*/
	async _isEks(cert) {
		const options = {
			ca: cert,
			headers: { Authorization: await this._getK8sCredHeader() },
			hostname: this.K8S_SVC_URL,
			method: "GET",
			path: this.AUTH_CONFIGMAP_PATH,
			timeout: this.TIMEOUT_MS
		};
		return !!await this._fetchString(options);
	}
	/**
	* Attempts to make a connection to Amazon Cloudwatch
	* Config Maps to grab cluster name
	*/
	async _getClusterName(cert) {
		const options = {
			ca: cert,
			headers: { Authorization: await this._getK8sCredHeader() },
			host: this.K8S_SVC_URL,
			method: "GET",
			path: this.CW_CONFIGMAP_PATH,
			timeout: this.TIMEOUT_MS
		};
		const response = await this._fetchString(options);
		try {
			return JSON.parse(response).data["cluster.name"];
		} catch (e) {
			diag.debug("Cannot get cluster name on EKS", e);
		}
		return "";
	}
	/**
	* Reads the Kubernetes token path and returns kubernetes
	* credential header
	*/
	async _getK8sCredHeader() {
		try {
			return "Bearer " + await AwsEksDetector.readFileAsync(this.K8S_TOKEN_PATH, this.UTF8_UNICODE);
		} catch (e) {
			diag.debug("Unable to read Kubernetes client token.", e);
		}
		return "";
	}
	/**
	* Read container ID from cgroup file generated from docker which lists the full
	* untruncated docker container ID at the end of each line.
	*
	* The predefined structure of calling /proc/self/cgroup when in a docker container has the structure:
	*
	* #:xxxxxx:/
	*
	* or
	*
	* #:xxxxxx:/docker/64characterID
	*
	* This function takes advantage of that fact by just reading the 64-character ID from the end of the
	* first line. In EKS, even if we fail to find target file or target file does
	* not contain container ID we do not throw an error but throw warning message
	* and then return null string
	*/
	async _getContainerId() {
		try {
			const splitData = (await AwsEksDetector.readFileAsync(this.DEFAULT_CGROUP_PATH, this.UTF8_UNICODE)).trim().split("\n");
			for (const str of splitData) if (str.length > this.CONTAINER_ID_LENGTH) return str.substring(str.length - this.CONTAINER_ID_LENGTH);
		} catch (e) {
			diag.debug(`AwsEksDetector failed to read container ID: ${e.message}`);
		}
	}
	/**
	* Establishes an HTTP connection to AWS instance document url.
	* If the application is running on an EKS instance, we should be able
	* to get back a valid JSON document. Parses that document and stores
	* the identity properties in a local map.
	*/
	async _fetchString(options) {
		return await new Promise((resolve, reject) => {
			const timeoutId = setTimeout(() => {
				req.abort();
				reject(/* @__PURE__ */ new Error("EKS metadata api request timed out."));
			}, 2e3);
			const req = https.request(options, (res) => {
				clearTimeout(timeoutId);
				const { statusCode } = res;
				res.setEncoding(this.UTF8_UNICODE);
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
const awsEksDetector = new AwsEksDetector();
export { AwsEksDetector, awsEksDetector };

//# sourceMappingURL=AwsEksDetector.mjs.map