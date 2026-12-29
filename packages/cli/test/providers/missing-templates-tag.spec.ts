/** Which templates ref `create provider` asks for, and what it says without it. */
import type { createExternalProvider } from "../../src/providers/create/form";

const cloneTemplate = jest.fn();
let version = "";

function load(): typeof createExternalProvider {
	jest.resetModules();
	jest.doMock("../../src/utils/version", () => ({ BUNDLE_VERSION: version }));
	jest.doMock("../../src/utils/clone-template", () => ({ cloneTemplate }));
	jest.doMock("../../src/utils/change-package-info", () => ({
		changePackageName: jest.fn(),
	}));
	// eslint-disable-next-line @typescript-eslint/no-var-requires
	return require("../../src/providers/create/form").createExternalProvider;
}

const missingRef = () =>
	Object.assign(new Error("could not find commit hash"), {
		code: "MISSING_REF",
	});

let output = "";
beforeEach(() => {
	output = "";
	delete process.env.EXPRESSOTS_TEMPLATE_REF;
	cloneTemplate.mockReset().mockResolvedValue(undefined);
	for (const method of ["log", "error"] as const) {
		jest.spyOn(console, method).mockImplementation((...args) => {
			output += args.join(" ") + "\n";
		});
	}
	jest.spyOn(process.stderr, "write").mockImplementation((text) => {
		output += text;
		return true;
	});
});
afterEach(() => jest.restoreAllMocks());

it.each(["9.0.0-rc.0", "9.0.0-preview.1", "9.0.0"])(
	"%s without its tag fails, names the tag and takes no other",
	async (cli) => {
		version = cli;
		cloneTemplate.mockRejectedValueOnce(missingRef());

		await expect(load()("mail")).rejects.toMatchObject({
			code: "MISSING_REF",
		});

		expect(cloneTemplate.mock.calls).toEqual([
			[`expressots/templates/provider#v${cli}`, "mail"],
		]);
		expect(output).toContain(
			`Failed to scaffold provider [MISSING_REF]: expressots/templates has no tag "v${cli}", which CLI ${cli} needs`,
		);
		expect(output).toContain("npx @expressots/cli@latest");
	},
);

it("a ref of EXPRESSOTS_TEMPLATE_REF that is missing is what the message names", async () => {
	version = "9.0.0";
	process.env.EXPRESSOTS_TEMPLATE_REF = "my-branch";
	cloneTemplate.mockRejectedValueOnce(missingRef());

	await expect(load()("mail")).rejects.toMatchObject({ code: "MISSING_REF" });

	expect(cloneTemplate.mock.calls).toEqual([
		["expressots/templates/provider#my-branch", "mail"],
	]);
	expect(output).toContain(
		'has no tag or branch "my-branch", or GitHub cannot be reached. Check the network and EXPRESSOTS_TEMPLATE_REF',
	);
});

it("another failure keeps its own message", async () => {
	version = "9.0.0";
	cloneTemplate.mockRejectedValueOnce(
		Object.assign(new Error("no space left"), { code: "ENOSPC" }),
	);
	await expect(load()("mail")).rejects.toMatchObject({ code: "ENOSPC" });
	expect(output).toContain("[ENOSPC]: no space left");
});
