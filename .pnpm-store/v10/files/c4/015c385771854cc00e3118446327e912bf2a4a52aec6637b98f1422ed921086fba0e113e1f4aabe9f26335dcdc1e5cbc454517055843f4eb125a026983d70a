"use strict";
const require_runtime = require("./_virtual/_rolldown/runtime.cjs");
const require_utils = require("./utils.cjs");
const require_version = require("./version.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
_opentelemetry_api = require_runtime.__toESM(_opentelemetry_api);
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
let _opentelemetry_sql_common = require("@opentelemetry/sql-common");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
// src/instrumentation.ts
/** @knipignore */
const supportedVersions = [">=1.4.2 <4"];
var MySQL2Instrumentation = class extends _opentelemetry_instrumentation.InstrumentationBase {
	constructor(config = {}) {
		super(require_version.PACKAGE_NAME, require_version.PACKAGE_VERSION, config);
	}
	init() {
		const patch = (ConnectionPrototype) => {
			if ((0, _opentelemetry_instrumentation.isWrapped)(ConnectionPrototype.query)) this._unwrap(ConnectionPrototype, "query");
			this._wrap(ConnectionPrototype, "query", this._patchQuery(false));
			if ((0, _opentelemetry_instrumentation.isWrapped)(ConnectionPrototype.execute)) this._unwrap(ConnectionPrototype, "execute");
			this._wrap(ConnectionPrototype, "execute", this._patchQuery(true));
		};
		const unpatch = (ConnectionPrototype) => {
			this._unwrap(ConnectionPrototype, "query");
			this._unwrap(ConnectionPrototype, "execute");
		};
		return [new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition("mysql2", supportedVersions, void 0, void 0, [new _opentelemetry_instrumentation.InstrumentationNodeModuleFile("mysql2/lib/connection.js", supportedVersions, (moduleExports) => {
			const ConnectionPrototype = require_utils.getConnectionPrototypeToInstrument(moduleExports);
			patch(ConnectionPrototype);
			return moduleExports;
		}, (moduleExports) => {
			if (moduleExports === void 0) return;
			const ConnectionPrototype = require_utils.getConnectionPrototypeToInstrument(moduleExports);
			unpatch(ConnectionPrototype);
		})])];
	}
	_patchQuery(isPrepared) {
		return (originalQuery) => {
			const thisPlugin = this;
			return function query(query, _valuesOrCallback, _callback) {
				const { maskStatement, maskStatementHook, responseHook } = thisPlugin.getConfig();
				const attributes = require_utils.getConnectionAttributes(this.config);
				const dbQueryText = require_utils.getQueryText(query, maskStatement, maskStatementHook);
				attributes[_opentelemetry_semantic_conventions.ATTR_DB_SYSTEM_NAME] = _opentelemetry_semantic_conventions.DB_SYSTEM_NAME_VALUE_MYSQL;
				attributes[_opentelemetry_semantic_conventions.ATTR_DB_QUERY_TEXT] = dbQueryText;
				const span = thisPlugin.tracer.startSpan(require_utils.getSpanName(query), {
					kind: _opentelemetry_api.SpanKind.CLIENT,
					attributes
				});
				if (!isPrepared && thisPlugin.getConfig().addSqlCommenterCommentToQueries) arguments[0] = query = typeof query === "string" ? (0, _opentelemetry_sql_common.addSqlCommenterComment)(span, query) : Object.assign(query, { sql: (0, _opentelemetry_sql_common.addSqlCommenterComment)(span, query.sql) });
				const endSpan = require_utils.once((err, results) => {
					if (err) span.setStatus({
						code: _opentelemetry_api.SpanStatusCode.ERROR,
						message: err.message
					});
					else if (typeof responseHook === "function") (0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => {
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
exports.MySQL2Instrumentation = MySQL2Instrumentation;

//# sourceMappingURL=instrumentation.cjs.map