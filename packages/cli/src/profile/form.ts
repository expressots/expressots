import fs from "fs";
import path from "path";
import chalk from "chalk";
import {
	analyzeDockerfile,
	type DockerfileAnalysis,
} from "./analyzers/dockerfile-analyzer";
import { analyzeImage } from "./analyzers/image-analyzer";
import { generateOptimizations, applyOptimizations } from "./optimizers";
import { printSection } from "../utils/cli-ui";

export interface ProfileOptions {
	target?: string;
	dockerfile: string;
	format: "text" | "json" | "html";
	severity: "low" | "medium" | "high" | "critical";
	autoFix: boolean;
	output?: string;
	includeSecurity: boolean;
	includeSize: boolean;
}

export interface ProfileResult {
	score: number;
	issues: Issue[];
	recommendations: Recommendation[];
	metrics: Metrics;
}

export interface Issue {
	id: string;
	severity: "low" | "medium" | "high" | "critical";
	category: "security" | "size" | "performance" | "best-practice";
	message: string;
	line?: number;
	fix?: string;
}

export interface Recommendation {
	priority: "low" | "medium" | "high";
	category: string;
	title: string;
	description: string;
	impact: string;
}

export interface Metrics {
	estimatedSize?: string;
	layers?: number;
	baseImage?: string;
	nodeVersion?: string;
	hasMultiStage?: boolean;
	hasHealthCheck?: boolean;
	hasNonRootUser?: boolean;
}

/** Read the Dockerfile that is asked for, or say that it is not there. */
async function readDockerfile(
	options: ProfileOptions,
): Promise<{ file: string; analysis: DockerfileAnalysis } | undefined> {
	const file = path.resolve(options.target ?? options.dockerfile);
	if (!fs.existsSync(file)) {
		console.log(chalk.red(`Error: Dockerfile not found at ${file}`));
		console.log(
			chalk.gray(
				"Run 'expressots containerize' to generate a Dockerfile first.",
			),
		);
		return undefined;
	}
	return { file, analysis: await analyzeDockerfile(file) };
}

/** Whether --include-security and --include-size leave a category in. */
function isIncluded(category: string, options: ProfileOptions): boolean {
	return !(
		(!options.includeSecurity && /^security$/i.test(category)) ||
		(!options.includeSize && /^size$/i.test(category))
	);
}

/**
 * Profile a Dockerfile for issues and recommendations
 */
export async function profileContainer(options: ProfileOptions): Promise<void> {
	await report(options, "🔍 ExpressoTS Container Profiler");
}

/** Analyze a Dockerfile, and give the result in the format asked for. */
async function report(options: ProfileOptions, title: string): Promise<void> {
	// JSON alone goes to stdout, for a program to read.
	if (options.format !== "json" || options.output) printSection(title);

	const dockerfile = await readDockerfile(options);
	if (!dockerfile) return;
	const result = generateProfileResult(dockerfile.analysis, options);

	if (options.format === "text") {
		outputResult(result);
		if (options.output) {
			console.log(
				chalk.yellow(
					"No file was written: --output needs --format json or html.",
				),
			);
		}
		return;
	}
	const isJson = options.format === "json";
	const text = isJson
		? JSON.stringify(result, null, 2)
		: generateHtmlReport(result);
	const output = options.output || (isJson ? "" : "container-report.html");
	if (!output) {
		console.log(text);
		return;
	}
	fs.writeFileSync(output, text, "utf-8");
	console.log(chalk.green(`✓ Report saved to ${output}`));
}

/**
 * Profile a built Docker image
 */
