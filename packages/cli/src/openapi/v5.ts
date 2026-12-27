/**
 * `openapi` in a v5 project: the document is written from the running
 * application's description, loaded as `check` and `inspect` load it.
 * `main.ts` never runs, and `@expressots/studio` is not needed.
 */

import chalk from "chalk";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { dirname, resolve } from "path";
import {
	describeV5Failure,
	loadV5App,
	projectRoot,
	v5AppFile,
} from "../check/cli";
import Compiler from "../utils/compiler";
import { isObject, type Json } from "./v5-components";
import {
	buildV5Document,
	listIncomplete,
	type DescribedApp,
} from "./v5-document";
import { countOperations, diffV5Documents } from "./v5-drift";
import { projectVariables, secretsOf } from "./v5-secrets";

export interface V5OpenApiOptions {
	out: string;
	app?: string;
	title?: string;
	"fail-on-drift"?: string;
	src?: string;
	"api-version"?: string;
	"global-prefix"?: string;
}

/** Why an option of the v4 command means nothing here, if one was given. */
export function refusedOption(options: V5OpenApiOptions): string | undefined {
	if (options.src !== undefined)
		return "--src has no use in a v5 project: the document comes from the application, not from its source.\n  Fix: remove it, or name the file that exports the application with --app.";
	if (options["global-prefix"] !== undefined)
		return "--global-prefix has no use in a v5 project: the document has the prefix the application has.\n  Fix: remove it, and set createApp(..., { prefix }).";
	if (options["api-version"] !== undefined)
		return "--api-version has no use in a v5 project: v5 routes have no version besides their path.\n  Fix: remove it.";
	return undefined;
}

function projectVersion(): string {
	try {
		const { version } = JSON.parse(
			readFileSync(resolve(process.cwd(), "package.json"), "utf8"),
		) as { version?: string };
		return version || "0.0.0";
	} catch {
		return "0.0.0";
	}
}

function readDocument(file: string): Json | string {
	try {
		const parsed: unknown = JSON.parse(
			readFileSync(resolve(process.cwd(), file), "utf8"),
		);
		return isObject(parsed) ? parsed : "it is not a JSON object";
	} catch (error) {
		return (error as Error).message;
	}
}

const countRoutes = (document: Json): string => {
	const shown = countOperations(document);
	return `${shown} route${shown === 1 ? "" : "s"}`;
};

const failed = (message: string): number => {
	const [first, ...rest] = message.split("\n");
	console.error([chalk.red(first), ...rest].join("\n"));
	return 1;
};

/** Run the command. Gives the exit status. With --fail-on-drift it only compares. */
export async function openApiV5(options: V5OpenApiOptions): Promise<number> {
	const refused = refusedOption(options);
	if (refused) return failed(refused);

	const { sourceRoot } = await Compiler.loadConfig();
	const appFile = v5AppFile(sourceRoot, options.app);
	if (!existsSync(resolve(process.cwd(), appFile)))
		return failed(
			`No document written: there is no application here, ${appFile} does not exist.\n  Fix: run expressots openapi in the folder of your application, or name the file that exports it with --app <file>.`,
		);

	const drift = options["fail-on-drift"];
	const committed = drift ? readDocument(drift) : undefined;
	if (typeof committed === "string")
		return failed(
			`Could not read ${drift}: ${committed}\n  Fix: write it once with expressots openapi --out ${drift}, and commit it.`,
		);

	const outcome = await loadV5App("openapi", {
		app: options.app,
		showOutput: false,
	});
	const secrets = secretsOf(
		projectVariables(projectRoot(process.cwd()) ?? process.cwd()),
	);
	if (!outcome.ok)
		return failed(
			// It may name a route whose path holds a secret.
			secrets.redact(
				describeV5Failure(outcome)
					.join("\n")
					.replace(/^Check failed/, "No document written"),
			),
		);
	const app = outcome.description as DescribedApp;
	const published = secrets.find(app.routes);
	if (published) return failed(`No document written: ${published}`);
	// On stderr, whatever the outcome: a document that misses v4's routes
	// looks complete.
	const sayNotCovered = (): void => {
		if (outcome.notCovered) console.error(chalk.yellow(outcome.notCovered));
	};

	const document = buildV5Document(app, {
		title: options.title ?? "ExpressoTS API",
		version: projectVersion(),
	});
	if (committed) {
		const changes = diffV5Documents(committed, document, app.scheme);
		if (changes.length > 0) {
			const status = failed(
				[
					`${drift} does not match the application:`,
					...changes.map((line) => `  ${line}`),
					`  Fix: run expressots openapi --out ${drift} and commit it, or undo the change to the API.`,
				].join("\n"),
			);
			sayNotCovered();
			return status;
		}
		console.log(
			chalk.green(
				`\u2714 ${drift} matches the application: ${countRoutes(document)}. Nothing was written.`,
			),
		);
		sayNotCovered();
		return 0;
	}

	const out = resolve(process.cwd(), options.out);
	mkdirSync(dirname(out), { recursive: true });
	writeFileSync(out, `${JSON.stringify(document, null, 2)}\n`, "utf8");
	console.log(
		chalk.green(`\u2714 Wrote ${options.out}: ${countRoutes(document)}.`),
	);
	sayNotCovered();
	const incomplete = listIncomplete(document);
	if (incomplete.length > 0)
		console.error(
			[
				chalk.yellow(
					'Marked "x-incomplete", where the schemas do more than JSON Schema can say:',
				),
				...incomplete.map((line) => `  ${line}`),
			].join("\n"),
		);
	return 0;
}
