"use strict";
const require_runtime = require("./_virtual/_rolldown/runtime.cjs");
const require_utils = require("./utils.cjs");
const require_version = require("./version.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
_opentelemetry_api = require_runtime.__toESM(_opentelemetry_api);
let events = require("events");
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
// src/instrumentation.ts
/** @knipignore */
const CURRENT_DATABASE = Symbol("opentelemetry.instrumentation-tedious.current-database");
const INJECTED_CTX = Symbol("opentelemetry.instrumentation-tedious.context-info-injected");
const PATCHED_METHODS = [
	"callProcedure",
	"execSql",
	"execSqlBatch",
	"execBulkLoad",
	"prepare",
	"execute"
];
function setDatabase(databaseName) {
	Object.defineProperty(this, CURRENT_DATABASE, {
		value: databaseName,
		writable: true
	});
}
var TediousInstrumentation = class TediousInstrumentation extends _opentelemetry_instrumentation.InstrumentationBase {
	static COMPONENT = "tedious";
	constructor(config = {}) {
		super(require_version.PACKAGE_NAME, require_version.PACKAGE_VERSION, config);
	}
	init() {
		return [new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition(TediousInstrumentation.COMPONENT, [">=1.11.0 <21"], (moduleExports) => {
			const ConnectionPrototype = moduleExports.Connection.prototype;
			for (const method of PATCHED_METHODS) {
				if ((0, _opentelemetry_instrumentation.isWrapped)(ConnectionPrototype[method])) this._unwrap(ConnectionPrototype, method);
				this._wrap(ConnectionPrototype, method, this._patchQuery(method, moduleExports));
			}
			if ((0, _opentelemetry_instrumentation.isWrapped)(ConnectionPrototype.connect)) this._unwrap(ConnectionPrototype, "connect");
			this._wrap(ConnectionPrototype, "connect", this._patchConnect);
			return moduleExports;
		}, (moduleExports) => {
			if (moduleExports === void 0) return;
			const ConnectionPrototype = moduleExports.Connection.prototype;
			for (const method of PATCHED_METHODS) this._unwrap(ConnectionPrototype, method);
			this._unwrap(ConnectionPrototype, "connect");
		})];
	}
	_patchConnect(original) {
		return function patchedConnect() {
			setDatabase.call(this, this.config?.options?.database);
			this.removeListener("databaseChange", setDatabase);
			this.on("databaseChange", setDatabase);
			this.once("end", () => {
				this.removeListener("databaseChange", setDatabase);
			});
			return original.apply(this, arguments);
		};
	}
	_buildTraceparent(span) {
		const sc = span.spanContext();
		return `00-${sc.traceId}-${sc.spanId}-0${Number(sc.traceFlags || _opentelemetry_api.TraceFlags.NONE).toString(16)}`;
	}
	/**
	* Fire a one-off `SET CONTEXT_INFO @opentelemetry_traceparent` on the same
	* connection. Marks the request with INJECTED_CTX so our patch skips it.
	*/
	_injectContextInfo(connection, tediousModule, traceparent) {
		return new Promise((resolve) => {
			try {
				const req = new tediousModule.Request("set context_info @opentelemetry_traceparent", (_err) => {
					resolve();
				});
				Object.defineProperty(req, INJECTED_CTX, { value: true });
				const buf = Buffer.from(traceparent, "utf8");
				req.addParameter("opentelemetry_traceparent", tediousModule.TYPES.VarBinary, buf, { length: buf.length });
				connection.execSql(req);
			} catch {
				resolve();
			}
		});
	}
	_shouldInjectFor(operation) {
		return operation === "execSql" || operation === "execSqlBatch" || operation === "callProcedure" || operation === "execute";
	}
	_patchQuery(operation, tediousModule) {
		return (originalMethod) => {
			const thisPlugin = this;
			function patchedMethod(request) {
				if (request?.[INJECTED_CTX]) return originalMethod.apply(this, arguments);
				if (!(request instanceof events.EventEmitter)) {
					thisPlugin._diag.warn(`Unexpected invocation of patched ${operation} method. Span not recorded`);
					return originalMethod.apply(this, arguments);
				}
				let procCount = 0;
				let statementCount = 0;
				const incrementStatementCount = () => statementCount++;
				const incrementProcCount = () => procCount++;
				const databaseName = this[CURRENT_DATABASE];
				const sql = ((request) => {
					if (request.sqlTextOrProcedure === "sp_prepare" && request.parametersByName?.stmt?.value) return request.parametersByName.stmt.value;
					return request.sqlTextOrProcedure;
				})(request);
				const attributes = {};
				const instanceName = this.config?.options?.instanceName;
				const dbNamespace = instanceName && databaseName ? `${instanceName}|${databaseName}` : databaseName;
				attributes[_opentelemetry_semantic_conventions.ATTR_DB_NAMESPACE] = dbNamespace;
				attributes[_opentelemetry_semantic_conventions.ATTR_DB_SYSTEM_NAME] = _opentelemetry_semantic_conventions.DB_SYSTEM_NAME_VALUE_MICROSOFT_SQL_SERVER;
				attributes[_opentelemetry_semantic_conventions.ATTR_DB_QUERY_TEXT] = sql;
				attributes[_opentelemetry_semantic_conventions.ATTR_DB_COLLECTION_NAME] = request.table;
				const operationName = require_utils.getOperationName(operation);
				if (operationName !== void 0) attributes[_opentelemetry_semantic_conventions.ATTR_DB_OPERATION_NAME] = operationName;
				if (operation === "callProcedure" && sql) attributes[_opentelemetry_semantic_conventions.ATTR_DB_STORED_PROCEDURE_NAME] = sql;
				attributes[_opentelemetry_semantic_conventions.ATTR_SERVER_ADDRESS] = this.config?.server;
				attributes[_opentelemetry_semantic_conventions.ATTR_SERVER_PORT] = this.config?.options?.port;
				const spanCollection = operation === "callProcedure" ? sql : request.table;
				const span = thisPlugin.tracer.startSpan(require_utils.getSpanName(operationName, dbNamespace, spanCollection, _opentelemetry_semantic_conventions.DB_SYSTEM_NAME_VALUE_MICROSOFT_SQL_SERVER), {
					kind: _opentelemetry_api.SpanKind.CLIENT,
					attributes
				});
				const endSpan = require_utils.once((err) => {
					request.removeListener("done", incrementStatementCount);
					request.removeListener("doneInProc", incrementStatementCount);
					request.removeListener("doneProc", incrementProcCount);
					request.removeListener("error", endSpan);
					this.removeListener("end", endSpan);
					span.setAttribute("tedious.procedure_count", procCount);
					span.setAttribute("tedious.statement_count", statementCount);
					if (err) {
						span.setStatus({
							code: _opentelemetry_api.SpanStatusCode.ERROR,
							message: err.message
						});
						const errorType = err?.constructor?.name ?? "Error";
						span.setAttribute(_opentelemetry_semantic_conventions.ATTR_ERROR_TYPE, errorType);
						const statusCode = err.number != null ? String(err.number) : err.code;
						if (statusCode) span.setAttribute(_opentelemetry_semantic_conventions.ATTR_DB_RESPONSE_STATUS_CODE, statusCode);
					}
					span.end();
				});
				request.on("done", incrementStatementCount);
				request.on("doneInProc", incrementStatementCount);
				request.on("doneProc", incrementProcCount);
				request.once("error", endSpan);
				this.on("end", endSpan);
				if (typeof request.callback === "function") thisPlugin._wrap(request, "callback", thisPlugin._patchCallbackQuery(endSpan));
				else thisPlugin._diag.error("Expected request.callback to be a function");
				const runUserRequest = () => {
					return _opentelemetry_api.context.with(_opentelemetry_api.trace.setSpan(_opentelemetry_api.context.active(), span), originalMethod, this, ...arguments);
				};
				if (!(thisPlugin.getConfig().enableTraceContextPropagation && thisPlugin._shouldInjectFor(operation))) return runUserRequest();
				const traceparent = thisPlugin._buildTraceparent(span);
				thisPlugin._injectContextInfo(this, tediousModule, traceparent).finally(runUserRequest);
			}
			Object.defineProperty(patchedMethod, "length", {
				value: originalMethod.length,
				writable: false
			});
			return patchedMethod;
		};
	}
	_patchCallbackQuery(endSpan) {
		return (originalCallback) => {
			return function(err, rowCount, rows) {
				endSpan(err);
				return originalCallback.apply(this, arguments);
			};
		};
	}
};
exports.INJECTED_CTX = INJECTED_CTX;
exports.TediousInstrumentation = TediousInstrumentation;

//# sourceMappingURL=instrumentation.cjs.map