export async function profileImage(options: ProfileOptions): Promise<void> {
	printSection("🔍 ExpressoTS Image Profiler");

	if (!options.target) {
		console.log(chalk.red("Error: Please specify an image name."));
		console.log(chalk.gray("Usage: expressots profile image <image-name>"));
		return;
	}

	console.log(chalk.yellow(`🐳 Analyzing image: ${options.target}...\n`));

	try {
		const analysis = await analyzeImage(
			options.target,
			options.includeSecurity ? options.severity : undefined,
		);

		console.log(chalk.bold("Image Analysis:"));
		if (options.includeSize) console.log(`  Size: ${analysis.size}`);
		console.log(`  Layers: ${analysis.layers}`);
		console.log(`  Created: ${analysis.created}`);
		console.log(`  OS/Arch: ${analysis.os}/${analysis.architecture}`);

		if (!options.includeSecurity) return;
		if (!analysis.vulnerabilities) {
			console.log(
				chalk.yellow(
					"\nNot scanned for vulnerabilities: that needs trivy, and it did not run. https://trivy.dev",
				),
			);
		} else if (analysis.vulnerabilities.length > 0) {
			console.log(chalk.bold("\nVulnerabilities:"));
			for (const vuln of analysis.vulnerabilities) {
				const color =
					vuln.severity === "critical"
						? chalk.red
						: vuln.severity === "high"
							? chalk.yellow
							: chalk.gray;
				console.log(
					`  ${color(`[${vuln.severity.toUpperCase()}]`)} ${vuln.id}: ${vuln.description}`,
				);
			}
		} else {
			console.log(chalk.green("\n✓ No vulnerabilities found"));
		}
	} catch (error) {
		console.log(chalk.red(`Error analyzing image: ${error}`));
		console.log(
			chalk.gray("Make sure Docker is running and the image exists."),
		);
	}
}

/**
 * Generate and optionally apply optimizations
 */
export async function optimizeContainer(
	options: ProfileOptions,
): Promise<void> {
	printSection("⚡ ExpressoTS Container Optimizer");

	const dockerfile = await readDockerfile(options);
	if (!dockerfile) return;
	const optimizations = generateOptimizations(dockerfile.analysis).filter(
		({ category }) => isIncluded(category, options),
	);

	if (optimizations.length === 0) {
		console.log(
			chalk.green(
				"✓ No optimizations needed. Your Dockerfile looks great!",
			),
		);
		return;
	}

	console.log(chalk.bold(`Found ${optimizations.length} optimization(s):\n`));

	for (const opt of optimizations) {
		const priorityColor =
			opt.priority === "high"
				? chalk.red
				: opt.priority === "medium"
					? chalk.yellow
					: chalk.gray;
		console.log(
			`  ${priorityColor(`[${opt.priority.toUpperCase()}]`)} ${opt.title}`,
		);
		console.log(chalk.gray(`    ${opt.description}`));
		console.log(chalk.green(`    Impact: ${opt.impact}`));
		console.log();
	}

	if (options.autoFix) {
		console.log(chalk.yellow("🔧 Applying safe optimizations..."));
		const applied = await applyOptimizations(
			dockerfile.file,
			optimizations,
		);
		console.log(chalk.green(`✓ Applied ${applied} optimization(s)`));
	} else {
		console.log(
			chalk.gray(
				"Tip: Use --auto-fix to automatically apply safe optimizations",
			),
		);
	}
}

/**
 * Show a comprehensive profile report
 */
export async function showProfileReport(
	options: ProfileOptions,
): Promise<void> {
	await report(options, "📊 ExpressoTS Container Profile Report");
}

/**
 * Generate profile result from analysis
 */
