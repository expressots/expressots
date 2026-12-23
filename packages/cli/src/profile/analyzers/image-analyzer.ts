import { safeSpawnSync } from "../../utils/safe-spawn";

export interface ImageAnalysis {
	size: string;
	layers: number;
	created: string;
	os: string;
	architecture: string;
	/** Not there when no scan ran. */
	vulnerabilities?: Vulnerability[];
}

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

const SEVERITIES = ["low", "medium", "high", "critical"] as const;

/**
 * Analyze a Docker image for size and layers, and for vulnerabilities from
 * `severity` up. Without `severity` it is not scanned.
 */
export async function analyzeImage(
	imageName: string,
	severity?: Vulnerability["severity"],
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

	// Try to scan for vulnerabilities using Trivy if available
	let vulnerabilities: Vulnerability[] | undefined;

	if (severity)
		try {
			// Check if Trivy is available
			outputOf("trivy", ["--version"]);

			// Run Trivy scan
			const trivyOutput = outputOf("trivy", [
				"image",
				"--format",
				"json",
				"--severity",
				SEVERITIES.slice(SEVERITIES.indexOf(severity))
					.join(",")
					.toUpperCase(),
				imageName,
			]);

			const trivyResult = JSON.parse(trivyOutput);
			vulnerabilities = [];
			if (trivyResult.Results) {
				for (const result of trivyResult.Results) {
					if (result.Vulnerabilities) {
						for (const vuln of result.Vulnerabilities) {
							vulnerabilities.push({
								id: vuln.VulnerabilityID,
								severity:
									vuln.Severity?.toLowerCase() || "unknown",
								description:
									vuln.Title ||
									vuln.Description ||
									"No description",
								package: vuln.PkgName,
								fixedVersion: vuln.FixedVersion,
							});
						}
					}
				}
			}
		} catch {
			// Trivy not available or scan failed, skip vulnerability scanning
		}

	return {
		size,
		layers,
		created,
		os,
		architecture,
		vulnerabilities,
	};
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
