import { ATTR_DB_CLIENT_CONNECTION_POOL_NAME, ATTR_DB_CLIENT_CONNECTION_STATE, DB_CLIENT_CONNECTION_STATE_VALUE_IDLE, DB_CLIENT_CONNECTION_STATE_VALUE_USED, METRIC_DB_CLIENT_CONNECTION_COUNT } from "./semconv.mjs";
import { getConfig, getDbQueryText, getDbValues, getPoolName, getSpanName } from "./utils.mjs";
import { PACKAGE_NAME, PACKAGE_VERSION } from "./version.mjs";
import { SpanKind, SpanStatusCode, context, trace } from "@opentelemetry/api";
import { InstrumentationBase, InstrumentationNodeModuleDefinition, isWrapped } from "@opentelemetry/instrumentation";
import { ATTR_DB_NAMESPACE, ATTR_DB_QUERY_TEXT, ATTR_DB_SYSTEM_NAME, ATTR_SERVER_ADDRESS, ATTR_SERVER_PORT, DB_SYSTEM_NAME_VALUE_MYSQL } from "@opentelemetry/semantic-conventions";
// src/instrumentation.ts
/** @knipignore */
var MySQLInstrumentation = class extends InstrumentationBase {
	constructor(config = {}) {
		super(PACKAGE_NAME, PACKAGE_VERSION, config);
	}
	_updateMetricInstruments() {
		this._connectionsCount = this.meter.createUpDownCounter(METRIC_DB_CLIENT_CONNECTION_COUNT, {
			description: "The number of connections that are currently in state described by the state attribute.",
			unit: "{connection}"
		});
	}
	/**
	* Convenience function for updating the `db.client.connection.count` metric.
	*/
	_connCountAdd(n, poolName, state) {
		this._connectionsCount?.add(n, {
			[ATTR_DB_CLIENT_CONNECTION_POOL_NAME]: poolName,
			[ATTR_DB_CLIENT_CONNECTION_STATE]: state
		});
	}
	init() {
		return [new InstrumentationNodeModuleDefinition("mysql", [">=2.0.0 <3"], (moduleExports) => {
			if (isWrapped(moduleExports.createConnection)) this._unwrap(moduleExports, "createConnection");
			this._wrap(moduleExports, "createConnection", this._patchCreateConnection());
			if (isWrapped(moduleExports.createPool)) this._unwrap(moduleExports, "createPool");
			this._wrap(moduleExports, "createPool", this._patchCreatePool());
			if (isWrapped(moduleExports.createPoolCluster)) this._unwrap(moduleExports, "createPoolCluster");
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
				const poolName = getPoolName(pool);
				thisPlugin._connCountAdd(-nUsed, poolName, DB_CLIENT_CONNECTION_STATE_VALUE_USED);
				thisPlugin._connCountAdd(-nFree, poolName, DB_CLIENT_CONNECTION_STATE_VALUE_IDLE);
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
		const activeContext = context.active();
		return function(err, connection) {
			if (connection) {
				if (!isWrapped(connection.query)) thisPlugin._wrap(connection, "query", thisPlugin._patchQuery(connection));
			}
			if (typeof cb === "function") context.with(activeContext, cb, this, err, connection);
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
				const { host, port, database } = getConfig(connection.config);
				const portNumber = parseInt(port, 10);
				const dbQueryText = getDbQueryText(query);
				attributes[ATTR_DB_SYSTEM_NAME] = DB_SYSTEM_NAME_VALUE_MYSQL;
				attributes[ATTR_DB_NAMESPACE] = database;
				attributes[ATTR_DB_QUERY_TEXT] = dbQueryText;
				attributes[ATTR_SERVER_ADDRESS] = host;
				if (!isNaN(portNumber)) attributes[ATTR_SERVER_PORT] = portNumber;
				const span = thisPlugin.tracer.startSpan(getSpanName(query), {
					kind: SpanKind.CLIENT,
					attributes
				});
				if (thisPlugin.getConfig().enhancedDatabaseReporting) {
					let values;
					if (Array.isArray(_valuesOrCallback)) values = _valuesOrCallback;
					else if (arguments[2]) values = [_valuesOrCallback];
					span.setAttribute("db.mysql.values", getDbValues(query, values));
				}
				const cbIndex = Array.from(arguments).findIndex((arg) => typeof arg === "function");
				const parentContext = context.active();
				if (cbIndex === -1) {
					const streamableQuery = context.with(trace.setSpan(context.active(), span), () => {
						return originalQuery.apply(connection, arguments);
					});
					context.bind(parentContext, streamableQuery);
					return streamableQuery.on("error", (err) => span.setStatus({
						code: SpanStatusCode.ERROR,
						message: err.message
					})).on("end", () => {
						span.end();
					});
				} else {
					thisPlugin._wrap(arguments, cbIndex, thisPlugin._patchCallbackQuery(span, parentContext));
					return context.with(trace.setSpan(context.active(), span), () => {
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
					code: SpanStatusCode.ERROR,
					message: err.message
				});
				span.end();
				return context.with(parentContext, () => originalCallback(...arguments));
			};
		};
	}
	_setPoolCallbacks(pool, id) {
		const poolName = id || getPoolName(pool);
		pool.on("connection", (_connection) => {
			this._connCountAdd(1, poolName, DB_CLIENT_CONNECTION_STATE_VALUE_IDLE);
		});
		pool.on("acquire", (_connection) => {
			this._connCountAdd(-1, poolName, DB_CLIENT_CONNECTION_STATE_VALUE_IDLE);
			this._connCountAdd(1, poolName, DB_CLIENT_CONNECTION_STATE_VALUE_USED);
		});
		pool.on("release", (_connection) => {
			this._connCountAdd(1, poolName, DB_CLIENT_CONNECTION_STATE_VALUE_IDLE);
			this._connCountAdd(-1, poolName, DB_CLIENT_CONNECTION_STATE_VALUE_USED);
		});
	}
};
export { MySQLInstrumentation };

//# sourceMappingURL=instrumentation.mjs.map