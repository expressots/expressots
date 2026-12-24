"use strict";
const require_semconv = require("./semconv.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_core = require("@opentelemetry/core");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
// src/metricUtils.ts
let operationDuration;
let connectionsCount;
let connectionPendingRequests;
let connectionsTimeouts;
let poolStatusOpen;
let connectionsCounterState = /* @__PURE__ */ new WeakMap();
const EMPTY_COUNTER_STATE = {
	idle: 0,
	pending: 0,
	used: 0,
	timeouts: 0
};
function createEmptyCounterState() {
	return { ...EMPTY_COUNTER_STATE };
}
function getCurrentPoolState(pool) {
	if (pool.status !== poolStatusOpen) return createEmptyCounterState();
	const statistics = pool.getStatistics?.();
	return {
		used: pool.connectionsInUse,
		idle: pool.connectionsOpen - pool.connectionsInUse,
		pending: statistics?.currentQueueLength ?? 0,
		timeouts: statistics?.requestTimeouts ?? 0
	};
}
function getPoolName(pool) {
	return pool.poolAlias?.trim() || pool.connectString?.trim() || "default";
}
function setMetricInstruments(meter) {
	connectionsCounterState = /* @__PURE__ */ new WeakMap();
	connectionsCount = meter.createUpDownCounter(require_semconv.METRIC_DB_CLIENT_CONNECTION_COUNT, {
		description: "The number of connections that are currently in state described by the state attribute.",
		unit: "{connection}"
	});
	connectionPendingRequests = meter.createUpDownCounter(require_semconv.METRIC_DB_CLIENT_CONNECTION_PENDING_REQUESTS, {
		description: "The number of current pending requests for an open connection.",
		unit: "{request}"
	});
	connectionsTimeouts = meter.createCounter(require_semconv.METRIC_DB_CLIENT_CONNECTION_TIMEOUTS, {
		description: "The number of connection timeouts that have occurred trying to obtain a connection from the pool.",
		unit: "{timeout}"
	});
	operationDuration = meter.createHistogram(_opentelemetry_semantic_conventions.METRIC_DB_CLIENT_OPERATION_DURATION, {
		description: "Duration of database client operations.",
		unit: "s",
		valueType: _opentelemetry_api.ValueType.DOUBLE,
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
}
function setPoolStatusOpen(status) {
	poolStatusOpen = status;
}
function updateCounter(pool) {
	if (!pool) return;
	const prev = connectionsCounterState.get(pool) ?? createEmptyCounterState();
	const curr = getCurrentPoolState(pool);
	const poolName = getPoolName(pool);
	const deltaUsed = curr.used - prev.used;
	const deltaIdle = curr.idle - prev.idle;
	const deltaPending = curr.pending - prev.pending;
	const deltaTimeouts = Math.max(curr.timeouts - prev.timeouts, 0);
	const poolAttr = { [require_semconv.ATTR_DB_CLIENT_CONNECTION_POOL_NAME]: poolName };
	connectionsCount.add(deltaUsed, {
		...poolAttr,
		[require_semconv.ATTR_DB_CLIENT_CONNECTION_STATE]: require_semconv.DB_CLIENT_CONNECTION_STATE_VALUE_USED
	});
	connectionsCount.add(deltaIdle, {
		...poolAttr,
		[require_semconv.ATTR_DB_CLIENT_CONNECTION_STATE]: require_semconv.DB_CLIENT_CONNECTION_STATE_VALUE_IDLE
	});
	connectionPendingRequests.add(deltaPending, poolAttr);
	connectionsTimeouts.add(deltaTimeouts, poolAttr);
	if (pool.status === poolStatusOpen) connectionsCounterState.set(pool, curr);
	else connectionsCounterState.delete(pool);
}
function recordOperationDuration(metricsAttributes, startExecTime) {
	const durationSeconds = (0, _opentelemetry_core.hrTimeToMilliseconds)((0, _opentelemetry_core.hrTimeDuration)(startExecTime, (0, _opentelemetry_core.hrTime)())) / 1e3;
	operationDuration.record(durationSeconds, metricsAttributes);
}
exports.getPoolName = getPoolName;
exports.recordOperationDuration = recordOperationDuration;
exports.setMetricInstruments = setMetricInstruments;
exports.setPoolStatusOpen = setPoolStatusOpen;
exports.updateCounter = updateCounter;

//# sourceMappingURL=metricUtils.cjs.map