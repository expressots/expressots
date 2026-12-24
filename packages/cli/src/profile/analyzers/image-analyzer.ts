import { safeSpawnSync } from "../../utils/safe-spawn";

export interface ImageAnalysis {
	size: string;
	layers: number;
	created: string;
	os: string;
	architecture: string;
	scan: VulnerabilityScan;
}

/**
 * What is known of the vulnerabilities. Without a scan there is no list, as
 * an empty one says that the image has none.
 */
export type VulnerabilityScan =
	| {
			scanned: true;
			/** The least severe ones that trivy was asked for. */
			severities: ["high", "critical"];
			vulnerabilities: Vulnerability[];
	  }
	| { scanned: false; reason: string; fix?: string };

const INSTALL_TRIVY =
	"Install trivy, and run this again: https://trivy.dev/docs/latest/getting-started/installation/";

export interface Vulnerability {
	id: string;
	severity: "low" | "medium" | "high" | "critical";
	description: string;
	package?: string;
	fixedVersion?: string;
}

/**
 * Run a program and return what it printed. The arguments go as a list, with
 * no shell to read the image name in them.
 */
function outputOf(command: string, args: string[]): string {
	const { error, status, stdout } = safeSpawnSync(command, args, {
		stdio: ["pipe", "pipe", "pipe"],
		maxBuffer: 50 * 1024 * 1024,
	});
	if (error) throw error;
	if (status !== 0) throw new Error(`${command} exited with code ${status}`);
	return stdout.toString("utf-8");
}

/**
 * Analyze a Docker image for size, layers, and, unless `scan` is false,
 * vulnerabilities
 */
export async function analyzeImage(
	imageName: string,
	scan = true,
): Promise<ImageAnalysis> {
	// Get image inspect data
	let size = "Unknown";
	let layers = 0;
	let created = "Unknown";
	let os = "Unknown";
	let architecture = "Unknown";

	try {
		const inspectOutput = outputOf("docker", [
			"inspect",
			imageName,
			"--format",
			"{{.Size}} {{.Created}} {{.Os}} {{.Architecture}}",
		]).trim();

		const parts = inspectOutput.split(" ");
		const sizeBytes = parseInt(parts[0], 10);
		size = formatBytes(sizeBytes);
		created = parts[1] || "Unknown";
		os = parts[2] || "linux";
		architecture = parts[3] || "amd64";

		// Get layer count - cross-platform (count lines in Node.js instead of wc -l)
		const historyOutput = outputOf("docker", [
			"history",
			imageName,
			"--format",
			"{{.ID}}",
		]).trim();
		layers = historyOutput.split("\n").filter((line) => line.trim()).length;
	} catch (error) {
		// Docker command failed, image might not exist or Docker not running
		throw new Error(`Failed to inspect image: ${imageName}`);
	}

	return {
		size,
		layers,
		created,
		os,
		architecture,
		scan: scan
			? scanImage(imageName)
			: {
					scanned: false,
					reason: "--include-security=false leaves the scan out.",
				},
	};
}

/** Ask trivy for the vulnerabilities of an image. */
function scanImage(imageName: string): VulnerabilityScan {
	try {
		outputOf("trivy", ["--version"]);
	} catch {
		return {
			scanned: false,
			reason: "trivy, which looks for vulnerabilities, is not installed.",
			fix: INSTALL_TRIVY,
		};
	}

	try {
		const report = JSON.parse(
			outputOf("trivy", [
				"image",
				"--format",
				"json",
				"--severity",
				"HIGH,CRITICAL",
				imageName,
			]),
		);
		const vulnerabilities: Vulnerability[] = [];
		for (const result of report.Results ?? []) {
			for (const vuln of result.Vulnerabilities ?? []) {
				vulnerabilities.push({
					id: vuln.VulnerabilityID,
					severity: vuln.Severity?.toLowerCase() || "unknown",
					description:
						vuln.Title || vuln.Description || "No description",
					package: vuln.PkgName,
					fixedVersion: vuln.FixedVersion,
				});
			}
		}
		return {
			scanned: true,
			severities: ["high", "critical"],
			vulnerabilities,
		};
	} catch (error) {
		return {
			scanned: false,
			reason: `trivy failed: ${error instanceof Error ? error.message : String(error)}.`,
			fix: "See why with: trivy image <image-name>",
		};
	}
}

/**
 * Format bytes to human readable string
 */
function formatBytes(bytes: number): string {
	if (bytes === 0) return "0 B";
	const k = 1024;
	const sizes = ["B", "KB", "MB", "GB"];
	const i = Math.floor(Math.log(bytes) / Math.log(k));
	return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + " " + sizes[i];
}
