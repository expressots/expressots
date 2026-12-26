import path from "node:path";
import chalk from "chalk";
import { cleanStudioFiles, type KeptPath } from "@expressots/studio-agent";

/** `file` as the user would type it: relative inside the project. */
function shown(file: string): string {
  const relative = path.relative(process.cwd(), file);
  return relative === "" ||
    relative.split(path.sep)[0] === ".." ||
    path.isAbsolute(relative)
    ? file
    : relative;
}

function reasons(entries: KeptPath[]): string[] {
  return entries.map((entry) => `  ${shown(entry.path)}: ${entry.why}`);
}

/**
 * The `clean` command: removes what Studio wrote for `dbPath` and says what
 * went and what stayed. Returns the exit code.
 */
export async function runClean(dbPath: string): Promise<number> {
  try {
    const { removed, left, failed } = await cleanStudioFiles({ dbPath });

    if (removed.length > 0) {
      console.log(chalk.green("✓"), "Studio data cleaned. Removed:");
      for (const file of removed) console.log(`  ${shown(file)}`);
    } else if (failed.length === 0) {
      console.log(chalk.yellow("No Studio data found"));
    }
    if (left.length > 0) {
      console.log("Left:");
      for (const line of reasons(left)) console.log(line);
    }
    if (failed.length > 0) {
      console.error(chalk.red("Could not remove:"));
      for (const line of reasons(failed)) console.error(line);
      return 1;
    }
    return 0;
  } catch (error) {
    console.error(
      chalk.red("Failed to clean Studio data:"),
      error instanceof Error ? error.message : error,
    );
    return 1;
  }
}
