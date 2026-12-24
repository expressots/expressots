import { GLOBAL_CONFIG_API_KEY, _global, makeGetter } from "../internal/global-utils.mjs";
import { NOOP_CONFIG_PROVIDER } from "../NoopConfigProvider.mjs";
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
		if (_global[GLOBAL_CONFIG_API_KEY]) return false;
		_global[GLOBAL_CONFIG_API_KEY] = makeGetter(1, provider, NOOP_CONFIG_PROVIDER);
		return true;
	}
	/**
	* Returns the global ConfigProvider, or a no-op provider when none is
	* registered.
	*/
	getConfigProvider() {
		return _global[GLOBAL_CONFIG_API_KEY]?.(1) ?? NOOP_CONFIG_PROVIDER;
	}
	/** Remove the global ConfigProvider. */
	disable() {
		delete _global[GLOBAL_CONFIG_API_KEY];
	}
};
export { ConfigAPI };

//# sourceMappingURL=config.mjs.map