function generateProfileResult(
	analysis: DockerfileAnalysis,
	options: ProfileOptions,
): ProfileResult {
	const found: Issue[] = [];
	const recommendations: Recommendation[] = [];

	// Check for security issues
	if (!analysis.hasNonRootUser) {
		found.push({
			id: "SEC001",
			severity: "high",
			category: "security",
			message: "Container runs as root user",
			fix: "Add 'USER node' or create a non-root user",
		});
		recommendations.push({
			priority: "high",
			category: "Security",
			title: "Add non-root user",
			description: "Running containers as root is a security risk",
			impact: "Reduces attack surface if container is compromised",
		});
	}

	if (!analysis.hasHealthCheck) {
		found.push({
			id: "PERF001",
			severity: "medium",
			category: "performance",
			message: "No HEALTHCHECK instruction found",
			fix: "Add HEALTHCHECK instruction for orchestration support",
		});
		recommendations.push({
			priority: "medium",
			category: "Performance",
			title: "Add health check",
			description: "Health checks enable better orchestration",
			impact: "Faster failure detection and recovery",
		});
	}

	if (!analysis.hasMultiStage) {
		found.push({
			id: "SIZE001",
			severity: "medium",
			category: "size",
			message: "Not using multi-stage build",
			fix: "Use multi-stage build to reduce final image size",
		});
		recommendations.push({
			priority: "medium",
			category: "Size",
			title: "Use multi-stage build",
			description: "Multi-stage builds reduce image size significantly",
			impact: "Can reduce image size by 50-80%",
		});
	}

	// Check for best practices: a non-frozen install for any package
	// manager hurts reproducibility.
	if (analysis.hasNonFrozenInstall) {
		const pm = analysis.nonFrozenPackageManager ?? "npm";
		const frozenFix: Record<string, string> = {
			npm: "Replace 'npm install' with 'npm ci' for reproducible builds",
			pnpm: "Add '--frozen-lockfile' to 'pnpm install' for reproducible builds",
			yarn: "Add '--frozen-lockfile' (Yarn Classic) or '--immutable' (Yarn Berry) to 'yarn install'",
			bun: "Add '--frozen-lockfile' to 'bun install' for reproducible builds",
		};
		const looseCmd =
			pm === "npm" ? "npm install" : `${pm} install (no frozen lockfile)`;
		found.push({
			id: "BP001",
			severity: "low",
			category: "best-practice",
			message: `Using '${looseCmd}' instead of a frozen/locked install`,
			fix: frozenFix[pm],
		});
	}

	if (!analysis.hasDockerignore) {
		found.push({
			id: "SIZE002",
			severity: "low",
			category: "size",
			message: "No .dockerignore file found",
			fix: "Create .dockerignore to exclude unnecessary files",
		});
	}

	if (analysis.hasCurlOrWgetWithoutCleanup) {
		found.push({
			id: "SIZE003",
			severity: "low",
			category: "size",
			message: "Downloaded files may not be cleaned up",
			fix: "Clean up downloaded files in the same RUN layer",
		});
	}

	// What is left out does not count in the score
	const issues = found.filter(({ category }) =>
		isIncluded(category, options),
	);

	// Calculate score
	let score = 100;
	for (const issue of issues) {
		switch (issue.severity) {
			case "critical":
				score -= 25;
				break;
			case "high":
				score -= 15;
				break;
			case "medium":
				score -= 10;
				break;
			case "low":
				score -= 5;
				break;
		}
	}
	score = Math.max(0, score);

	return {
		score,
		issues: issues.filter((i) => {
			const severityOrder = { low: 0, medium: 1, high: 2, critical: 3 };
			return severityOrder[i.severity] >= severityOrder[options.severity];
		}),
		recommendations: recommendations.filter(({ category }) =>
			isIncluded(category, options),
		),
		metrics: {
			baseImage: analysis.baseImage,
			layers: analysis.layers,
			hasMultiStage: analysis.hasMultiStage,
			hasHealthCheck: analysis.hasHealthCheck,
			hasNonRootUser: analysis.hasNonRootUser,
			nodeVersion: analysis.nodeVersion,
		},
	};
}

/**
 * Output result to console
 */
function outputResult(result: ProfileResult): void {
	// Score
	const scoreColor =
		result.score >= 80
			? chalk.green
			: result.score >= 60
				? chalk.yellow
				: chalk.red;
	console.log(
		chalk.bold(
			`Container Health Score: ${scoreColor(`${result.score}/100`)}\n`,
		),
	);

	// Metrics
	console.log(chalk.bold("Metrics:"));
	console.log(`  Base Image: ${result.metrics.baseImage || "Unknown"}`);
	console.log(`  Layers: ${result.metrics.layers || "Unknown"}`);
	console.log(
		`  Multi-stage: ${result.metrics.hasMultiStage ? chalk.green("✓") : chalk.red("✗")}`,
	);
	console.log(
		`  Health Check: ${result.metrics.hasHealthCheck ? chalk.green("✓") : chalk.red("✗")}`,
	);
	console.log(
		`  Non-root User: ${result.metrics.hasNonRootUser ? chalk.green("✓") : chalk.red("✗")}`,
	);

	// Issues
	if (result.issues.length > 0) {
		console.log(chalk.bold(`\nIssues (${result.issues.length}):`));
		for (const issue of result.issues) {
			const color =
				issue.severity === "critical"
					? chalk.red
					: issue.severity === "high"
						? chalk.yellow
						: issue.severity === "medium"
							? chalk.cyan
							: chalk.gray;
			console.log(
				`  ${color(`[${issue.severity.toUpperCase()}]`)} ${issue.message}`,
			);
			if (issue.fix) {
				console.log(chalk.gray(`    Fix: ${issue.fix}`));
			}
		}
	} else {
		console.log(chalk.green("\n✓ No issues found!"));
	}

	// Recommendations
	if (result.recommendations.length > 0) {
		console.log(chalk.bold(`\nRecommendations:`));
		for (const rec of result.recommendations) {
			const color = rec.priority === "high" ? chalk.yellow : chalk.gray;
			console.log(
				`  ${color(`[${rec.priority.toUpperCase()}]`)} ${rec.title}`,
			);
			console.log(chalk.gray(`    ${rec.description}`));
		}
	}

	console.log();
}

