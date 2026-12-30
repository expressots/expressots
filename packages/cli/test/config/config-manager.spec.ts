/**
 * Unit tests for the global `ConfigManager` (`~/.expressots/config.json`).
 *
 * The CONFIG_DIR / CONFIG_FILE constants are computed at module load
 * from `os.homedir()`. We therefore mock `os.homedir` BEFORE the
 * import so all reads/writes target a per-test temp dir and never
 * touch the real user's config file.
 */

import * as fs from "fs";
import * as path from "path";
import * as os from "os";

const TMP_HOME = fs.mkdtempSync(path.join(os.tmpdir(), "expressots-cfg-"));

jest.mock("os", () => {
	const actual = jest.requireActual("os");
	return {
		...actual,
		homedir: () => TMP_HOME,
	};
});

// Suppress the printWarning side-effect so test output stays clean.
jest.mock("../../src/utils/cli-ui", () => ({
	printWarning: jest.fn(),
	printError: jest.fn(),
	printSuccess: jest.fn(),
	printInfo: jest.fn(),
	printDebug: jest.fn(),
	printHeader: jest.fn(),
	printGenerateError: jest.fn(),
	printGenerateSuccess: jest.fn(),
}));

import {
	ConfigManager,
	getConfigManager,
	resetConfigManager,
} from "../../src/config/manager";

const CFG_DIR = path.join(TMP_HOME, ".expressots");
const CFG_FILE = path.join(CFG_DIR, "config.json");

function clearConfigFile(): void {
	if (fs.existsSync(CFG_FILE)) fs.unlinkSync(CFG_FILE);
}

describe("ConfigManager", () => {
	beforeEach(() => {
		clearConfigFile();
		resetConfigManager();
	});

	afterAll(() => {
		try {
			if (fs.existsSync(CFG_FILE)) fs.unlinkSync(CFG_FILE);
			if (fs.existsSync(CFG_DIR)) fs.rmdirSync(CFG_DIR);
			fs.rmdirSync(TMP_HOME);
		} catch {
			// best-effort cleanup
		}
	});

	describe("defaults", () => {
		it("returns default config when no file exists", () => {
			const cfg = new ConfigManager().getConfig();
			expect(cfg.pricing.sources).toEqual(["local"]);
		});

		it("getConfigPath returns the resolved file path", () => {
			expect(new ConfigManager().getConfigPath()).toBe(CFG_FILE);
		});

		it("getConfigDir returns the resolved dir path", () => {
			expect(new ConfigManager().getConfigDir()).toBe(CFG_DIR);
		});
	});

	describe("persistence", () => {
		it("creates the config dir on save", () => {
			const mgr = new ConfigManager();
			mgr.setPricingSources(["local"]);
			expect(fs.existsSync(CFG_DIR)).toBe(true);
			expect(fs.existsSync(CFG_FILE)).toBe(true);
		});

		it("round-trips pricing sources", () => {
			const mgr = new ConfigManager();
			mgr.setPricingSources(["local"]);
			const reloaded = new ConfigManager();
			expect(reloaded.getPricingConfig().sources).toEqual(["local"]);
		});

		it("merges loaded config with defaults for missing keys", () => {
			fs.mkdirSync(CFG_DIR, { recursive: true });
			fs.writeFileSync(
				CFG_FILE,
				JSON.stringify({
					templates: { repository: "x/y" },
					pricing: {},
				}),
				"utf-8",
			);
			const mgr = new ConfigManager();
			expect(mgr.getPricingConfig().sources).toEqual(["local"]);
		});

		it("takes the defaults that `templates` of CLI 4 wrote for the new ones", () => {
			fs.mkdirSync(CFG_DIR, { recursive: true });
			// As CLI 4.6.4 writes it.
			const written = {
				templates: {
					repository: "x/y",
					branch: "main",
					cacheTTL: 86400,
				},
				pricing: {
					sources: ["api", "remote", "local"],
					cacheTTL: 21600,
					customFile: null as string | null,
				},
				offline: false,
			};
			fs.writeFileSync(CFG_FILE, JSON.stringify(written, null, 2));
			expect(new ConfigManager().getPricingConfig().sources).toEqual([
				"local",
			]);

			written.pricing.customFile = "/prices.json";
			fs.writeFileSync(CFG_FILE, JSON.stringify(written, null, 2));
			expect(new ConfigManager().getPricingConfig()).toEqual(
				written.pricing,
			);
		});

		it("falls back to defaults on corrupted JSON", () => {
			fs.mkdirSync(CFG_DIR, { recursive: true });
			fs.writeFileSync(CFG_FILE, "{not valid json", "utf-8");
			const mgr = new ConfigManager();
			expect(mgr.getPricingConfig().sources).toEqual(["local"]);
		});

		it("falls back to defaults when JSON root is not an object", () => {
			fs.mkdirSync(CFG_DIR, { recursive: true });
			fs.writeFileSync(CFG_FILE, "[]", "utf-8");
			const mgr = new ConfigManager();
			expect(mgr.getPricingConfig().sources).toEqual(["local"]);
		});
	});

	describe("reset", () => {
		it("reset() restores all defaults and persists", () => {
			const mgr = new ConfigManager();
			mgr.setPricingSources(["remote"]);
			mgr.reset();
			expect(mgr.getPricingConfig().sources).toEqual(["local"]);
		});
	});

	describe("singleton", () => {
		it("getConfigManager returns the same instance", () => {
			const a = getConfigManager();
			const b = getConfigManager();
			expect(a).toBe(b);
		});

		it("resetConfigManager forces a new instance", () => {
			const a = getConfigManager();
			resetConfigManager();
			const b = getConfigManager();
			expect(a).not.toBe(b);
		});
	});
});
