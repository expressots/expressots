/**
 * Which validation library a generated request DTO is written for.
 *
 * A generated endpoint used to type its body with an empty interface. An
 * interface does not exist at runtime, so nothing could check the body
 * against it. The generators now write a schema and name it in
 * `@validatedBody`, in the library the project already has.
 */

import { existsSync, readFileSync } from "fs";
import { dirname, join, resolve } from "path";

/** The library a project validates with, or `none` when it has none. */
export type ProjectValidator = "zod" | "class-validator" | "yup" | "none";

/**
 * Find the validation library a project has installed, from the nearest
 * `package.json` at or above `cwd`.
 *
 * zod is preferred when several are present: a zod schema is a value, so
 * the type comes from it and it is applied the same way under every
 * build. class-validator counts only together with class-transformer,
 * which it needs and does not depend on.
 *
 * @param cwd - Folder the generator runs in.
 * @returns The library, or `none`.
 */
export function detectProjectValidator(
	cwd: string = process.cwd(),
): ProjectValidator {
	let dir = resolve(cwd);
	for (;;) {
		const manifest = join(dir, "package.json");
		if (existsSync(manifest)) {
			try {
				const pkg = JSON.parse(readFileSync(manifest, "utf8")) as {
					dependencies?: Record<string, string>;
					devDependencies?: Record<string, string>;
				};
				const installed = {
					...pkg.devDependencies,
					...pkg.dependencies,
				};
				if ("zod" in installed) return "zod";
				if (
					"class-validator" in installed &&
					"class-transformer" in installed
				) {
					return "class-validator";
				}
				if ("yup" in installed) return "yup";
			} catch {
				// An unreadable manifest names no library.
			}
			return "none";
		}
		const parent = dirname(dir);
		if (parent === dir) return "none";
		dir = parent;
	}
}

/**
 * The switches a DTO or controller template reads for a library.
 *
 * - `zod`, `yup`, `classValidator`, `noValidator`: exactly one is set.
 * - `schema`: the DTO is a schema value (zod or yup).
 * - `validated`: the body is checked (anything but `none`).
 */
export function validatorFlags(
	validator: ProjectValidator,
): Record<string, boolean> {
	return {
		zod: validator === "zod",
		yup: validator === "yup",
		classValidator: validator === "class-validator",
		noValidator: validator === "none",
		schema: validator === "zod" || validator === "yup",
		validated: validator !== "none",
	};
}

/**
 * What to tell the person when a request DTO was generated for a project
 * with no validation library, or `undefined` when there is nothing to
 * say.
 */
export function unvalidatedBodyHint(
	validator: ProjectValidator,
): string | undefined {
	if (validator !== "none") return undefined;
	return "No validation library is installed, so the request body is typed with an interface and is not checked. Install zod (npm install zod) and generate again to get a schema applied with @validatedBody.";
}