/**
 * Generate HTML report
 */
function generateHtmlReport(result: ProfileResult): string {
	const scoreColor =
		result.score >= 80
			? "#22c55e"
			: result.score >= 60
				? "#eab308"
				: "#ef4444";

	return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Container Profile Report - ExpressoTS</title>
    <style>
        * { margin: 0; padding: 0; box-sizing: border-box; }
        body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #f3f4f6; padding: 2rem; }
        .container { max-width: 800px; margin: 0 auto; }
        .card { background: white; border-radius: 8px; padding: 1.5rem; margin-bottom: 1rem; box-shadow: 0 1px 3px rgba(0,0,0,0.1); }
        h1 { color: #111; margin-bottom: 0.5rem; }
        h2 { color: #333; margin-bottom: 1rem; font-size: 1.25rem; }
        .score { font-size: 3rem; font-weight: bold; color: ${scoreColor}; }
        .metric { display: flex; justify-content: space-between; padding: 0.5rem 0; border-bottom: 1px solid #e5e7eb; }
        .issue { padding: 0.75rem; margin: 0.5rem 0; border-radius: 4px; }
        .issue.critical { background: #fef2f2; border-left: 4px solid #ef4444; }
        .issue.high { background: #fffbeb; border-left: 4px solid #f59e0b; }
        .issue.medium { background: #ecfeff; border-left: 4px solid #06b6d4; }
        .issue.low { background: #f9fafb; border-left: 4px solid #9ca3af; }
        .check { color: #22c55e; }
        .cross { color: #ef4444; }
        .footer { text-align: center; color: #6b7280; margin-top: 2rem; font-size: 0.875rem; }
    </style>
</head>
<body>
    <div class="container">
        <div class="card">
            <h1>🐳 Container Profile Report</h1>
            <p>Generated by ExpressoTS CLI</p>
        </div>
        
        <div class="card">
            <h2>Health Score</h2>
            <div class="score">${result.score}/100</div>
        </div>
        
        <div class="card">
            <h2>Metrics</h2>
            <div class="metric"><span>Base Image</span><span>${result.metrics.baseImage || "Unknown"}</span></div>
            <div class="metric"><span>Layers</span><span>${result.metrics.layers || "Unknown"}</span></div>
            <div class="metric"><span>Multi-stage Build</span><span class="${result.metrics.hasMultiStage ? "check" : "cross"}">${result.metrics.hasMultiStage ? "✓" : "✗"}</span></div>
            <div class="metric"><span>Health Check</span><span class="${result.metrics.hasHealthCheck ? "check" : "cross"}">${result.metrics.hasHealthCheck ? "✓" : "✗"}</span></div>
            <div class="metric"><span>Non-root User</span><span class="${result.metrics.hasNonRootUser ? "check" : "cross"}">${result.metrics.hasNonRootUser ? "✓" : "✗"}</span></div>
        </div>
        
        <div class="card">
            <h2>Issues (${result.issues.length})</h2>
            ${
				result.issues.length === 0
					? '<p style="color: #22c55e;">✓ No issues found!</p>'
					: result.issues
							.map(
								(i) => `
                <div class="issue ${i.severity}">
                    <strong>[${i.severity.toUpperCase()}]</strong> ${i.message}
                    ${i.fix ? `<br><small style="color: #6b7280;">Fix: ${i.fix}</small>` : ""}
                </div>
            `,
							)
							.join("")
			}
        </div>
        
        <div class="card">
            <h2>Recommendations (${result.recommendations.length})</h2>
            ${result.recommendations
				.map(
					(r) => `
                <div class="issue low">
                    <strong>${r.title}</strong><br>
                    ${r.description}<br>
                    <small style="color: #22c55e;">Impact: ${r.impact}</small>
                </div>
            `,
				)
				.join("")}
        </div>
        
        <div class="footer">
            Generated by ExpressoTS CLI • ${new Date().toISOString()}
        </div>
    </div>
</body>
</html>`;
}
