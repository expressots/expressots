"use strict";
require("./enums/AttributeNames.cjs");
const require_semconv = require("./semconv.cjs");
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
// src/utils.ts
/**
* Helper function to get a low cardinality span name from whatever info we have
* about the query.
*
* This is tricky, because we don't have most of the information (table name,
* operation name, etc) the spec recommends using to build a low-cardinality
* value w/o parsing. So, we use db.name and assume that, if the query's a named
* prepared statement, those `name` values will be low cardinality. If we don't
* have a named prepared statement, we try to parse an operation (despite the
* spec's warnings).
*
* @params dbName The name of the db against which this query is being issued,
*   which could be missing if no db name was given at the time that the
*   connection was established.
* @params queryConfig Information we have about the query being issued, typed
*   to reflect only the validation we've actually done on the args to
*   `client.query()`. This will be undefined if `client.query()` was called
*   with invalid arguments.
*/
function getQuerySpanName(dbName, queryConfig) {
	if (!queryConfig) return "pg.query";
	return `pg.query:${typeof queryConfig.name === "string" && queryConfig.name ? queryConfig.name : parseNormalizedOperationName(queryConfig.text)}${dbName ? ` ${dbName}` : ""}`;
}
function parseNormalizedOperationName(queryText) {
	const trimmedQuery = queryText.trim();
	const indexOfFirstSpace = trimmedQuery.indexOf(" ");
	let sqlCommand = indexOfFirstSpace === -1 ? trimmedQuery : trimmedQuery.slice(0, indexOfFirstSpace);
	sqlCommand = sqlCommand.toUpperCase();
	return sqlCommand.endsWith(";") ? sqlCommand.slice(0, -1) : sqlCommand;
}
function getPort(port) {
	if (Number.isInteger(port)) return port;
}
function getSemanticAttributesFromConnection(params) {
	return {
		[_opentelemetry_semantic_conventions.ATTR_DB_SYSTEM_NAME]: _opentelemetry_semantic_conventions.DB_SYSTEM_NAME_VALUE_POSTGRESQL,
		[_opentelemetry_semantic_conventions.ATTR_DB_NAMESPACE]: params.database,
		[_opentelemetry_semantic_conventions.ATTR_SERVER_ADDRESS]: params.host,
		[_opentelemetry_semantic_conventions.ATTR_SERVER_PORT]: getPort(params.port)
	};
}
function getSemanticAttributesFromPoolConnection(params) {
	let url;
	try {
		url = params.connectionString ? new URL(params.connectionString) : void 0;
	} catch (e) {
		url = void 0;
	}
	return {
		["db.postgresql.idle.timeout.millis"]: params.idleTimeoutMillis,
		["db.postgresql.max.client"]: params.maxClient,
		[_opentelemetry_semantic_conventions.ATTR_DB_SYSTEM_NAME]: _opentelemetry_semantic_conventions.DB_SYSTEM_NAME_VALUE_POSTGRESQL,
		[_opentelemetry_semantic_conventions.ATTR_DB_NAMESPACE]: url?.pathname.slice(1) ?? params.database,
		[_opentelemetry_semantic_conventions.ATTR_SERVER_ADDRESS]: url?.hostname ?? params.host,
		[_opentelemetry_semantic_conventions.ATTR_SERVER_PORT]: Number(url?.port) || getPort(params.port)
	};
}
function getConnectionInfoFromPoolConnection(params) {
	let url;
	try {
		url = params.connectionString ? new URL(params.connectionString) : void 0;
	} catch (e) {
		url = void 0;
	}
	return {
		database: url?.pathname.slice(1) ?? params.database,
		host: url?.hostname ?? params.host,
		port: Number(url?.port) || getPort(params.port),
		user: url && decodeURIComponent(url.username) || params.user
	};
}
function handleConnectionHook(instrumentationConfig, span, getConnection, onError) {
	const { connectionHook } = instrumentationConfig;
	if (typeof connectionHook !== "function") return;
	(0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => {
		connectionHook(span, { connection: getConnection() });
	}, (err) => {
		if (err) onError(err);
	}, true);
}
function shouldSkipInstrumentation(instrumentationConfig) {
	return instrumentationConfig.requireParentSpan === true && _opentelemetry_api.trace.getSpan(_opentelemetry_api.context.active()) === void 0;
}
function handleConfigQuery(tracer, instrumentationConfig, queryConfig) {
	const { connectionParameters } = this;
	const dbName = connectionParameters.database;
	const spanName = getQuerySpanName(dbName, queryConfig);
	const span = tracer.startSpan(spanName, {
		kind: _opentelemetry_api.SpanKind.CLIENT,
		attributes: getSemanticAttributesFromConnection(connectionParameters)
	});
	if (!queryConfig) return span;
	if (queryConfig.text) span.setAttribute(_opentelemetry_semantic_conventions.ATTR_DB_QUERY_TEXT, queryConfig.text);
	if (instrumentationConfig.enhancedDatabaseReporting && Array.isArray(queryConfig.values)) try {
		const convertedValues = queryConfig.values.map((value) => {
			if (value == null) return "null";
			else if (value instanceof Buffer) return value.toString();
			else if (typeof value === "object") {
				if (typeof value.toPostgres === "function") return value.toPostgres();
				return JSON.stringify(value);
			} else return value.toString();
		});
		span.setAttribute("db.postgresql.values", convertedValues);
	} catch (e) {
		_opentelemetry_api.diag.error("failed to stringify ", queryConfig.values, e);
	}
	if (typeof queryConfig.name === "string") span.setAttribute("db.postgresql.plan", queryConfig.name);
	return span;
}
function handleExecutionResult(config, span, pgResult) {
	if (typeof config.responseHook === "function") (0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => {
		config.responseHook(span, { data: pgResult });
	}, (err) => {
		if (err) _opentelemetry_api.diag.error("Error running response hook", err);
	}, true);
}
function patchCallback(instrumentationConfig, span, cb, attributes, recordDuration) {
	return function patchedCallback(err, res) {
		if (err) {
			if (Object.prototype.hasOwnProperty.call(err, "code")) attributes[_opentelemetry_semantic_conventions.ATTR_ERROR_TYPE] = err["code"];
			if (err instanceof Error) span.recordException(sanitizedErrorMessage(err));
			span.setStatus({
				code: _opentelemetry_api.SpanStatusCode.ERROR,
				message: err.message
			});
		} else handleExecutionResult(instrumentationConfig, span, res);
		recordDuration();
		span.end();
		cb.call(this, err, res);
	};
}
function getPoolName(pool) {
	let poolName = "";
	poolName += (pool?.host ? `${pool.host}` : "unknown_host") + ":";
	poolName += (pool?.port ? `${pool.port}` : "unknown_port") + "/";
	poolName += pool?.database ? `${pool.database}` : "unknown_database";
	return poolName.trim();
}
function updateCounter(poolName, pool, connectionCount, connectionPendingRequests, latestCounter) {
	const all = pool.totalCount;
	const pending = pool.waitingCount;
	const idle = pool.idleCount;
	const used = all - idle;
	connectionCount.add(used - latestCounter.used, {
		[require_semconv.ATTR_DB_CLIENT_CONNECTION_STATE]: require_semconv.DB_CLIENT_CONNECTION_STATE_VALUE_USED,
		[require_semconv.ATTR_DB_CLIENT_CONNECTION_POOL_NAME]: poolName
	});
	connectionCount.add(idle - latestCounter.idle, {
		[require_semconv.ATTR_DB_CLIENT_CONNECTION_STATE]: require_semconv.DB_CLIENT_CONNECTION_STATE_VALUE_IDLE,
		[require_semconv.ATTR_DB_CLIENT_CONNECTION_POOL_NAME]: poolName
	});
	connectionPendingRequests.add(pending - latestCounter.pending, { [require_semconv.ATTR_DB_CLIENT_CONNECTION_POOL_NAME]: poolName });
	return {
		used,
		idle,
		pending
	};
}
function patchCallbackPGPool(span, cb) {
	return function patchedCallback(err, res, done) {
		if (err) {
			if (err instanceof Error) span.recordException(sanitizedErrorMessage(err));
			span.setStatus({
				code: _opentelemetry_api.SpanStatusCode.ERROR,
				message: err.message
			});
		}
		span.end();
		cb.call(this, err, res, done);
	};
}
function patchClientConnectCallback(span, cb) {
	return function patchedClientConnectCallback(err) {
		if (err) {
			if (err instanceof Error) span.recordException(sanitizedErrorMessage(err));
			span.setStatus({
				code: _opentelemetry_api.SpanStatusCode.ERROR,
				message: err.message
			});
		}
		span.end();
		cb.apply(this, arguments);
	};
}
/**
* Attempt to get a message string from a thrown value, while being quite
* defensive, to recognize the fact that, in JS, any kind of value (even
* primitives) can be thrown.
*/
function getErrorMessage(e) {
	return typeof e === "object" && e !== null && "message" in e ? String(e.message) : void 0;
}
function isObjectWithTextString(it) {
	return typeof it === "object" && typeof it?.text === "string";
}
/**
* Generates a sanitized message for the error.
* Only includes the error type and PostgreSQL error code, omitting any sensitive details.
*/
function sanitizedErrorMessage(error) {
	return `PostgreSQL error of type '${error?.name ?? "PostgreSQLError"}' occurred (code: ${error?.code ?? "UNKNOWN"})`;
}
exports.getConnectionInfoFromPoolConnection = getConnectionInfoFromPoolConnection;
exports.getErrorMessage = getErrorMessage;
exports.getPoolName = getPoolName;
exports.getQuerySpanName = getQuerySpanName;
exports.getSemanticAttributesFromConnection = getSemanticAttributesFromConnection;
exports.getSemanticAttributesFromPoolConnection = getSemanticAttributesFromPoolConnection;
exports.handleConfigQuery = handleConfigQuery;
exports.handleConnectionHook = handleConnectionHook;
exports.handleExecutionResult = handleExecutionResult;
exports.isObjectWithTextString = isObjectWithTextString;
exports.parseNormalizedOperationName = parseNormalizedOperationName;
exports.patchCallback = patchCallback;
exports.patchCallbackPGPool = patchCallbackPGPool;
exports.patchClientConnectCallback = patchClientConnectCallback;
exports.sanitizedErrorMessage = sanitizedErrorMessage;
exports.shouldSkipInstrumentation = shouldSkipInstrumentation;
exports.updateCounter = updateCounter;

//# sourceMappingURL=utils.cjs.map