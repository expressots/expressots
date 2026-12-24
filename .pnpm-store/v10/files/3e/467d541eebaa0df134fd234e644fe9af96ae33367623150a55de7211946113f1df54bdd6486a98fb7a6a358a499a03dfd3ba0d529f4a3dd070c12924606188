// src/detectors/platform/node/utils.ts
const normalizeArch = (nodeArchString) => {
	switch (nodeArchString) {
		case "arm": return "arm32";
		case "ppc": return "ppc32";
		case "x64": return "amd64";
		default: return nodeArchString;
	}
};
const normalizeType = (nodePlatform) => {
	switch (nodePlatform) {
		case "sunos": return "solaris";
		case "win32": return "windows";
		default: return nodePlatform;
	}
};
exports.normalizeArch = normalizeArch;
exports.normalizeType = normalizeType;

//# sourceMappingURL=utils.cjs.map