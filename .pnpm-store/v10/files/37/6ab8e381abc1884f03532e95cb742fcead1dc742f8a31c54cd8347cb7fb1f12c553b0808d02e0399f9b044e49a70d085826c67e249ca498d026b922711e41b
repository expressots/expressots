import { extractContainerIdFromLine } from "./utils.mjs";
import { ATTR_CONTAINER_ID } from "../semconv.mjs";
import * as fs from "fs";
import * as util from "util";
import { context, diag } from "@opentelemetry/api";
import { suppressTracing } from "@opentelemetry/core";
// src/detectors/ContainerDetector.ts
var ContainerDetector = class ContainerDetector {
	CONTAINER_ID_LENGTH = 64;
	DEFAULT_CGROUP_V1_PATH = "/proc/self/cgroup";
	DEFAULT_CGROUP_V2_PATH = "/proc/self/mountinfo";
	UTF8_UNICODE = "utf8";
	HOSTNAME = "hostname";
	MARKING_PREFIX = ["containers", "overlay-containers"];
	static readFileAsync = util.promisify(fs.readFile);
	detect() {
		return { attributes: { [ATTR_CONTAINER_ID]: this._getContainerIdWithSuppressedTracing() } };
	}
	async _getContainerIdWithSuppressedTracing() {
		return context.with(suppressTracing(context.active()), () => this._getContainerId());
	}
	async _getContainerIdV1() {
		const splitData = (await ContainerDetector.readFileAsync(this.DEFAULT_CGROUP_V1_PATH, this.UTF8_UNICODE)).trim().split("\n");
		for (const line of splitData) {
			const containerID = extractContainerIdFromLine(line);
			if (containerID) return containerID;
		}
	}
	async _getContainerIdV2() {
		const str = (await ContainerDetector.readFileAsync(this.DEFAULT_CGROUP_V2_PATH, this.UTF8_UNICODE)).trim().split("\n").find((s) => s.includes(this.HOSTNAME));
		if (!str) return "";
		const strArray = str?.split("/") ?? [];
		for (let i = 0; i < strArray.length - 1; i++) if (this.MARKING_PREFIX.includes(strArray[i]) && strArray[i + 1]?.length === this.CONTAINER_ID_LENGTH) return strArray[i + 1];
		return "";
	}
	async _getContainerId() {
		try {
			const containerIdV1 = await this._getContainerIdV1();
			if (containerIdV1) return containerIdV1;
			const containerIdV2 = await this._getContainerIdV2();
			if (containerIdV2) return containerIdV2;
		} catch (e) {
			if (e instanceof Error) {
				const errorMessage = e.message;
				diag.debug("Container Detector failed to read the Container ID: ", errorMessage);
			}
		}
	}
};
const containerDetector = new ContainerDetector();
export { ContainerDetector, containerDetector };

//# sourceMappingURL=ContainerDetector.mjs.map