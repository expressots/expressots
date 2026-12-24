// src/readDeclarativeConfig.ts
function isPlainObject(val) {
	return typeof val === "object" && val !== null && !Array.isArray(val);
}
/**
* Merge `overlay` over `base`, recursing into plain objects. Returns new objects
* throughout, so neither argument is mutated.
*/
function deepMerge(base, overlay) {
	const result = isPlainObject(base) ? { ...base } : {};
	for (const [key, val] of Object.entries(overlay)) result[key] = isPlainObject(val) ? deepMerge(result[key], val) : val;
	return result;
}
/**
* Lookup a property in a plain object, where `lookup` is a dotted path. Returns
* `undefined` when the path does not exist. For example:
*
*   > dottedGet({ foo: { bar: { baz: 42 } } }, 'foo.bar.baz');
*   42
*/
function dottedGet(obj, lookup) {
	let result = obj;
	for (const key of lookup.split(".")) if (isPlainObject(result) && Object.hasOwn(result, key)) result = result[key];
	else return;
	return result;
}
function isNumber(val) {
	return typeof val === "number" && !Number.isNaN(val);
}
function isArrayOf(arr, isElement) {
	return Array.isArray(arr) && arr.every(isElement);
}
/** Flattens all keys of a nested object into dotted string paths. */
function flattenedKeys(node, prefix = "") {
	return Object.keys(node).reduce((acc, key) => {
		const currPath = prefix ? `${prefix}.${key}` : key;
		const val = node[key];
		if (isPlainObject(val)) acc.push(...flattenedKeys(val, currPath));
		else acc.push(currPath);
		return acc;
	}, []);
}
/**
* Strip nullish values, recursing into plain objects and dropping any object
* left empty. A reader builds nested fields as object literals, so an unset
* property arrives as an `undefined` leaf that must not overwrite the current
* config.
*/
function pruneNullish(node) {
	const pruned = {};
	for (const [key, val] of Object.entries(node)) {
		if (val == null) continue;
		if (isPlainObject(val)) {
			const nested = pruneNullish(val);
			if (Object.keys(nested).length > 0) pruned[key] = nested;
		} else pruned[key] = val;
	}
	return pruned;
}
/** A {@link ConfigPropertiesReader} over one node, recording which paths were read. */
var NodeReader = class {
	_node;
	_prefix;
	_readPaths;
	_diag;
	constructor(node, prefix, readPaths, diag) {
		this._node = node;
		this._prefix = prefix;
		this._readPaths = readPaths;
		this._diag = diag;
	}
	getBoolean(path) {
		return this._read(path, "\"boolean\"", (val) => typeof val === "boolean");
	}
	getString(path) {
		return this._read(path, "\"string\"", (val) => typeof val === "string");
	}
	getNumber(path) {
		return this._read(path, "\"number\"", isNumber);
	}
	getStringArray(path) {
		return this._read(path, "array of strings", (val) => isArrayOf(val, (el) => typeof el === "string"));
	}
	getBooleanArray(path) {
		return this._read(path, "array of booleans", (val) => isArrayOf(val, (el) => typeof el === "boolean"));
	}
	getNumberArray(path) {
		return this._read(path, "array of numbers", (val) => isArrayOf(val, isNumber));
	}
	_read(path, expected, valid) {
		const propName = `${this._prefix}.${path}`;
		this._readPaths.add(propName);
		const val = dottedGet(this._node, path);
		if (val === void 0 || val === null) return;
		if (!valid(val)) {
			const got = expected.startsWith("\"") ? `, got "${typeof val}"` : "";
			this._diag?.warn(`unexpected type for declarative config property "${propName}": expected ${expected}${got}`);
			return;
		}
		return val;
	}
};
/**
* Read an instrumentation's declarative config and map it onto config fields.
*
* Builds typed readers over the instrumentation's own node and the shared
* `general` node, passes them to `reader`, and returns a partial config to merge
* over the current one. Nested fields are deep-merged with `currentConfig`, so
* declarative config that sets one leaf does not drop sibling leaves set in
* code. Reading never throws (a reader error is caught and warned), because
* `setConfigProvider()` must not. Properties the instrumentation owns but the
* reader did not read are reported together as unhandled.
*
* ```ts
* setConfigProvider(configProvider: ConfigProvider): void {
*   const config = readDeclarativeConfig({
*     configProvider,
*     instrumentationName: this.instrumentationName,
*     generalDomains: ['http'],
*     currentConfig: this.getConfig() as Record<string, unknown>,
*     diag: this._diag,
*     reader: (own, general): Partial<MyConfig> => ({
*       redactedQueryParams: own.getStringArray('redacted_query_params'),
*     }),
*   });
*   if (Object.keys(config).length > 0) {
*     this.setConfig({ ...this.getConfig(), ...config });
*   }
* }
* ```
*/
function readDeclarativeConfig(opts) {
	const ownPrefix = `instrumentation/development.js.${opts.instrumentationName}`;
	const generalPrefix = "instrumentation/development.general";
	const ownNode = opts.configProvider.getInstrumentationConfig(opts.instrumentationName);
	const generalNode = opts.configProvider.getGeneralInstrumentationConfig();
	const readPaths = /* @__PURE__ */ new Set();
	let partial;
	try {
		partial = opts.reader(new NodeReader(ownNode, ownPrefix, readPaths, opts.diag), new NodeReader(generalNode, generalPrefix, readPaths, opts.diag));
	} catch (err) {
		opts.diag?.warn(`error reading declarative config: ${err}`);
		return {};
	}
	const config = pruneNullish(partial);
	const current = opts.currentConfig;
	if (current) {
		for (const [key, val] of Object.entries(config)) if (isPlainObject(val)) config[key] = deepMerge(current[key], val);
	}
	const ownedPropNames = flattenedKeys(ownNode, ownPrefix);
	for (const domain of opts.generalDomains ?? []) {
		const subtree = dottedGet(generalNode, domain);
		if (isPlainObject(subtree)) ownedPropNames.push(...flattenedKeys(subtree, `${generalPrefix}.${domain}`));
	}
	const unhandledPropNames = ownedPropNames.filter((k) => !readPaths.has(k));
	if (unhandledPropNames.length > 0) opts.diag?.warn(`unhandled declarative configuration properties: ${JSON.stringify(unhandledPropNames)}`);
	return config;
}
exports.readDeclarativeConfig = readDeclarativeConfig;

//# sourceMappingURL=readDeclarativeConfig.cjs.map