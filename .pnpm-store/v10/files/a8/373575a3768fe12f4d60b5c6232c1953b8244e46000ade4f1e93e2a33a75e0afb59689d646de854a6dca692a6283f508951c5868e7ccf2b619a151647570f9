"use strict";
// src/utils.ts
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
* @returns the database query being executed.
*/
function getDbQueryText(query) {
	if (typeof query === "string") return query;
	else return query.sql;
}
function getDbValues(query, values) {
	if (typeof query === "string") return arrayStringifyHelper(values);
	else return arrayStringifyHelper(values || query.values);
}
/**
* The span name SHOULD be set to a low cardinality value
* representing the statement executed on the database.
*
* TODO: revisit span name based on https://github.com/open-telemetry/semantic-conventions/blob/v1.33.0/docs/database/database-spans.md#name
*
* @returns SQL statement without variable arguments or SQL verb
*/
function getSpanName(query) {
	const rawQuery = typeof query === "object" ? query.sql : query;
	const firstSpace = rawQuery?.indexOf(" ");
	if (typeof firstSpace === "number" && firstSpace !== -1) return rawQuery?.substring(0, firstSpace);
	return rawQuery;
}
function arrayStringifyHelper(arr) {
	if (arr) return `[${arr.toString()}]`;
	return "";
}
function getPoolName(pool) {
	const c = pool.config.connectionConfig;
	let poolName = "";
	poolName += c.host ? `host: '${c.host}', ` : "";
	poolName += c.port ? `port: ${c.port}, ` : "";
	poolName += c.database ? `database: '${c.database}', ` : "";
	poolName += c.user ? `user: '${c.user}'` : "";
	if (!c.user) poolName = poolName.substring(0, poolName.length - 2);
	return poolName.trim();
}
exports.arrayStringifyHelper = arrayStringifyHelper;
exports.getConfig = getConfig;
exports.getDbQueryText = getDbQueryText;
exports.getDbValues = getDbValues;
exports.getPoolName = getPoolName;
exports.getSpanName = getSpanName;

//# sourceMappingURL=utils.cjs.map