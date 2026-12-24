"use strict";
// src/detectors/utils.ts
const CRIO = "crio-";
const CRI_CONTAINERD = "cri-containerd-";
const DOCKER = "docker-";
const HEX_STRING_REGEX = /^[a-f0-9]+$/i;
function truncatePrefix(lastSection, prefix) {
	return lastSection.substring(prefix.length);
}
function extractContainerIdFromLine(line) {
	if (!line) return;
	const sections = line.split("/");
	if (sections.length <= 1) return;
	let lastSection = sections[sections.length - 1];
	const colonIndex = lastSection.lastIndexOf(":");
	if (colonIndex !== -1) lastSection = lastSection.substring(colonIndex + 1);
	if (lastSection.startsWith("crio-")) lastSection = truncatePrefix(lastSection, CRIO);
	else if (lastSection.startsWith("docker-")) lastSection = truncatePrefix(lastSection, DOCKER);
	else if (lastSection.startsWith("cri-containerd-")) lastSection = truncatePrefix(lastSection, CRI_CONTAINERD);
	if (lastSection.includes(".")) lastSection = lastSection.split(".")[0];
	if (HEX_STRING_REGEX.test(lastSection)) return lastSection;
}
exports.CRIO = CRIO;
exports.CRI_CONTAINERD = CRI_CONTAINERD;
exports.DOCKER = DOCKER;
exports.HEX_STRING_REGEX = HEX_STRING_REGEX;
exports.extractContainerIdFromLine = extractContainerIdFromLine;
exports.truncatePrefix = truncatePrefix;

//# sourceMappingURL=utils.cjs.map