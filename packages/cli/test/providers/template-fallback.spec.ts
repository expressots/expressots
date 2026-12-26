/** Which templates ref `create provider` asks for, and when it asks again. */
import type { createExternalProvider } from "../../src/providers/create/form";

const cloneTemplate = jest.fn();
let version = "";

function load(): typeof createExternalProvider {
	jest.resetModules();
	jest.doMock("../../src/cli", () => ({ BUNDLE_VERSION: version }));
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

it("a preview build without its tag takes the fallback branch, and says so", async () => {
	version = "9.0.0-preview.1";
	cloneTemplate.mockRejectedValueOnce(missingRef());

	await load()("mail");

	expect(cloneTemplate.mock.calls).toEqual([
		["expressots/templates/provider#v9.0.0-preview.1", "mail"],
		["expressots/templates/provider#feature/v4.0", "mail"],
	]);
	expect(output).toContain('"v9.0.0-preview.1" not found on GitHub yet');
});

it("a release without its tag fails with the code and the message", async () => {
	version = "9.0.0";
	cloneTemplate.mockRejectedValueOnce(missingRef());

	await expect(load()("mail")).rejects.toMatchObject({ code: "MISSING_REF" });

	expect(cloneTemplate).toHaveBeenCalledTimes(1);
	expect(output).toContain(
		"Failed to scaffold provider [MISSING_REF]: could not find commit hash",
	);
});
