// src/metrics/index.ts
const MetricsExporterMetricsHelper = {
	name: "metric_data_point",
	countItems: (request) => {
		let count = 0;
		for (const scopeMetrics of request.scopeMetrics) for (const metric of scopeMetrics.metrics) count += metric.dataPoints.length;
		return count;
	}
};
exports.MetricsExporterMetricsHelper = MetricsExporterMetricsHelper;

//# sourceMappingURL=index.cjs.map