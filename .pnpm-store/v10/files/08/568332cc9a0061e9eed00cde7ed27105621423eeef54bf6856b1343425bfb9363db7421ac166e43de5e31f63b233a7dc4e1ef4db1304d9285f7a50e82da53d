const require_runtime = require("./_virtual/_rolldown/runtime.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_core = require("@opentelemetry/core");
let fs = require("fs");
let yaml = require("yaml");
const require_utils = require("./utils.cjs");
const require_validator$1 = require("./generated/validator.cjs");
fs = require_runtime.__toESM(fs);
yaml = require_runtime.__toESM(yaml);
// src/parse.ts
const validateConfig = require_validator$1.default;
const SUPPORTED_FILE_FORMAT_MAJOR = 1;
const SUPPORTED_FILE_FORMAT_MINOR = 2;
function validateFileFormat(fileFormat, source) {
	const errPrefix = source ? `${source}: ` : "";
	if (typeof fileFormat !== "string" || fileFormat.length === 0) throw new Error(`${errPrefix}Unsupported file_format: "${fileFormat}". Expected a "MAJOR.MINOR" version string.`);
	const parts = fileFormat.split("-", 1)[0].split(".");
	const major = Number(parts[0]);
	const minor = parts.length > 1 ? Number(parts[1]) : 0;
	if (!Number.isInteger(major) || !Number.isInteger(minor)) throw new Error(`${errPrefix}Unsupported file_format: "${fileFormat}". Expected "MAJOR.MINOR" version numbers.`);
	if (major !== SUPPORTED_FILE_FORMAT_MAJOR) throw new Error(`${errPrefix}Unsupported file_format: "${fileFormat}". This SDK supports schema version ${SUPPORTED_FILE_FORMAT_MAJOR}.x.`);
	if (minor > SUPPORTED_FILE_FORMAT_MINOR) _opentelemetry_api.diag.warn(`${errPrefix}Configuration file_format "${fileFormat}" has a newer minor version than this SDK supports (${SUPPORTED_FILE_FORMAT_MAJOR}.${SUPPORTED_FILE_FORMAT_MINOR}); some settings may be ignored.`);
}
function parseConfigFile(configFile) {
	return parseConfig({
		configYaml: fs.readFileSync(configFile, "utf8"),
		source: configFile
	});
}
function parseConfig(opts) {
	const doc = yaml.parseDocument(opts.configYaml, { version: "1.2" });
	require_utils.substituteEnvVars(doc);
	const processed = doc.toJS();
	validateFileFormat(processed?.file_format, opts.source);
	if (!validateConfig(processed)) {
		let detail;
		if (!validateConfig.errors) detail = "unknown error";
		else if (validateConfig.errors.length === 1) {
			const err = validateConfig.errors[0];
			detail = `${err.instancePath} ${err.message}`;
		} else {
			const sep = "\n  ";
			detail = sep + validateConfig.errors.map((e) => `${e.instancePath} ${e.message}`).join(sep);
		}
		const errPrefix = opts.source ? `${opts.source}: ` : "";
		throw new Error(`Invalid OpenTelemetry config file: ${errPrefix}${detail}`);
	}
	const data = processed;
	delete data["file_format"];
	return data;
}
/**
* Merge attributes from `resource.attributes` and `resource.attributes_list`
* (comma-separated key=value pairs) into an `AttributeNameValue[]` array.
* Entries already in `resource.attributes` taking precedence.
*
* Note: The returned array might not be a copy, so it should not be mutated.
*/
function mergeResourceAttributesConfig(attributes, attributes_list) {
	if (!attributes_list) return attributes;
	const mergedAttrs = attributes ? attributes.slice() : [];
	const existingNames = new Set(mergedAttrs.map((a) => a.name));
	let discard = false;
	const listAttrs = {};
	for (const pair of attributes_list.split(",")) {
		if (pair.trim() === "") continue;
		const parts = pair.split("=");
		if (parts.length !== 2) {
			_opentelemetry_api.diag.warn(`Invalid format for resource.attributes_list entry "${pair}": expected key=value with '=' percent-encoded in keys/values. Discarding all entries.`);
			discard = true;
			break;
		}
		const rawName = parts[0].trim();
		const rawValue = parts[1].trim();
		if (rawName === "") {
			_opentelemetry_api.diag.warn(`Empty attribute name in resource.attributes_list entry "${pair}". Discarding all entries.`);
			discard = true;
			break;
		}
		try {
			listAttrs[decodeURIComponent(rawName)] = decodeURIComponent(rawValue);
		} catch (e) {
			_opentelemetry_api.diag.warn(`Failed to percent-decode resource.attributes_list entry "${pair}", discarding all entries: ${e}`);
			discard = true;
			break;
		}
	}
	if (!discard) {
		for (const [name, value] of Object.entries(listAttrs)) if (!existingNames.has(name)) mergedAttrs.push({
			name,
			value,
			type: "string"
		});
	}
	return mergedAttrs;
}
/**
* Merge headers from `headers` and `headers_list` (comma-separated key=value
* pairs) into a record. Entries in `headers` take precedence.
*/
function mergeHeadersConfig(headers, headers_list) {
	if (!headers && !headers_list) return;
	const mergedHeaders = (0, _opentelemetry_core.parseKeyPairsIntoRecord)(headers_list ?? void 0);
	headers?.forEach((header) => {
		if (header.value !== null) mergedHeaders[header.name] = header.value;
	});
	return mergedHeaders;
}
/**
* Merge propagator.composite_list (comma-separated propagator names) into
* propagator.composite, with entries already in composite taking precedence.
* Merge TextMapPropagator configs from `propagator.composite` and `propagator.composite_list`
* (comma-separated names) into a `TextMapPropagator[]` array.
* Entries already in `propagator.composite` taking precedence.
*
* Note: The returned array might not be a copy, so it should not be mutated.
*/
function mergePropagatorCompositeConfig(composite, composite_list) {
	if (!composite_list) return composite;
	const mergedComposite = composite ? composite.slice() : [];
	const existingNames = new Set(mergedComposite.map((c) => Object.keys(c)[0]));
	for (const name of composite_list.split(",")) {
		const trimmed = name.trim();
		if (trimmed && !existingNames.has(trimmed)) {
			mergedComposite.push({ [trimmed]: null });
			existingNames.add(trimmed);
		}
	}
	return mergedComposite;
}
exports.mergeHeadersConfig = mergeHeadersConfig;
exports.mergePropagatorCompositeConfig = mergePropagatorCompositeConfig;
exports.mergeResourceAttributesConfig = mergeResourceAttributesConfig;
exports.parseConfig = parseConfig;
exports.parseConfigFile = parseConfigFile;

//# sourceMappingURL=parse.cjs.map