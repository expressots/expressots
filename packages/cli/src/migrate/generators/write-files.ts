import path from "path";
import { writeProjectFile, type WrittenFile } from "../../utils/write-file";
import {
	printHealthCheck,
	type HealthCheck,
} from "../../containerize/analyzers/health-check";
import type { MigrationOptions } from "../form";

/**
 * Write the files of a migration, by their names in its folder. Its checklist
 * and its script are about the other ones: kept from an earlier migration,
 * they do not fit those of this one. `health` is what the files ask of the
 * application, where one does.
 */
export async function writeMigrationFiles(
	outputDir: string,
	{ force }: MigrationOptions,
	files: Record<string, () => string>,
	health?: HealthCheck,
): Promise<Array<WrittenFile>> {
	const pathOf = (name: string): string =>
		path.join(outputDir, name).split(path.sep).join("/");
	const all = Object.keys(files).map(pathOf);

	const written: Array<WrittenFile> = [];
	for (const [name, content] of Object.entries(files)) {
		const uses = /^(MIGRATION_CHECKLIST\.md|migrate\.js)$/.test(name)
			? all
			: [];
		written.push(
			await writeProjectFile(pathOf(name), content, { force, uses }),
		);
	}
	if (health) printHealthCheck(written, health, "migrate");
	return written;
}
