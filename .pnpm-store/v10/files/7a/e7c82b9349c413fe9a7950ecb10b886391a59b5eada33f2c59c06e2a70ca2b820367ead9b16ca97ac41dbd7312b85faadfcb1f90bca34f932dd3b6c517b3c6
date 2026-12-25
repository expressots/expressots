let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_sdk_metrics = require("@opentelemetry/sdk-metrics");
const require_internal = require("../common/internal.cjs");
// src/metrics/internal.ts
function toResourceMetrics(resourceMetrics, encoder) {
	const processedResource = require_internal.createResource(resourceMetrics.resource, encoder);
	return {
		resource: processedResource,
		schemaUrl: processedResource.schemaUrl,
		scopeMetrics: toScopeMetrics(resourceMetrics.scopeMetrics, encoder)
	};
}
function toScopeMetrics(scopeMetrics, encoder) {
	return Array.from(scopeMetrics.map((metrics) => ({
		scope: require_internal.createInstrumentationScope(metrics.scope, encoder),
		metrics: metrics.metrics.map((metricData) => toMetric(metricData, encoder)),
		schemaUrl: metrics.scope.schemaUrl
	})));
}
function toMetric(metricData, encoder) {
	const out = {
		name: metricData.descriptor.name,
		description: metricData.descriptor.description || void 0,
		unit: metricData.descriptor.unit || void 0
	};
	const aggregationTemporality = toAggregationTemporality(metricData.aggregationTemporality);
	switch (metricData.dataPointType) {
		case _opentelemetry_sdk_metrics.DataPointType.SUM:
			out.sum = {
				aggregationTemporality,
				isMonotonic: metricData.isMonotonic,
				dataPoints: toSingularDataPoints(metricData, encoder)
			};
			break;
		case _opentelemetry_sdk_metrics.DataPointType.GAUGE:
			out.gauge = { dataPoints: toSingularDataPoints(metricData, encoder) };
			break;
		case _opentelemetry_sdk_metrics.DataPointType.HISTOGRAM:
			out.histogram = {
				aggregationTemporality,
				dataPoints: toHistogramDataPoints(metricData, encoder)
			};
			break;
		case _opentelemetry_sdk_metrics.DataPointType.EXPONENTIAL_HISTOGRAM: out.exponentialHistogram = {
			aggregationTemporality,
			dataPoints: toExponentialHistogramDataPoints(metricData, encoder)
		};
	}
	return out;
}
function toSingularDataPoint(dataPoint, valueType, encoder) {
	const out = {
		attributes: require_internal.toAttributes(dataPoint.attributes, encoder),
		startTimeUnixNano: encoder.encodeHrTime(dataPoint.startTime),
		timeUnixNano: encoder.encodeHrTime(dataPoint.endTime)
	};
	switch (valueType) {
		case _opentelemetry_api.ValueType.INT:
			out.asInt = dataPoint.value;
			break;
		case _opentelemetry_api.ValueType.DOUBLE: out.asDouble = encoder.encodeDouble(dataPoint.value);
	}
	return out;
}
function toSingularDataPoints(metricData, encoder) {
	return metricData.dataPoints.map((dataPoint) => {
		return toSingularDataPoint(dataPoint, metricData.descriptor.valueType, encoder);
	});
}
function toHistogramDataPoints(metricData, encoder) {
	return metricData.dataPoints.map((dataPoint) => {
		const histogram = dataPoint.value;
		return {
			attributes: require_internal.toAttributes(dataPoint.attributes, encoder),
			bucketCounts: histogram.buckets.counts,
			explicitBounds: histogram.buckets.boundaries,
			count: histogram.count,
			sum: encodeOptionalDouble(histogram.sum, encoder),
			min: encodeOptionalDouble(histogram.min, encoder),
			max: encodeOptionalDouble(histogram.max, encoder),
			startTimeUnixNano: encoder.encodeHrTime(dataPoint.startTime),
			timeUnixNano: encoder.encodeHrTime(dataPoint.endTime)
		};
	});
}
function toExponentialHistogramDataPoints(metricData, encoder) {
	return metricData.dataPoints.map((dataPoint) => {
		const histogram = dataPoint.value;
		return {
			attributes: require_internal.toAttributes(dataPoint.attributes, encoder),
			count: histogram.count,
			min: encodeOptionalDouble(histogram.min, encoder),
			max: encodeOptionalDouble(histogram.max, encoder),
			sum: encodeOptionalDouble(histogram.sum, encoder),
			positive: {
				offset: histogram.positive.offset,
				bucketCounts: histogram.positive.bucketCounts
			},
			negative: {
				offset: histogram.negative.offset,
				bucketCounts: histogram.negative.bucketCounts
			},
			scale: histogram.scale,
			zeroCount: histogram.zeroCount,
			startTimeUnixNano: encoder.encodeHrTime(dataPoint.startTime),
			timeUnixNano: encoder.encodeHrTime(dataPoint.endTime)
		};
	});
}
function encodeOptionalDouble(value, encoder) {
	return value === void 0 ? void 0 : encoder.encodeDouble(value);
}
function toAggregationTemporality(temporality) {
	switch (temporality) {
		case _opentelemetry_sdk_metrics.AggregationTemporality.DELTA: return 1;
		case _opentelemetry_sdk_metrics.AggregationTemporality.CUMULATIVE: return 2;
	}
}
function createExportMetricsServiceRequest(resourceMetrics, encoder) {
	return { resourceMetrics: resourceMetrics.map((metrics) => toResourceMetrics(metrics, encoder)) };
}
exports.createExportMetricsServiceRequest = createExportMetricsServiceRequest;
exports.toMetric = toMetric;
exports.toResourceMetrics = toResourceMetrics;
exports.toScopeMetrics = toScopeMetrics;

//# sourceMappingURL=internal.cjs.map