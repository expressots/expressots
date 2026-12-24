import { EVENT_LISTENERS_SET } from "./internal-types.mjs";
import { getConnectionInfoFromPoolConnection, getErrorMessage, getPoolName, getSemanticAttributesFromConnection, getSemanticAttributesFromPoolConnection, handleConfigQuery, handleConnectionHook, handleExecutionResult, isObjectWithTextString, parseNormalizedOperationName, patchCallback, patchCallbackPGPool, patchClientConnectCallback, sanitizedErrorMessage, shouldSkipInstrumentation, updateCounter } from "./utils.mjs";
import { PACKAGE_NAME, PACKAGE_VERSION } from "./version.mjs";
import { ATTR_DB_CLIENT_CONNECTION_POOL_NAME, DB_SYSTEM_NAME_VALUE_POSTGRESQL as DB_SYSTEM_NAME_VALUE_POSTGRESQL$1, METRIC_DB_CLIENT_CONNECTION_COUNT, METRIC_DB_CLIENT_CONNECTION_MAX, METRIC_DB_CLIENT_CONNECTION_PENDING_REQUESTS } from "./semconv.mjs";
import { InstrumentationBase, InstrumentationNodeModuleDefinition, InstrumentationNodeModuleFile, isWrapped, readDeclarativeConfig, safeExecuteInTheMiddle } from "@opentelemetry/instrumentation";
import { SpanKind, SpanStatusCode, ValueType, context, trace } from "@opentelemetry/api";
import { ATTR_DB_NAMESPACE, ATTR_DB_OPERATION_NAME, ATTR_DB_SYSTEM_NAME, ATTR_ERROR_TYPE, ATTR_SERVER_ADDRESS, ATTR_SERVER_PORT, METRIC_DB_CLIENT_OPERATION_DURATION } from "@opentelemetry/semantic-conventions";
import { addSqlCommenterComment, buildTraceparent } from "@opentelemetry/sql-common";
import { hrTime, hrTimeDuration, hrTimeToMilliseconds } from "@opentelemetry/core";
// src/instrumentation.ts
/** @knipignore */
function extractModuleExports(module) {
	return module[Symbol.toStringTag] === "Module" ? module.default : module;
}
const INTERNAL_SET_QUERY = Symbol("opentelemetry.instrumentation-pg.internal-set-query");
var PgInstrumentation = class extends InstrumentationBase {
	_poolMaxValues = /* @__PURE__ */ new Map();
	_connectionsCounter = {
		used: 0,
		idle: 0,
		pending: 0
	};
	constructor(config = {}) {
		super(PACKAGE_NAME, PACKAGE_VERSION, config);
	}
	/** Merges settings from declarative config into the current config. */
	setConfigProvider(configProvider) {
		const config = readDeclarativeConfig({
			configProvider,
			instrumentationName: this.instrumentationName,
			currentConfig: this.getConfig(),
			diag: this._diag,
			reader: (own) => ({
				enhancedDatabaseReporting: own.getBoolean("enhanced_database_reporting"),
				requireParentSpan: own.getBoolean("require_parent_span"),
				addSqlCommenterCommentToQueries: own.getBoolean("add_sql_commenter_comment_to_queries"),
				ignoreConnectSpans: own.getBoolean("ignore_connect_spans"),
				enableTraceContextPropagation: own.getBoolean("enable_trace_context_propagation")
			})
		});
		if (Object.keys(config).length > 0) this.setConfig({
			...this.getConfig(),
			...config
		});
	}
	_updateMetricInstruments() {
		if (this._connectionMax && this._poolMaxValues) for (const { value, attributes } of this._poolMaxValues.values()) this._connectionMax.add(-value, attributes);
		this._operationDuration = this.meter.createHistogram(METRIC_DB_CLIENT_OPERATION_DURATION, {
			description: "Duration of database client operations.",
			unit: "s",
			valueType: ValueType.DOUBLE,
			advice: { explicitBucketBoundaries: [
				.001,
				.005,
				.01,
				.05,
				.1,
				.5,
				1,
				5,
				10
			] }
		});
		this._connectionsCounter = {
			idle: 0,
			pending: 0,
			used: 0
		};
		this._connectionsCount = this.meter.createUpDownCounter(METRIC_DB_CLIENT_CONNECTION_COUNT, {
			description: "The number of connections that are currently in state described by the state attribute.",
			unit: "{connection}"
		});
		this._connectionPendingRequests = this.meter.createUpDownCounter(METRIC_DB_CLIENT_CONNECTION_PENDING_REQUESTS, {
			description: "The number of current pending requests for an open connection.",
			unit: "{connection}"
		});
		this._connectionMax = this.meter.createUpDownCounter(METRIC_DB_CLIENT_CONNECTION_MAX, {
			description: "The maximum number of open connections allowed.",
			unit: "{connection}"
		});
		if (this._poolMaxValues) for (const { value, attributes } of this._poolMaxValues.values()) this._connectionMax.add(value, attributes);
	}
	init() {
		const SUPPORTED_PG_VERSIONS = [">=8.0.3 <9"];
		const SUPPORTED_PG_POOL_VERSIONS = [">=2.0.0 <4"];
		const modulePgNativeClient = new InstrumentationNodeModuleFile("pg/lib/native/client.js", SUPPORTED_PG_VERSIONS, this._patchPgClient.bind(this), this._unpatchPgClient.bind(this));
		const modulePgClient = new InstrumentationNodeModuleFile("pg/lib/client.js", SUPPORTED_PG_VERSIONS, this._patchPgClient.bind(this), this._unpatchPgClient.bind(this));
		return [new InstrumentationNodeModuleDefinition("pg", SUPPORTED_PG_VERSIONS, (module) => {
			const moduleExports = extractModuleExports(module);
			this._patchPgClient(moduleExports.Client);
			return module;
		}, (module) => {
			const moduleExports = extractModuleExports(module);
			this._unpatchPgClient(moduleExports.Client);
			return module;
		}, [modulePgClient, modulePgNativeClient]), new InstrumentationNodeModuleDefinition("pg-pool", SUPPORTED_PG_POOL_VERSIONS, (module) => {
			const moduleExports = extractModuleExports(module);
			if (isWrapped(moduleExports.prototype.connect)) this._unwrap(moduleExports.prototype, "connect");
			if (isWrapped(moduleExports.prototype.end)) this._unwrap(moduleExports.prototype, "end");
			this._wrap(moduleExports.prototype, "connect", this._getPoolConnectPatch());
			this._wrap(moduleExports.prototype, "end", this._getPoolEndPatch());
			return moduleExports;
		}, (module) => {
			const moduleExports = extractModuleExports(module);
			if (isWrapped(moduleExports.prototype.connect)) this._unwrap(moduleExports.prototype, "connect");
			if (isWrapped(moduleExports.prototype.end)) this._unwrap(moduleExports.prototype, "end");
		})];
	}
	_patchPgClient(module) {
		if (!module) return;
		const moduleExports = extractModuleExports(module);
		if (isWrapped(moduleExports.prototype.query)) this._unwrap(moduleExports.prototype, "query");
		if (isWrapped(moduleExports.prototype.connect)) this._unwrap(moduleExports.prototype, "connect");
		this._wrap(moduleExports.prototype, "query", this._getClientQueryPatch());
		this._wrap(moduleExports.prototype, "connect", this._getClientConnectPatch());
		return module;
	}
	_unpatchPgClient(module) {
		const moduleExports = extractModuleExports(module);
		if (isWrapped(moduleExports.prototype.query)) this._unwrap(moduleExports.prototype, "query");
		if (isWrapped(moduleExports.prototype.connect)) this._unwrap(moduleExports.prototype, "connect");
		return module;
	}
	_getClientConnectPatch() {
		const plugin = this;
		return (original) => {
			return function connect(callback) {
				const config = plugin.getConfig();
				if (shouldSkipInstrumentation(config) || config.ignoreConnectSpans) return original.call(this, callback);
				const span = plugin.tracer.startSpan("pg.connect", {
					kind: SpanKind.CLIENT,
					attributes: getSemanticAttributesFromConnection(this)
				});
				handleConnectionHook(config, span, () => {
					const { database, host, port, user } = this.connectionParameters;
					return {
						database,
						host,
						port,
						user
					};
				}, (err) => plugin._diag.error("Error running connection hook", err));
				if (callback) {
					const parentSpan = trace.getSpan(context.active());
					callback = patchClientConnectCallback(span, callback);
					if (parentSpan) callback = context.bind(context.active(), callback);
				}
				return handleConnectResult(span, context.with(trace.setSpan(context.active(), span), () => {
					return original.call(this, callback);
				}));
			};
		};
	}
	recordOperationDuration(attributes, startTime) {
		const metricsAttributes = {};
		const keysToCopy = [
			ATTR_DB_NAMESPACE,
			ATTR_ERROR_TYPE,
			ATTR_SERVER_PORT,
			ATTR_SERVER_ADDRESS,
			ATTR_DB_OPERATION_NAME
		];
		keysToCopy.push(ATTR_DB_SYSTEM_NAME);
		keysToCopy.forEach((key) => {
			if (key in attributes) metricsAttributes[key] = attributes[key];
		});
		const durationSeconds = hrTimeToMilliseconds(hrTimeDuration(startTime, hrTime())) / 1e3;
		this._operationDuration.record(durationSeconds, metricsAttributes);
	}
	_getClientQueryPatch() {
		const plugin = this;
		return (original) => {
			this._diag.debug("Patching pg.Client.prototype.query");
			return function query(...args) {
				if (typeof args[0] === "object" && args[0] !== null && args[0][INTERNAL_SET_QUERY]) return original.apply(this, args);
				if (shouldSkipInstrumentation(plugin.getConfig())) return original.apply(this, args);
				const startTime = hrTime();
				const arg0 = args[0];
				const firstArgIsString = typeof arg0 === "string";
				const firstArgIsQueryObjectWithText = isObjectWithTextString(arg0);
				const queryConfig = firstArgIsString ? {
					text: arg0,
					values: Array.isArray(args[1]) ? args[1] : void 0
				} : firstArgIsQueryObjectWithText ? {
					...arg0,
					name: arg0.name,
					text: arg0.text,
					values: arg0.values ?? (Array.isArray(args[1]) ? args[1] : void 0)
				} : void 0;
				const attributes = {
					[ATTR_DB_SYSTEM_NAME]: DB_SYSTEM_NAME_VALUE_POSTGRESQL$1,
					[ATTR_DB_NAMESPACE]: this.database,
					[ATTR_SERVER_PORT]: this.connectionParameters.port,
					[ATTR_SERVER_ADDRESS]: this.connectionParameters.host
				};
				if (queryConfig?.text) attributes[ATTR_DB_OPERATION_NAME] = parseNormalizedOperationName(queryConfig?.text);
				const recordDuration = () => {
					plugin.recordOperationDuration(attributes, startTime);
				};
				const instrumentationConfig = plugin.getConfig();
				const span = handleConfigQuery.call(this, plugin.tracer, instrumentationConfig, queryConfig);
				if (instrumentationConfig.addSqlCommenterCommentToQueries) {
					if (firstArgIsString) args[0] = addSqlCommenterComment(span, arg0);
					else if (firstArgIsQueryObjectWithText && (!("name" in arg0) || arg0.name === void 0)) args[0] = {
						...arg0,
						text: addSqlCommenterComment(span, arg0.text)
					};
				}
				if (args.length > 0) {
					const parentSpan = trace.getSpan(context.active());
					if (typeof args[args.length - 1] === "function") {
						args[args.length - 1] = patchCallback(instrumentationConfig, span, args[args.length - 1], attributes, recordDuration);
						if (parentSpan) args[args.length - 1] = context.bind(context.active(), args[args.length - 1]);
					} else if (typeof queryConfig?.callback === "function") {
						let callback = patchCallback(plugin.getConfig(), span, queryConfig.callback, attributes, recordDuration);
						if (parentSpan) callback = context.bind(context.active(), callback);
						args[0].callback = callback;
					}
				}
				const { requestHook } = instrumentationConfig;
				if (typeof requestHook === "function" && queryConfig) safeExecuteInTheMiddle(() => {
					const { database, host, port, user } = this.connectionParameters;
					requestHook(span, {
						connection: {
							database,
							host,
							port,
							user
						},
						query: {
							text: queryConfig.text,
							values: queryConfig.values,
							name: queryConfig.name
						}
					});
				}, (err) => {
					if (err) plugin._diag.error("Error running query hook", err);
				}, true);
				if (instrumentationConfig.enableTraceContextPropagation) {
					const traceparent = buildTraceparent(span);
					if (traceparent) {
						const setQuery = {
							text: `SET application_name = '${traceparent}'`,
							[INTERNAL_SET_QUERY]: true
						};
						try {
							const setResult = original.apply(this, [setQuery]);
							if (setResult instanceof Promise) setResult.catch((error) => {
								plugin._diag.warn("Failed to set pg application_name for trace context propagation", error);
							});
						} catch (error) {
							plugin._diag.warn("Failed to set pg application_name for trace context propagation", error);
						}
					}
				}
				let result;
				try {
					result = original.apply(this, args);
				} catch (e) {
					if (e instanceof Error) span.recordException(sanitizedErrorMessage(e));
					span.setStatus({
						code: SpanStatusCode.ERROR,
						message: getErrorMessage(e)
					});
					span.end();
					throw e;
				}
				if (result instanceof Promise) return result.then((result) => {
					return new Promise((resolve) => {
						handleExecutionResult(plugin.getConfig(), span, result);
						recordDuration();
						span.end();
						resolve(result);
					});
				}).catch((error) => {
					return new Promise((_, reject) => {
						if (error != null && Object.prototype.hasOwnProperty.call(error, "code")) attributes[ATTR_ERROR_TYPE] = error.code;
						if (error instanceof Error) span.recordException(sanitizedErrorMessage(error));
						span.setStatus({
							code: SpanStatusCode.ERROR,
							message: error.message
						});
						recordDuration();
						span.end();
						reject(error);
					});
				});
				return result;
			};
		};
	}
	_setPoolConnectEventListeners(pgPool) {
		this._recordPoolMax(pgPool);
		if (pgPool[EVENT_LISTENERS_SET]) return;
		const poolName = getPoolName(pgPool.options);
		pgPool.on("connect", () => {
			this._connectionsCounter = updateCounter(poolName, pgPool, this._connectionsCount, this._connectionPendingRequests, this._connectionsCounter);
		});
		pgPool.on("acquire", () => {
			this._connectionsCounter = updateCounter(poolName, pgPool, this._connectionsCount, this._connectionPendingRequests, this._connectionsCounter);
		});
		pgPool.on("remove", () => {
			this._connectionsCounter = updateCounter(poolName, pgPool, this._connectionsCount, this._connectionPendingRequests, this._connectionsCounter);
		});
		pgPool.on("release", () => {
			this._connectionsCounter = updateCounter(poolName, pgPool, this._connectionsCount, this._connectionPendingRequests, this._connectionsCounter);
		});
		pgPool[EVENT_LISTENERS_SET] = true;
	}
	_recordPoolMax(pgPool) {
		if (this._poolMaxValues.has(pgPool)) return;
		const attributes = { [ATTR_DB_CLIENT_CONNECTION_POOL_NAME]: getPoolName(pgPool.options) };
		const value = pgPool.options.max;
		this._poolMaxValues.set(pgPool, {
			value,
			attributes
		});
		this._connectionMax.add(value, attributes);
	}
	_removePoolMax(pgPool) {
		const state = this._poolMaxValues.get(pgPool);
		if (!state) return;
		this._connectionMax.add(-state.value, state.attributes);
		this._poolMaxValues.delete(pgPool);
	}
	_getPoolConnectPatch() {
		const plugin = this;
		return (originalConnect) => {
			return function connect(callback) {
				const config = plugin.getConfig();
				if (shouldSkipInstrumentation(config)) return originalConnect.call(this, callback);
				plugin._setPoolConnectEventListeners(this);
				if (config.ignoreConnectSpans) return originalConnect.call(this, callback);
				const span = plugin.tracer.startSpan("pg-pool.connect", {
					kind: SpanKind.CLIENT,
					attributes: getSemanticAttributesFromPoolConnection(this.options)
				});
				handleConnectionHook(config, span, () => getConnectionInfoFromPoolConnection(this.options), (err) => plugin._diag.error("Error running connection hook", err));
				if (callback) {
					const parentSpan = trace.getSpan(context.active());
					callback = patchCallbackPGPool(span, callback);
					if (parentSpan) callback = context.bind(context.active(), callback);
				}
				return handleConnectResult(span, context.with(trace.setSpan(context.active(), span), () => {
					return originalConnect.call(this, callback);
				}));
			};
		};
	}
	_getPoolEndPatch() {
		const plugin = this;
		return (originalEnd) => {
			return function end(callback) {
				try {
					return callback ? originalEnd.call(this, callback) : originalEnd.call(this);
				} finally {
					if (this.ending) plugin._removePoolMax(this);
				}
			};
		};
	}
};
function handleConnectResult(span, connectResult) {
	if (!(connectResult instanceof Promise)) return connectResult;
	const connectResultPromise = connectResult;
	return context.bind(context.active(), connectResultPromise.then((result) => {
		span.end();
		return result;
	}).catch((error) => {
		if (error instanceof Error) span.recordException(sanitizedErrorMessage(error));
		span.setStatus({
			code: SpanStatusCode.ERROR,
			message: getErrorMessage(error)
		});
		span.end();
		return Promise.reject(error);
	}));
}
export { PgInstrumentation };

//# sourceMappingURL=instrumentation.mjs.map