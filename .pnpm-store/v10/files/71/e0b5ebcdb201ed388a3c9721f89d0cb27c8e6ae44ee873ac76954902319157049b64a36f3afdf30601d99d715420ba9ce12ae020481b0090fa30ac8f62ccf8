const require_global_utils = require("../internal/global-utils.cjs");
const require_NoopConfigProvider = require("../NoopConfigProvider.cjs");
// src/api/config.ts
var ConfigAPI = class ConfigAPI {
	constructor() {}
	static getInstance() {
		if (!this._instance) this._instance = new ConfigAPI();
		return this._instance;
	}
	/**
	* Set the global ConfigProvider. The first registration wins; a later call is
	* ignored.
	*
	* @returns true if the provider was set, false if one was already registered.
	*/
	setGlobalConfigProvider(provider) {
		if (require_global_utils._global[require_global_utils.GLOBAL_CONFIG_API_KEY]) return false;
		require_global_utils._global[require_global_utils.GLOBAL_CONFIG_API_KEY] = require_global_utils.makeGetter(1, provider, require_NoopConfigProvider.NOOP_CONFIG_PROVIDER);
		return true;
	}
	/**
	* Returns the global ConfigProvider, or a no-op provider when none is
	* registered.
	*/
	getConfigProvider() {
		return require_global_utils._global[require_global_utils.GLOBAL_CONFIG_API_KEY]?.(1) ?? require_NoopConfigProvider.NOOP_CONFIG_PROVIDER;
	}
	/** Remove the global ConfigProvider. */
	disable() {
		delete require_global_utils._global[require_global_utils.GLOBAL_CONFIG_API_KEY];
	}
};
exports.ConfigAPI = ConfigAPI;

//# sourceMappingURL=config.cjs.map