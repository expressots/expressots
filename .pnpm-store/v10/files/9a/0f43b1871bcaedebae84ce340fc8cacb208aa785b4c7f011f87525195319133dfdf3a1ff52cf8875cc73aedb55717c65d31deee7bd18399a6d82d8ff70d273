"use strict";
const require_semconv = require("./semconv.cjs");
const require_utils = require("./utils.cjs");
const require_version = require("./version.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
// src/instrumentation.ts
/** @knipignore */
var MySQLInstrumentation = class extends _opentelemetry_instrumentation.InstrumentationBase {
	constructor(config = {}) {
		super(require_version.PACKAGE_NAME, require_version.PACKAGE_VERSION, config);
	}
	_updateMetricInstruments() {
		this._connectionsCount = this.meter.createUpDownCounter(require_semconv.METRIC_DB_CLIENT_CONNECTION_COUNT, {
			description: "The number of connections that are currently in state described by the state attribute.",
			unit: "{connection}"
		});
	}
	/**
	* Convenience function for updating the `db.client.connection.count` metric.
	*/
	_connCountAdd(n, poolName, state) {
		this._connectionsCount?.add(n, {
			[require_semconv.ATTR_DB_CLIENT_CONNECTION_POOL_NAME]: poolName,
			[require_semconv.ATTR_DB_CLIENT_CONNECTION_STATE]: state
		});
	}
	init() {
		return [new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition("mysql", [">=2.0.0 <3"], (moduleExports) => {
			if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports.createConnection)) this._unwrap(moduleExports, "createConnection");
			this._wrap(moduleExports, "createConnection", this._patchCreateConnection());
			if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports.createPool)) this._unwrap(moduleExports, "createPool");
			this._wrap(moduleExports, "createPool", this._patchCreatePool());
			if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports.createPoolCluster)) this._unwrap(moduleExports, "createPoolCluster");
			this._wrap(moduleExports, "createPoolCluster", this._patchCreatePoolCluster());
			return moduleExports;
		}, (moduleExports) => {
			if (moduleExports === void 0) return;
			this._unwrap(moduleExports, "createConnection");
			this._unwrap(moduleExports, "createPool");
			this._unwrap(moduleExports, "createPoolCluster");
		})];
	}
	_patchCreateConnection() {
		return (originalCreateConnection) => {
			const thisPlugin = this;
			return function createConnection(_connectionUri) {
				const originalResult = originalCreateConnection(...arguments);
				thisPlugin._wrap(originalResult, "query", thisPlugin._patchQuery(originalResult));
				return originalResult;
			};
		};
	}
	_patchCreatePool() {
		return (originalCreatePool) => {
			const thisPlugin = this;
			return function createPool(_config) {
				const pool = originalCreatePool(...arguments);
				thisPlugin._wrap(pool, "query", thisPlugin._patchQuery(pool));
				thisPlugin._wrap(pool, "getConnection", thisPlugin._patchGetConnection(pool));
				thisPlugin._wrap(pool, "end", thisPlugin._patchPoolEnd(pool));
				thisPlugin._setPoolCallbacks(pool, "");
				return pool;
			};
		};
	}
	_patchPoolEnd(pool) {
		return (originalPoolEnd) => {
			const thisPlugin = this;
			return function end(callback) {
				const nAll = pool._allConnections.length;
				const nFree = pool._freeConnections.length;
				const nUsed = nAll - nFree;
				const poolName = require_utils.getPoolName(pool);
				thisPlugin._connCountAdd(-nUsed, poolName, require_semconv.DB_CLIENT_CONNECTION_STATE_VALUE_USED);
				thisPlugin._connCountAdd(-nFree, poolName, require_semconv.DB_CLIENT_CONNECTION_STATE_VALUE_IDLE);
				originalPoolEnd.apply(pool, arguments);
			};
		};
	}
	_patchCreatePoolCluster() {
		return (originalCreatePoolCluster) => {
			const thisPlugin = this;
			return function createPool(_config) {
				const cluster = originalCreatePoolCluster(...arguments);
				thisPlugin._wrap(cluster, "getConnection", thisPlugin._patchGetConnection(cluster));
				thisPlugin._wrap(cluster, "add", thisPlugin._patchAdd(cluster));
				return cluster;
			};
		};
	}
	_patchAdd(cluster) {
		return (originalAdd) => {
			const thisPlugin = this;
			return function add(id, config) {
				if (!thisPlugin.isEnabled()) {
					thisPlugin._unwrap(cluster, "add");
					return originalAdd.apply(cluster, arguments);
				}
				originalAdd.apply(cluster, arguments);
				const nodes = cluster["_nodes"];
				if (nodes) {
					const pool = nodes[typeof id === "object" ? "CLUSTER::" + cluster._lastId : String(id)].pool;
					thisPlugin._setPoolCallbacks(pool, id);
				}
			};
		};
	}
	_patchGetConnection(pool) {
		return (originalGetConnection) => {
			const thisPlugin = this;
			return function getConnection(arg1, arg2, arg3) {
				if (!thisPlugin.isEnabled()) {
					thisPlugin._unwrap(pool, "getConnection");
					return originalGetConnection.apply(pool, arguments);
				}
				if (arguments.length === 1 && typeof arg1 === "function") {
					const patchFn = thisPlugin._getConnectionCallbackPatchFn(arg1);
					return originalGetConnection.call(pool, patchFn);
				}
				if (arguments.length === 2 && typeof arg2 === "function") {
					const patchFn = thisPlugin._getConnectionCallbackPatchFn(arg2);
					return originalGetConnection.call(pool, arg1, patchFn);
				}
				if (arguments.length === 3 && typeof arg3 === "function") {
					const patchFn = thisPlugin._getConnectionCallbackPatchFn(arg3);
					return originalGetConnection.call(pool, arg1, arg2, patchFn);
				}
				return originalGetConnection.apply(pool, arguments);
			};
		};
	}
	_getConnectionCallbackPatchFn(cb) {
		const thisPlugin = this;
		const activeContext = _opentelemetry_api.context.active();
		return function(err, connection) {
			if (connection) {
				if (!(0, _opentelemetry_instrumentation.isWrapped)(connection.query)) thisPlugin._wrap(connection, "query", thisPlugin._patchQuery(connection));
			}
			if (typeof cb === "function") _opentelemetry_api.context.with(activeContext, cb, this, err, connection);
		};
	}
	_patchQuery(connection) {
		return (originalQuery) => {
			const thisPlugin = this;
			return function query(query, _valuesOrCallback, _callback) {
				if (!thisPlugin.isEnabled()) {
					thisPlugin._unwrap(connection, "query");
					return originalQuery.apply(connection, arguments);
				}
				const attributes = {};
				const { host, port, database } = require_utils.getConfig(connection.config);
				const portNumber = parseInt(port, 10);
				const dbQueryText = require_utils.getDbQueryText(query);
				attributes[_opentelemetry_semantic_conventions.ATTR_DB_SYSTEM_NAME] = _opentelemetry_semantic_conventions.DB_SYSTEM_NAME_VALUE_MYSQL;
				attributes[_opentelemetry_semantic_conventions.ATTR_DB_NAMESPACE] = database;
				attributes[_opentelemetry_semantic_conventions.ATTR_DB_QUERY_TEXT] = dbQueryText;
				attributes[_opentelemetry_semantic_conventions.ATTR_SERVER_ADDRESS] = host;
				if (!isNaN(portNumber)) attributes[_opentelemetry_semantic_conventions.ATTR_SERVER_PORT] = portNumber;
				const span = thisPlugin.tracer.startSpan(require_utils.getSpanName(query), {
					kind: _opentelemetry_api.SpanKind.CLIENT,
					attributes
				});
				if (thisPlugin.getConfig().enhancedDatabaseReporting) {
					let values;
					if (Array.isArray(_valuesOrCallback)) values = _valuesOrCallback;
					else if (arguments[2]) values = [_valuesOrCallback];
					span.setAttribute("db.mysql.values", require_utils.getDbValues(query, values));
				}
				const cbIndex = Array.from(arguments).findIndex((arg) => typeof arg === "function");
				const parentContext = _opentelemetry_api.context.active();
				if (cbIndex === -1) {
					const streamableQuery = _opentelemetry_api.context.with(_opentelemetry_api.trace.setSpan(_opentelemetry_api.context.active(), span), () => {
						return originalQuery.apply(connection, arguments);
					});
					_opentelemetry_api.context.bind(parentContext, streamableQuery);
					return streamableQuery.on("error", (err) => span.setStatus({
						code: _opentelemetry_api.SpanStatusCode.ERROR,
						message: err.message
					})).on("end", () => {
						span.end();
					});
				} else {
					thisPlugin._wrap(arguments, cbIndex, thisPlugin._patchCallbackQuery(span, parentContext));
					return _opentelemetry_api.context.with(_opentelemetry_api.trace.setSpan(_opentelemetry_api.context.active(), span), () => {
						return originalQuery.apply(connection, arguments);
					});
				}
			};
		};
	}
	_patchCallbackQuery(span, parentContext) {
		return (originalCallback) => {
			return function(err, results, fields) {
				if (err) span.setStatus({
					code: _opentelemetry_api.SpanStatusCode.ERROR,
					message: err.message
				});
				span.end();
				return _opentelemetry_api.context.with(parentContext, () => originalCallback(...arguments));
			};
		};
	}
	_setPoolCallbacks(pool, id) {
		const poolName = id || require_utils.getPoolName(pool);
		pool.on("connection", (_connection) => {
			this._connCountAdd(1, poolName, require_semconv.DB_CLIENT_CONNECTION_STATE_VALUE_IDLE);
		});
		pool.on("acquire", (_connection) => {
			this._connCountAdd(-1, poolName, require_semconv.DB_CLIENT_CONNECTION_STATE_VALUE_IDLE);
			this._connCountAdd(1, poolName, require_semconv.DB_CLIENT_CONNECTION_STATE_VALUE_USED);
		});
		pool.on("release", (_connection) => {
			this._connCountAdd(1, poolName, require_semconv.DB_CLIENT_CONNECTION_STATE_VALUE_IDLE);
			this._connCountAdd(-1, poolName, require_semconv.DB_CLIENT_CONNECTION_STATE_VALUE_USED);
		});
	}
};
exports.MySQLInstrumentation = MySQLInstrumentation;

//# sourceMappingURL=instrumentation.cjs.map