"use strict";
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
// src/utils.ts
/**
* Get an Attributes map from a mysql connection config object
*
* @param config ConnectionConfig
*/
function getConnectionAttributes(config) {
	const { host, port, database } = getConfig(config);
	const attrs = {};
	attrs[_opentelemetry_semantic_conventions.ATTR_DB_NAMESPACE] = database;
	const portNumber = parseInt(port, 10);
	attrs[_opentelemetry_semantic_conventions.ATTR_SERVER_ADDRESS] = host;
	if (!isNaN(portNumber)) attrs[_opentelemetry_semantic_conventions.ATTR_SERVER_PORT] = portNumber;
	return attrs;
}
function getConfig(config) {
	const { host, port, database, user } = config && config.connectionConfig || config || {};
	return {
		host,
		port,
		database,
		user
	};
}
/**
* Conjures up the value for the db.query.text attribute from a SQL query.
* Parameter values are never added to the query text.
*/
function getQueryText(query, maskStatement = false, maskStatementHook = defaultMaskingHook) {
	const querySql = typeof query === "string" ? query : query.sql;
	try {
		return maskStatement ? maskStatementHook(querySql) : querySql;
	} catch (e) {
		return "Could not determine the query due to an error in masking or formatting";
	}
}
/**
* Replaces numeric values and quoted strings in the query with placeholders ('?').
*
* - `\b\d+\b`: Matches whole numbers (integers) and replaces them with '?'.
* - `(["'])(?:(?=(\\?))\2.)*?\1`:
*   - Matches quoted strings (both single `'` and double `"` quotes).
*   - Uses a lookahead `(?=(\\?))` to detect an optional backslash without consuming it immediately.
*   - Captures the optional backslash `\2` and ensures escaped quotes inside the string are handled correctly.
*   - Ensures that only complete quoted strings are replaced with '?'.
*
* This prevents accidental replacement of escaped quotes within strings and ensures that the
* query structure remains intact while masking sensitive data.
*/
function defaultMaskingHook(query) {
	return query.replace(/\b\d+\b/g, "?").replace(/(["'])(?:(?=(\\?))\2.)*?\1/g, "?");
}
/**
* The span name SHOULD be set to a low cardinality value
* representing the statement executed on the database.
*
* @returns SQL statement without variable arguments or SQL verb
*/
function getSpanName(query) {
	const rawQuery = typeof query === "object" ? query.sql : query;
	const firstSpace = rawQuery?.indexOf(" ");
	if (typeof firstSpace === "number" && firstSpace !== -1) return rawQuery?.substring(0, firstSpace);
	return rawQuery;
}
const once = (fn) => {
	let called = false;
	return (...args) => {
		if (called) return;
		called = true;
		return fn(...args);
	};
};
function getConnectionPrototypeToInstrument(connection) {
	const connectionPrototype = connection.prototype;
	const basePrototype = Object.getPrototypeOf(connectionPrototype);
	if (typeof basePrototype?.query === "function" && typeof basePrototype?.execute === "function") return basePrototype;
	return connectionPrototype;
}
exports.getConnectionAttributes = getConnectionAttributes;
exports.getConnectionPrototypeToInstrument = getConnectionPrototypeToInstrument;
exports.getQueryText = getQueryText;
exports.getSpanName = getSpanName;
exports.once = once;

//# sourceMappingURL=utils.cjs.map