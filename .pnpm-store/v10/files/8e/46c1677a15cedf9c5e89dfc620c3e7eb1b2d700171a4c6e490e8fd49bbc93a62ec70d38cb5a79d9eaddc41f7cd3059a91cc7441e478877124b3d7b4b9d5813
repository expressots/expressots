"use strict";
const require_semconv = require("./semconv.cjs");
const require_metricUtils = require("./metricUtils.cjs");
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_core = require("@opentelemetry/core");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
// src/OracleTelemetryTraceHandler.ts
const OUT_BIND = 3003;
function getTraceHandlerBaseClass(obj) {
	try {
		return obj.traceHandler.TraceHandlerBase;
	} catch (err) {
		_opentelemetry_api.diag.error("Failed to load oracledb module.", err);
		return null;
	}
}
function parseMetricOperationName(statement, isBatch) {
	if (!statement || typeof statement !== "string") return "UNKNOWN";
	const operationName = parseNormalizedOperationName(statement);
	if (operationName === "BEGIN" || operationName === "DECLARE") return isBatch ? "BATCH PLSQL" : "PLSQL";
	return isBatch ? `BATCH ${operationName}` : operationName;
}
function parseNormalizedOperationName(statement) {
	const trimmed = statement.trim();
	let end = trimmed.length;
	for (let i = 0; i < trimmed.length; i++) {
		const code = trimmed.charCodeAt(i);
		if (code === 32 || code >= 9 && code <= 13) {
			end = i;
			break;
		}
	}
	const sqlCommand = trimmed.slice(0, end).toUpperCase();
	return sqlCommand.endsWith(";") ? sqlCommand.slice(0, -1) : sqlCommand;
}
function buildTraceparent(spanContext) {
	return `00-${spanContext.traceId}-${spanContext.spanId}-0${Number(spanContext.traceFlags || _opentelemetry_api.TraceFlags.NONE).toString(16)}`;
}
function getOracleTelemetryTraceHandlerClass(obj) {
	const traceHandlerBase = getTraceHandlerBaseClass(obj);
	if (!traceHandlerBase) return;
	require_metricUtils.setPoolStatusOpen(obj.POOL_STATUS_OPEN);
	/**
	* OracleTelemetryTraceHandler extends TraceHandlerBase from oracledb module
	* It implements the abstract methods; `onEnterFn`, `onExitFn`,
	* `onBeginRoundTrip`, `onEndRoundTrip` and pool event hooks like `onPoolAcquire`,
	* `onPoolRelease`, `onPoolWait`, etc. of TraceHandlerBase class.
	* Inside these overridden methods, the input traceContext data is used
	* to generate attributes for spans and metrics.
	*/
	class OracleTelemetryTraceHandler extends traceHandlerBase {
		_getTracer;
		_instrumentConfig;
		constructor(getTracer, config) {
			super();
			this._getTracer = getTracer;
			this._instrumentConfig = config;
		}
		_shouldSkipInstrumentation() {
			return this._instrumentConfig.requireParentSpan === true && _opentelemetry_api.trace.getSpan(_opentelemetry_api.context.active()) === void 0;
		}
		_getConnectionSpanAttributes(config) {
			const attributes = {
				[_opentelemetry_semantic_conventions.ATTR_DB_SYSTEM_NAME]: require_semconv.DB_SYSTEM_NAME_VALUE_ORACLE_DB,
				[_opentelemetry_semantic_conventions.ATTR_NETWORK_TRANSPORT]: config.protocol,
				[_opentelemetry_semantic_conventions.ATTR_SERVER_ADDRESS]: config.hostName,
				[_opentelemetry_semantic_conventions.ATTR_SERVER_PORT]: config.port
			};
			if (config.dbUniqueName) attributes[_opentelemetry_semantic_conventions.ATTR_DB_NAMESPACE] = config.dbUniqueName;
			if (config.dbName) attributes[require_semconv.ATTR_ORACLE_DB_NAME] = config.dbName;
			if (config.domainName) attributes[require_semconv.ATTR_ORACLE_DB_DOMAIN] = config.domainName;
			if (config.pdbName) attributes[require_semconv.ATTR_ORACLE_DB_PDB] = config.pdbName;
			if (config.instanceName) attributes[require_semconv.ATTR_ORACLE_DB_INSTANCE_NAME] = config.instanceName;
			if (config.serviceName) attributes[require_semconv.ATTR_ORACLE_DB_SERVICE] = config.serviceName;
			return attributes;
		}
		_isLobInstance(obj) {
			return typeof obj === "object" && obj !== null && Reflect.getPrototypeOf(obj)?.constructor?.name === "Lob";
		}
		_getValues(values) {
			if (!values) return void 0;
			const convertedValues = {};
			try {
				if (Array.isArray(values)) values.forEach((value, index) => {
					const extractedValue = this._extractValue(value);
					if (extractedValue !== void 0) convertedValues[require_semconv.ATTR_DB_OPERATION_PARAMETER(`${index}`)] = extractedValue;
				});
				else if (values && typeof values === "object") for (const [paramName, value] of Object.entries(values)) {
					const key = require_semconv.ATTR_DB_OPERATION_PARAMETER(paramName);
					let inVal = value;
					if (inVal && typeof inVal === "object") {
						if (inVal.dir === OUT_BIND) {
							convertedValues[key] = "";
							continue;
						}
						if ("val" in inVal) inVal = inVal.val;
					}
					const extractedValue = this._extractValue(inVal);
					if (extractedValue !== void 0) convertedValues[key] = extractedValue;
				}
			} catch (e) {
				_opentelemetry_api.diag.error("failed to stringify bind values:", values, e);
				return;
			}
			return convertedValues;
		}
		_extractValue(value) {
			if (value == null) return "null";
			if (value instanceof Buffer || this._isLobInstance(value)) return value.toString();
			if (typeof value === "object") return JSON.stringify(value);
			return value.toString();
		}
		_setCallLevelAttributes(span, callConfig, roundTrip = false) {
			if (!callConfig) return;
			if (callConfig.statement) {
				span.setAttribute(_opentelemetry_semantic_conventions.ATTR_DB_OPERATION_NAME, parseNormalizedOperationName(callConfig.statement));
				if (this._instrumentConfig.dbStatementDump || this._instrumentConfig.enhancedDatabaseReporting) {
					span.setAttribute(_opentelemetry_semantic_conventions.ATTR_DB_QUERY_TEXT, callConfig.statement);
					if (this._instrumentConfig.enhancedDatabaseReporting && !roundTrip) {
						const values = this._getValues(callConfig.values);
						if (values) span.setAttributes(values);
					}
				}
			}
		}
		_handleExecuteCustomRequest(span, traceContext) {
			if (typeof this._instrumentConfig.requestHook === "function") (0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => {
				this._instrumentConfig.requestHook?.(span, {
					connection: traceContext.connectLevelConfig,
					inputArgs: traceContext.additionalConfig.args
				});
			}, (err) => {
				if (err) _opentelemetry_api.diag.error("Error running request hook", err);
			}, true);
		}
		_handleExecuteCustomResult(span, traceContext) {
			if (typeof this._instrumentConfig.responseHook === "function") (0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => {
				this._instrumentConfig.responseHook?.(span, { data: traceContext.additionalConfig.result });
			}, (err) => {
				if (err) _opentelemetry_api.diag.error("Error running query hook", err);
			}, true);
		}
		_updateSpanName(traceContext) {
			const { connectLevelConfig, callLevelConfig, userContext, operation } = traceContext;
			if (![
				"oracledb.Connection.execute",
				"oracledb.Connection.executeMany",
				"oracledb.ExecuteMessage"
			].includes(operation)) return;
			const sqlStatement = callLevelConfig?.statement ?? (typeof traceContext.args?.[0] === "string" ? traceContext.args[0] : void 0);
			const dbName = connectLevelConfig.dbUniqueName;
			const sqlCommand = sqlStatement ? parseNormalizedOperationName(sqlStatement) : "";
			userContext.span.updateName(`${operation}:${sqlCommand}${dbName ? ` ${dbName}` : ""}`);
		}
		/**
		* Updates the span with final traceContext attributes which are updated
		* after the exported function call.
		*
		* @param traceContext - Context containing span instance, connection configs, and execution status/errors.
		* @param roundTrip - Optional flag. When true, skips recording bind values for internal round-trip spans generated for exported functions.
		* @returns The attribute map used for recording database client operation duration metrics.
		*/
		_updateFinalSpanAttributes(traceContext, roundTrip = false) {
			const span = traceContext.userContext.span;
			const connAttrs = traceContext.connectLevelConfig ? this._getConnectionSpanAttributes(traceContext.connectLevelConfig) : {};
			span.setAttributes(connAttrs);
			if (traceContext.callLevelConfig) this._setCallLevelAttributes(span, traceContext.callLevelConfig, roundTrip);
			if (traceContext.error) {
				span.recordException(traceContext.error);
				span.setStatus({
					code: _opentelemetry_api.SpanStatusCode.ERROR,
					message: traceContext.error.message
				});
			}
			const isBatch = traceContext.operation === "oracledb.Connection.executeMany";
			const metricsAttributes = {
				[_opentelemetry_semantic_conventions.ATTR_DB_SYSTEM_NAME]: require_semconv.DB_SYSTEM_NAME_VALUE_ORACLE_DB,
				[_opentelemetry_semantic_conventions.ATTR_DB_OPERATION_NAME]: parseMetricOperationName(traceContext.callLevelConfig?.statement, isBatch)
			};
			for (const attributeName of [
				_opentelemetry_semantic_conventions.ATTR_DB_NAMESPACE,
				_opentelemetry_semantic_conventions.ATTR_SERVER_PORT,
				_opentelemetry_semantic_conventions.ATTR_SERVER_ADDRESS
			]) {
				const value = connAttrs[attributeName];
				if (value !== void 0) metricsAttributes[attributeName] = value;
			}
			if (traceContext.error) {
				const errorCode = traceContext.error.code;
				if (errorCode !== void 0) metricsAttributes[_opentelemetry_semantic_conventions.ATTR_ERROR_TYPE] = String(errorCode);
			}
			return metricsAttributes;
		}
		_recordExecuteDuration(attributes, startExecTime) {
			if (startExecTime === void 0) return;
			require_metricUtils.recordOperationDuration(attributes, startExecTime);
		}
		_updatePool(pool) {
			require_metricUtils.updateCounter(pool);
		}
		setInstrumentConfig(config = {}) {
			this._instrumentConfig = config;
		}
		onEnterFn(traceContext) {
			if (this._shouldSkipInstrumentation()) return;
			const spanName = traceContext.operation;
			const spanAttributes = traceContext.connectLevelConfig ? this._getConnectionSpanAttributes(traceContext.connectLevelConfig) : {};
			traceContext.userContext = {
				span: this._getTracer().startSpan(spanName, {
					kind: _opentelemetry_api.SpanKind.CLIENT,
					attributes: spanAttributes
				}),
				startTime: (0, _opentelemetry_core.hrTime)()
			};
			if (traceContext.fn) {
				if (this._instrumentConfig.propagateTraceContextToSessionAction && (traceContext.operation === "oracledb.Connection.execute" || traceContext.operation === "oracledb.Connection.executeMany")) {
					const connection = traceContext.additionalConfig?.self;
					const traceparent = buildTraceparent(traceContext.userContext.span.spanContext());
					if (connection && "action" in connection && traceparent) try {
						connection.action = traceparent;
					} catch (err) {
						_opentelemetry_api.diag.debug("Failed to set connection.action for trace propagation", err);
					}
				}
				traceContext.fn = _opentelemetry_api.context.bind(_opentelemetry_api.trace.setSpan(_opentelemetry_api.context.active(), traceContext.userContext.span), traceContext.fn);
			}
			if (traceContext.operation === "oracledb.Connection.execute") this._handleExecuteCustomRequest(traceContext.userContext.span, traceContext);
		}
		onExitFn(traceContext) {
			const userContext = traceContext.userContext;
			if (!userContext?.span) return;
			const { span, startTime } = userContext;
			const { operation } = traceContext;
			const metricAttributes = this._updateFinalSpanAttributes(traceContext);
			if (operation === "oracledb.Connection.execute" || operation === "oracledb.Connection.executeMany") this._recordExecuteDuration(metricAttributes, startTime);
			switch (operation) {
				case "oracledb.Connection.execute": this._handleExecuteCustomResult(span, traceContext);
			}
			this._updateSpanName(traceContext);
			span.end();
		}
		onBeginRoundTrip(traceContext) {
			if (this._shouldSkipInstrumentation()) return;
			const spanName = traceContext.operation;
			traceContext.userContext = { span: this._getTracer().startSpan(spanName, {
				kind: _opentelemetry_api.SpanKind.CLIENT,
				attributes: {}
			}) };
		}
		onEndRoundTrip(traceContext) {
			if (!traceContext.userContext?.span) return;
			this._updateFinalSpanAttributes(traceContext, true);
			this._updateSpanName(traceContext);
			traceContext.userContext.span.end();
		}
		onPoolExpand(pool) {
			this._updatePool(pool);
		}
		onPoolShrink(pool) {
			this._updatePool(pool);
		}
		onPoolAcquire(pool) {
			this._updatePool(pool);
		}
		onPoolRelease(pool) {
			this._updatePool(pool);
		}
		onPoolWait(pool) {
			this._updatePool(pool);
		}
		onPoolRequestTimeout(pool) {
			this._updatePool(pool);
		}
		onPoolClose(pool) {
			this._updatePool(pool);
		}
	}
	return OracleTelemetryTraceHandler;
}
exports.buildTraceparent = buildTraceparent;
exports.getOracleTelemetryTraceHandlerClass = getOracleTelemetryTraceHandlerClass;

//# sourceMappingURL=OracleTelemetryTraceHandler.cjs.map