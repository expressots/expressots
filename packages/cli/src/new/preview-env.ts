import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/**
 * Write a v5 project's `.env` from its `.env.example`, with a random value
 * for each `replace-me`, so `dev` starts at once and no project shares a
 * token with another. An existing `.env` is left alone.
 */
export function writePreviewEnv(projectDir: string): void {
	const example = path.join(projectDir, ".env.example");
	const target = path.join(projectDir, ".env");
	if (!fs.existsSync(example) || fs.existsSync(target)) return;
	const content = fs
		.readFileSync(example, "utf8")
		.replace(
			/=replace-me[ \t]*$/gm,
			() => `=${randomBytes(32).toString("hex")}`,
		);
	fs.writeFileSync(target, content, { encoding: "utf8", mode: 0o600 });
}
