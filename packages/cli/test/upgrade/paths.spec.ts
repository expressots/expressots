/** Windows paths, on any system: `path.win32` in place of the system's own. */

import * as path from "node:path";
import * as ts from "typescript";
import { pathsOf } from "../../src/upgrade/paths";
import { readTsconfig } from "../../src/upgrade/project";
import { UpgradeError } from "../../src/upgrade/upgrade-error";

const windows = pathsOf(path.win32);
const posix = pathsOf(path.posix);

// What process.cwd() gives, with the short name of CI's temporary folder.
const CWD = "C:\\Users\\RUNNER~1\\Temp\\shop";
const ROOT = "C:/Users/RUNNER~1/Temp/shop";

describe("paths on Windows", () => {
	it("are written with / whatever comes in", () => {
		expect(windows.slashes(CWD)).toBe(ROOT);
		expect(windows.join(CWD, "tsconfig.json")).toBe(
			`${ROOT}/tsconfig.json`,
		);
		expect(windows.join(ROOT, ".\\src")).toBe(`${ROOT}/src`);
		expect(windows.join("./src", "main.ts")).toBe("src/main.ts");
		expect(windows.relative(CWD, `${ROOT}/src/app.ts`)).toBe("src/app.ts");
	});

	it("give an import with / and no ending", () => {
		const from = `${CWD}\\src\\user\\user.module.ts`;
		expect(
			[
				`${ROOT}/src/user/user.handler.ts`,
				`${CWD}\\src\\user\\events\\late.ts`,
				`${ROOT}/src/shared/late.tsx`,
				`${ROOT}/src/user/..late/late.mts`,
			].map((to) => windows.specifier(from, to)),
		).toEqual([
			"./user.handler",
			"./events/late",
			"../shared/late",
			"./..late/late",
		]);
	});

	it("climb to the drive or the share, and stop there", () => {
		const climb = (from: string): Array<string> => {
			const seen = [windows.slashes(from)];
			for (;;) {
				const parent = windows.dirname(seen[seen.length - 1]);
				if (parent === seen[seen.length - 1]) return seen;
				seen.push(parent);
			}
		};
		expect(climb("C:\\work\\shop")).toEqual([
			"C:/work/shop",
			"C:/work",
			"C:/",
		]);
		expect(climb("\\\\server\\share\\shop")).toEqual([
			"//server/share/shop",
			"//server/share/",
		]);
	});

	it.each([
		[`${ROOT}/src/app.ts`, true],
		[`${CWD}\\src\\app.ts`, true],
		// TypeScript may write the drive, or a folder, in another case.
		["c:/users/runner~1/temp/shop/src/app.ts", true],
		[`${ROOT}/..generated/app.ts`, true],
		[ROOT, false],
		[`${ROOT}/node_modules/zod/index.ts`, false],
		[`${ROOT}-2/src/app.ts`, false],
		["D:/shop/src/app.ts", false],
	])("%s is inside the project: %s", (file, inside) => {
		expect(windows.isInside(ROOT, file)).toBe(inside);
		expect(windows.isInside(CWD, file)).toBe(inside);
	});
});

it("leaves a \\ in a name alone where it is not a separator", () => {
	expect(posix.join("/work", "a\\b.ts")).toBe("/work/a\\b.ts");
	expect(posix.isInside("/work", "/work/a\\b.ts")).toBe(true);
});

describe("tsconfig.json on Windows", () => {
	/** A Windows disk that, as TypeScript does, wants names with `/`. */
	const disk = (tsconfig: string) => {
		const slashed = (name: string): string => {
			if (name.includes("\\")) throw new Error(`Not with /: ${name}`);
			return name;
		};
		return {
			useCaseSensitiveFileNames: false,
			fileExists: (name: string) =>
				slashed(name) === `${ROOT}/tsconfig.json`,
			readFile: (name: string) => (slashed(name), tsconfig),
			readDirectory: (name: string) => [`${slashed(name)}/src/app.ts`],
		};
	};
	const root = windows.slashes(CWD);

	it("is read, and names files inside the project", () => {
		const { fileNames } = readTsconfig(
			ts,
			root,
			disk(`{ "include": ["src/**/*.ts"] }`),
		);
		expect(fileNames).toEqual([`${ROOT}/src/app.ts`]);
		expect(windows.isInside(root, fileNames[0])).toBe(true);
	});

	it("is reported when it cannot be read", () => {
		expect(() => readTsconfig(ts, root, disk("{ nope"))).toThrow(
			UpgradeError,
		);
		// Why the root is converted: TypeScript itself stops on this name.
		expect(() =>
			ts.readConfigFile(`${CWD}\\tsconfig.json`, () => "{ nope"),
		).toThrow("Debug Failure");
	});
});
