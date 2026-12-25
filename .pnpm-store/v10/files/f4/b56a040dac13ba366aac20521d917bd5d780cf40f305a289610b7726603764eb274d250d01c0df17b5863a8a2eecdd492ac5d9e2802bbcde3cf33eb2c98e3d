import { getConnectionAttributes, getConnectionPrototypeToInstrument, getQueryText, getSpanName, once } from "./utils.mjs";
import { PACKAGE_NAME, PACKAGE_VERSION } from "./version.mjs";
import * as api from "@opentelemetry/api";
import { InstrumentationBase, InstrumentationNodeModuleDefinition, InstrumentationNodeModuleFile, isWrapped, safeExecuteInTheMiddle } from "@opentelemetry/instrumentation";
import { addSqlCommenterComment } from "@opentelemetry/sql-common";
import { ATTR_DB_QUERY_TEXT, ATTR_DB_SYSTEM_NAME, DB_SYSTEM_NAME_VALUE_MYSQL } from "@opentelemetry/semantic-conventions";
// src/instrumentation.ts
/** @knipignore */
const supportedVersions = [">=1.4.2 <4"];
var MySQL2Instrumentation = class extends InstrumentationBase {
	constructor(config = {}) {
		super(PACKAGE_NAME, PACKAGE_VERSION, config);
	}
	init() {
		const patch = (ConnectionPrototype) => {
			if (isWrapped(ConnectionPrototype.query)) this._unwrap(ConnectionPrototype, "query");
			this._wrap(ConnectionPrototype, "query", this._patchQuery(false));
			if (isWrapped(ConnectionPrototype.execute)) this._unwrap(ConnectionPrototype, "execute");
			this._wrap(ConnectionPrototype, "execute", this._patchQuery(true));
		};
		const unpatch = (ConnectionPrototype) => {
			this._unwrap(ConnectionPrototype, "query");
			this._unwrap(ConnectionPrototype, "execute");
		};
		return [new InstrumentationNodeModuleDefinition("mysql2", supportedVersions, void 0, void 0, [new InstrumentationNodeModuleFile("mysql2/lib/connection.js", supportedVersions, (moduleExports) => {
			const ConnectionPrototype = getConnectionPrototypeToInstrument(moduleExports);
			patch(ConnectionPrototype);
			return moduleExports;
		}, (moduleExports) => {
			if (moduleExports === void 0) return;
			const ConnectionPrototype = getConnectionPrototypeToInstrument(moduleExports);
			unpatch(ConnectionPrototype);
		})])];
	}
	_patchQuery(isPrepared) {
		return (originalQuery) => {
			const thisPlugin = this;
			return function query(query, _valuesOrCallback, _callback) {
				const { maskStatement, maskStatementHook, responseHook } = thisPlugin.getConfig();
				const attributes = getConnectionAttributes(this.config);
				const dbQueryText = getQueryText(query, maskStatement, maskStatementHook);
				attributes[ATTR_DB_SYSTEM_NAME] = DB_SYSTEM_NAME_VALUE_MYSQL;
				attributes[ATTR_DB_QUERY_TEXT] = dbQueryText;
				const span = thisPlugin.tracer.startSpan(getSpanName(query), {
					kind: api.SpanKind.CLIENT,
					attributes
				});
				if (!isPrepared && thisPlugin.getConfig().addSqlCommenterCommentToQueries) arguments[0] = query = typeof query === "string" ? addSqlCommenterComment(span, query) : Object.assign(query, { sql: addSqlCommenterComment(span, query.sql) });
				const endSpan = once((err, results) => {
					if (err) span.setStatus({
						code: api.SpanStatusCode.ERROR,
						message: err.message
					});
					else if (typeof responseHook === "function") safeExecuteInTheMiddle(() => {
						responseHook(span, { queryResults: results });
					}, (err) => {
						if (err) thisPlugin._diag.warn("Failed executing responseHook", err);
					}, true);
					span.end();
				});
				if (arguments.length === 1) {
					if (typeof query.onResult === "function") thisPlugin._wrap(query, "onResult", thisPlugin._patchCallbackQuery(endSpan));
					const streamableQuery = originalQuery.apply(this, arguments);
					streamableQuery.once("error", (err) => {
						endSpan(err);
					}).once("result", (results) => {
						endSpan(void 0, results);
					});
					return streamableQuery;
				}
				if (typeof arguments[1] === "function") thisPlugin._wrap(arguments, 1, thisPlugin._patchCallbackQuery(endSpan));
				else if (typeof arguments[2] === "function") thisPlugin._wrap(arguments, 2, thisPlugin._patchCallbackQuery(endSpan));
				return originalQuery.apply(this, arguments);
			};
		};
	}
	_patchCallbackQuery(endSpan) {
		return (originalCallback) => {
			return function(err, results, fields) {
				endSpan(err, results);
				return originalCallback(...arguments);
			};
		};
	}
};
export { MySQL2Instrumentation };

//# sourceMappingURL=instrumentation.mjs.map