"use strict";
// src/utils.ts
/**
* Returns the `db.operation.name` value for a given tedious method.
*
* - `callProcedure` → `"EXECUTE"`
* - `execBulkLoad`  → `"BULK INSERT"`
* - everything else → the method name as-is (e.g. `"execSql"`, `"prepare"`)
*/
function getOperationName(tediousMethod) {
	if (tediousMethod === "callProcedure") return "EXECUTE";
	if (tediousMethod === "execBulkLoad") return "BULK INSERT";
	return tediousMethod;
}
/**
*   {db.operation.name} {target}
*   {db.operation.name}
*   {target}
*   {db.system.name}
*
* where {target} resolves to db.collection.name first, then db.namespace.
*/
function getSpanName(operationName, db, collection, dbSystemName) {
	const target = collection ?? db;
	if (operationName && target) return `${operationName} ${target}`;
	if (operationName) return operationName;
	if (target) return target;
	return dbSystemName;
}
const once = (fn) => {
	let called = false;
	return (...args) => {
		if (called) return;
		called = true;
		return fn(...args);
	};
};
exports.getOperationName = getOperationName;
exports.getSpanName = getSpanName;
exports.once = once;

//# sourceMappingURL=utils.cjs.map