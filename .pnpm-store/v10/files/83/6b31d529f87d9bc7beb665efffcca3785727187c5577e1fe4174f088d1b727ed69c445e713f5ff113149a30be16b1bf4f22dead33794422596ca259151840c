let _opentelemetry_api = require("@opentelemetry/api");
// src/SdkConfigProvider.ts
const EMPTY_CONFIG_PROPERTIES = Object.freeze({});
/**
* The schema types a config node as an object, but the parsed file is only as
* good as its input. Callers index the returned node, so anything that is not a
* mapping is reported as absent, with a warning naming the node.
*/
function asConfigProperties(node, path) {
	if (node === void 0 || node === null) return EMPTY_CONFIG_PROPERTIES;
	if (typeof node !== "object" || Array.isArray(node)) {
		_opentelemetry_api.diag.warn(`declarative config node "${path}" is not a mapping, ignoring it: got ${Array.isArray(node) ? "array" : typeof node}`);
		return EMPTY_CONFIG_PROPERTIES;
	}
	return node;
}
/**
* A {@link ConfigProvider} over a parsed {@link ConfigurationModel}. Exposes the
* `instrumentation/development` node; per-instrumentation config lives at
* `.js.<name>` and shared config at `.general`.
*/
var SdkConfigProvider = class {
	_instrumentationConfig;
	constructor(config) {
		this._instrumentationConfig = config["instrumentation/development"];
	}
	getInstrumentationConfig(name) {
		return asConfigProperties(this._instrumentationConfig?.js?.[name], `instrumentation/development.js.${name}`);
	}
	getGeneralInstrumentationConfig() {
		return asConfigProperties(this._instrumentationConfig?.general, "instrumentation/development.general");
	}
	getInstrumentationConfigRoot() {
		return asConfigProperties(this._instrumentationConfig, "instrumentation/development");
	}
};
/**
* Build a {@link ConfigProvider} from a parsed configuration model.
*/
function createConfigProvider(config) {
	return new SdkConfigProvider(config);
}
exports.EMPTY_CONFIG_PROPERTIES = EMPTY_CONFIG_PROPERTIES;
exports.createConfigProvider = createConfigProvider;

//# sourceMappingURL=SdkConfigProvider.cjs.map