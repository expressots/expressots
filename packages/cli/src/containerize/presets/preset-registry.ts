export interface PresetConfig {
	name: string;
	description: string;
	/**
	 * Explicit base image override. When set, it is used verbatim and
	 * takes precedence over `baseVariant` + the project's Node version.
	 * Primarily for custom/community presets that need a specific image.
	 */
	baseImage?: string;
	/**
	 * Linux distribution flavor for the (Node) base image. The generator
	 * combines this with the project's resolved Node major version to
	 * produce a valid tag: `alpine` -> `node:<major>-alpine`, `debian` ->
	 * `node:<major>`. Defaults to `alpine` when unset. Lets presets pick a
	 * distro without hardcoding (and thus pinning) the Node version.
	 */
	baseVariant?: "alpine" | "debian";
	multiStage?: boolean;
	security?: { enabled: boolean };
	healthCheck?: { enabled: boolean };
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
const production = {
	multiStage: true,
	security: { enabled: true },
	healthCheck: { enabled: true },
};

const presets: Record<string, PresetConfig> = {
	standard: {
		...production,
		name: "Standard",
		description: "Balanced configuration for most applications",
	},

	minimal: {
		...production,
		name: "Minimal",
		description: "Smallest image: Node without npm, trimmed dependencies",
		nodeOnly: true,
		trimDependencies: true,
	},

	secure: {
		...production,
		name: "Secure",
		description:
			"Read-only app without npm, capabilities or a way to gain rights",
		nodeOnly: true,
		locked: true,
	},

	"fast-startup": {
		...production,
		name: "Fast Startup",
		description: "Dependencies compiled in the image (Node 22 or later)",
		compileCache: true,
	},

	dev: {
		name: "Development",
		description: "Single-stage Debian image with the build tools",
		baseVariant: "debian",
		multiStage: false,
		security: { enabled: false },
		healthCheck: { enabled: false },
	},

	"multi-arch": {
		...production,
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
