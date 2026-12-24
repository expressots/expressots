const require_runtime = require("./_virtual/_rolldown/runtime.cjs");
let yaml = require("yaml");
let _opentelemetry_core = require("@opentelemetry/core");
yaml = require_runtime.__toESM(yaml);
// src/utils.ts
/**
* Handle (Environment) variable substitution per
* https://opentelemetry.io/docs/specs/otel/configuration/data-model/#environment-variable-substitution
*
* This changes the yaml.Document in-place.
* This must work with a yaml.Document, rather than a raw JS object from
* `yaml.parse()`, to distinguish between `foo: ${BAR}` and `foo: "${BAR}"`.
*
* Exported for testing.
*/
function substituteEnvVars(doc) {
	yaml.visit(doc, { Scalar: (key, node, _path) => {
		if (key === "key") return;
		if (typeof node.value !== "string") return;
		let subbed = envVarSubst(node.value);
		if (subbed !== node.value && node.type === yaml.Scalar.PLAIN) subbed = yamlScalarCoerce(subbed);
		node.value = subbed;
	} });
}
const ENV_SUBSTITUTION_RE = /^([a-zA-Z_][a-zA-Z0-9_]*)(?::-([^\n}]*))?$/;
/**
* Do environment variable substitution for the given string value.
*/
function envVarSubst(s) {
	const chunks = s.split(/(\$\$)/);
	for (let i = 0; i < chunks.length; ++i) {
		if (i % 2 === 1) {
			chunks[i] = "$";
			continue;
		}
		const SUBSTITUTION_REF_RE = /\$\{(?:env:)?([^}]+)\}/g;
		let chunk = "";
		let lastIndex = 0;
		let match;
		while ((match = SUBSTITUTION_REF_RE.exec(chunks[i])) !== null) {
			chunk += chunks[i].slice(lastIndex, match.index);
			const envMatch = ENV_SUBSTITUTION_RE.exec(match[1]);
			if (!envMatch) throw new Error(`parse error: invalid env var substitution: ${match[0]}`);
			const envName = envMatch[1];
			const defaultValue = envMatch[2] ?? "";
			chunk += (0, _opentelemetry_core.getStringFromEnv)(envName) || defaultValue;
			lastIndex = SUBSTITUTION_REF_RE.lastIndex;
		}
		chunk += chunks[i].slice(lastIndex);
		chunks[i] = chunk;
	}
	return chunks.join("");
}
/**
* Re-interpret a string value from env var substitution as a possible
* YAML number, boolean, or null value.
*
* If the interpreted value is any other type, we return the original
* string:
* - sequences and  mappings may not result from env var substitution, per the spec
* - a re-parsed YAML string normalizes whitespace, which we do not want
*/
function yamlScalarCoerce(value) {
	let coerced;
	try {
		coerced = yaml.parse(value, { version: "1.2" });
	} catch {
		return value;
	}
	const type = typeof coerced;
	if (coerced === null || type === "number" || type === "boolean") return coerced;
	else return value;
}
exports.substituteEnvVars = substituteEnvVars;

//# sourceMappingURL=utils.cjs.map