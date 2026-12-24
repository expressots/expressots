// src/NoopConfigProvider.ts
const EMPTY_CONFIG_PROPERTIES = Object.freeze({});
/**
* A {@link ConfigProvider} that yields empty configuration for every lookup, so
* instrumentations fall back to their constructor defaults.
*/
var NoopConfigProvider = class {
	getInstrumentationConfig(_name) {
		return EMPTY_CONFIG_PROPERTIES;
	}
	getGeneralInstrumentationConfig() {
		return EMPTY_CONFIG_PROPERTIES;
	}
	getInstrumentationConfigRoot() {
		return EMPTY_CONFIG_PROPERTIES;
	}
};
const NOOP_CONFIG_PROVIDER = new NoopConfigProvider();
export { EMPTY_CONFIG_PROPERTIES, NOOP_CONFIG_PROVIDER, NoopConfigProvider };

//# sourceMappingURL=NoopConfigProvider.mjs.map