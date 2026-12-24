"use strict";
const require_semconv = require("./semconv.cjs");
const require_version = require("./version.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
// src/instrumentation.ts
/** @knipignore */
const supportedVersions = [">=4.4.0 <5"];
var CassandraDriverInstrumentation = class extends _opentelemetry_instrumentation.InstrumentationBase {
	constructor(config = {}) {
		super(require_version.PACKAGE_NAME, require_version.PACKAGE_VERSION, config);
	}
	init() {
		return new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition("cassandra-driver", supportedVersions, (driverModule) => {
			const Client = driverModule.Client.prototype;
			if ((0, _opentelemetry_instrumentation.isWrapped)(Client["_execute"])) this._unwrap(Client, "_execute");
			if ((0, _opentelemetry_instrumentation.isWrapped)(Client.batch)) this._unwrap(Client, "batch");
			if ((0, _opentelemetry_instrumentation.isWrapped)(Client.stream)) this._unwrap(Client, "stream");
			this._wrap(Client, "_execute", this._getPatchedExecute());
			this._wrap(Client, "batch", this._getPatchedBatch());
			this._wrap(Client, "stream", this._getPatchedStream());
			return driverModule;
		}, (driverModule) => {
			const Client = driverModule.Client.prototype;
			if ((0, _opentelemetry_instrumentation.isWrapped)(Client["_execute"])) this._unwrap(Client, "_execute");
			if ((0, _opentelemetry_instrumentation.isWrapped)(Client.batch)) this._unwrap(Client, "batch");
			if ((0, _opentelemetry_instrumentation.isWrapped)(Client.stream)) this._unwrap(Client, "stream");
		}, [new _opentelemetry_instrumentation.InstrumentationNodeModuleFile("cassandra-driver/lib/request-execution.js", supportedVersions, (execution) => {
			if ((0, _opentelemetry_instrumentation.isWrapped)(execution.prototype["_sendOnConnection"])) this._unwrap(execution.prototype, "_sendOnConnection");
			this._wrap(execution.prototype, "_sendOnConnection", this._getPatchedSendOnConnection());
			return execution;
		}, (execution) => {
			if (execution === void 0) return;
			this._unwrap(execution.prototype, "_sendOnConnection");
		})]);
	}
	_getMaxQueryLength() {
		return this.getConfig().maxQueryLength ?? 65536;
	}
	_shouldIncludeDbStatement() {
		return this.getConfig().enhancedDatabaseReporting ?? false;
	}
	_getPatchedExecute() {
		return (original) => {
			const plugin = this;
			return function patchedExecute(...args) {
				const span = plugin.startSpan({
					op: "execute",
					query: args[0]
				}, this);
				const execContext = _opentelemetry_api.trace.setSpan(_opentelemetry_api.context.active(), span);
				const wrappedPromise = wrapPromise(span, (0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => {
					return _opentelemetry_api.context.with(execContext, () => {
						return original.apply(this, args);
					});
				}, (error) => {
					if (error) failSpan(span, error);
				}), (span, result) => {
					plugin._callResponseHook(span, result);
				});
				return _opentelemetry_api.context.bind(execContext, wrappedPromise);
			};
		};
	}
	_getPatchedSendOnConnection() {
		return (original) => {
			return function patchedSendOnConnection(...args) {
				const span = _opentelemetry_api.trace.getSpan(_opentelemetry_api.context.active());
				const conn = this["_connection"];
				if (span !== void 0 && conn !== void 0) {
					const port = parseInt(conn.port, 10);
					span.setAttribute(_opentelemetry_semantic_conventions.ATTR_SERVER_ADDRESS, conn.address);
					if (!isNaN(port)) span.setAttribute(_opentelemetry_semantic_conventions.ATTR_SERVER_PORT, port);
				}
				return original.apply(this, args);
			};
		};
	}
	_getPatchedBatch() {
		return (original) => {
			const plugin = this;
			return function patchedBatch(...args) {
				const queries = Array.isArray(args[0]) ? args[0] : [];
				const span = plugin.startSpan({
					op: "batch",
					query: combineQueries(queries)
				}, this);
				const batchContext = _opentelemetry_api.trace.setSpan(_opentelemetry_api.context.active(), span);
				if (typeof args[args.length - 1] === "function") {
					const originalCallback = args[args.length - 1];
					const patchedCallback = function(...cbArgs) {
						const error = cbArgs[0];
						if (error) {
							span.setStatus({
								code: _opentelemetry_api.SpanStatusCode.ERROR,
								message: error.message
							});
							span.recordException(error);
						}
						span.end();
						return originalCallback.apply(this, cbArgs);
					};
					args[args.length - 1] = patchedCallback;
					return _opentelemetry_api.context.with(batchContext, () => {
						return original.apply(this, args);
					});
				}
				const wrappedPromise = wrapPromise(span, (0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => {
					return _opentelemetry_api.context.with(batchContext, () => {
						return original.apply(this, args);
					});
				}, (error) => {
					if (error) failSpan(span, error);
				}));
				return _opentelemetry_api.context.bind(batchContext, wrappedPromise);
			};
		};
	}
	_getPatchedStream() {
		return (original) => {
			const plugin = this;
			return function patchedStream(...args) {
				const span = plugin.startSpan({ op: "stream" }, this);
				const callback = args[3];
				const endSpan = (error) => {
					if (error) {
						span.setStatus({
							code: _opentelemetry_api.SpanStatusCode.ERROR,
							message: error.message
						});
						span.recordException(error);
					}
					span.end();
				};
				if (callback === void 0) args[3] = endSpan;
				else if (typeof callback === "function") {
					const wrappedCallback = function(err) {
						endSpan(err);
						return callback.call(this, err);
					};
					args[3] = wrappedCallback;
				}
				const streamContext = _opentelemetry_api.trace.setSpan(_opentelemetry_api.context.active(), span);
				return (0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => {
					return _opentelemetry_api.context.with(streamContext, () => {
						return original.apply(this, args);
					});
				}, (error) => {
					if (error) failSpan(span, error);
				});
			};
		};
	}
	startSpan({ op, query }, client) {
		const attributes = {};
		attributes[_opentelemetry_semantic_conventions.ATTR_DB_SYSTEM_NAME] = require_semconv.DB_SYSTEM_NAME_VALUE_CASSANDRA;
		if (this._shouldIncludeDbStatement() && query !== void 0) {
			const statement = truncateQuery(query, this._getMaxQueryLength());
			attributes[_opentelemetry_semantic_conventions.ATTR_DB_QUERY_TEXT] = statement;
		}
		if (client.keyspace) attributes[_opentelemetry_semantic_conventions.ATTR_DB_NAMESPACE] = client.keyspace;
		return this.tracer.startSpan(`cassandra-driver.${op}`, {
			kind: _opentelemetry_api.SpanKind.CLIENT,
			attributes
		});
	}
	_callResponseHook(span, response) {
		const { responseHook } = this.getConfig();
		if (!responseHook) return;
		(0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => responseHook(span, { response }), (e) => {
			if (e) this._diag.error("responseHook error", e);
		}, true);
	}
};
function failSpan(span, error) {
	span.setStatus({
		code: _opentelemetry_api.SpanStatusCode.ERROR,
		message: error.message
	});
	span.recordException(error);
	span.end();
}
function combineQueries(queries) {
	return queries.map((query) => typeof query === "string" ? query : query.query).join("\n");
}
function wrapPromise(span, promise, successCallback) {
	return promise.then((result) => {
		return new Promise((resolve) => {
			if (successCallback) successCallback(span, result);
			span.end();
			resolve(result);
		});
	}).catch((error) => {
		return new Promise((_, reject) => {
			span.setStatus({
				code: _opentelemetry_api.SpanStatusCode.ERROR,
				message: error.message
			});
			span.recordException(error);
			span.end();
			reject(error);
		});
	});
}
function truncateQuery(query, maxQueryLength) {
	return String(query).substring(0, maxQueryLength);
}
exports.CassandraDriverInstrumentation = CassandraDriverInstrumentation;

//# sourceMappingURL=instrumentation.cjs.map