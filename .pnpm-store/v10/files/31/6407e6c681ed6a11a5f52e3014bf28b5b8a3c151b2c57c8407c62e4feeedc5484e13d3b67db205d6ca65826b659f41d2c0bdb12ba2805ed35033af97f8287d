"use strict";
const require_semconv = require("./semconv.cjs");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
// src/utils.ts
const getFormatter = (runner) => {
	if (runner) {
		if (runner.client) {
			if (runner.client._formatQuery) return runner.client._formatQuery.bind(runner.client);
			else if (runner.client.SqlString) return runner.client.SqlString.format.bind(runner.client.SqlString);
		}
		if (runner.builder) return runner.builder.toString.bind(runner.builder);
	}
	return () => "<noop formatter>";
};
function otelExceptionFromKnexError(err, message) {
	if (!(err && err instanceof Error)) return err;
	return {
		message,
		code: err.code,
		stack: err.stack,
		name: err.name
	};
}
const systemMap = /* @__PURE__ */ new Map([["sqlite3", require_semconv.DB_SYSTEM_NAME_VALUE_SQLITE], ["pg", _opentelemetry_semantic_conventions.DB_SYSTEM_NAME_VALUE_POSTGRESQL]]);
const mapSystem = (knexSystem) => {
	return systemMap.get(knexSystem) || knexSystem;
};
const getName = (db, operation, table, system, server) => {
	return [operation, [db, table].filter(Boolean).join(".") || server].filter(Boolean).join(" ") || system || "knex.query";
};
const limitLength = (str, maxLength) => {
	if (typeof str === "string" && typeof maxLength === "number" && 0 < maxLength && maxLength < str.length) return str.substring(0, maxLength) + "..";
	return str;
};
/**
* Helpers to extract connection details from a Knex connectionString.
* When Knex is configured via `connection.connectionString` instead of
* explicit fields like `host`, `port`, and `database`, these values are
* embedded in the URL and must be parsed out.
* e.g. "postgres://user:pass@localhost:5432/mydb"
*/
const extractDatabaseFromConnectionString = (connectionString) => {
	if (!connectionString) return void 0;
	try {
		return new URL(connectionString).pathname?.replace(/^\//, "") || void 0;
	} catch {
		return;
	}
};
const extractHostFromConnectionString = (connectionString) => {
	if (!connectionString) return void 0;
	try {
		return new URL(connectionString).hostname || void 0;
	} catch {
		return;
	}
};
const extractPortFromConnectionString = (connectionString) => {
	if (!connectionString) return void 0;
	try {
		const port = new URL(connectionString).port;
		return port ? parseInt(port, 10) : void 0;
	} catch {
		return;
	}
};
const extractTableName = (builder) => {
	const table = builder?._single?.table;
	if (typeof table === "object") return extractTableName(table);
	return typeof table === "string" ? table : void 0;
};
exports.extractDatabaseFromConnectionString = extractDatabaseFromConnectionString;
exports.extractHostFromConnectionString = extractHostFromConnectionString;
exports.extractPortFromConnectionString = extractPortFromConnectionString;
exports.extractTableName = extractTableName;
exports.getFormatter = getFormatter;
exports.getName = getName;
exports.limitLength = limitLength;
exports.mapSystem = mapSystem;
exports.otelExceptionFromKnexError = otelExceptionFromKnexError;

//# sourceMappingURL=utils.cjs.map