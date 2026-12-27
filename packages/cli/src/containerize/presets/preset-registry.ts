export interface PresetConfig {
	name: string;
	description: string;
	/** The image has Node alone, without npm, Yarn and Corepack. */
	nodeOnly?: boolean;
	/** Dependencies go without the files that only an editor or debugger reads. */
	trimDependencies?: boolean;
	/** The app can change nothing but /tmp, and has no Linux capability. */
	locked?: boolean;
	/** The image has the dependencies compiled already. */
	compileCache?: boolean;
	/** The platforms the image is for; without it, that of the build machine. */
	platforms?: string;
}

/** What a preset changes is in the Dockerfile of production and staging. */
const presets: Record<string, PresetConfig> = {
	standard: {
		name: "Standard",
		description: "Balanced configuration for most applications",
	},

	minimal: {
		name: "Minimal",
		description: "Smallest image: Node without npm, trimmed dependencies",
		nodeOnly: true,
		trimDependencies: true,
	},

	secure: {
		name: "Secure",
		description:
			"Read-only app without npm, capabilities or a way to gain rights",
		nodeOnly: true,
		locked: true,
	},

	"fast-startup": {
		name: "Fast Startup",
		description: "Dependencies compiled in the image (Node 22 or later)",
		compileCache: true,
	},

	"multi-arch": {
		name: "Multi-Architecture",
		description: "One image for ARM64 and x86_64, built with buildx",
		platforms: "linux/amd64,linux/arm64",
	},
};

export function getPresetConfig(presetName: string): PresetConfig {
	const preset = presets[presetName];

	if (!preset) {
		console.warn(
			`Warning: Preset "${presetName}" not found. Using "standard" preset.`,
		);
		return presets.standard;
	}

	return preset;
}

export function listPresets(): PresetConfig[] {
	return Object.values(presets);
}
