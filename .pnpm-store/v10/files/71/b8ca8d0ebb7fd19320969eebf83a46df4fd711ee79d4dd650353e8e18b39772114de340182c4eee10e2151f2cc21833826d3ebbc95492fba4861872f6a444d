let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_sdk_metrics = require("@opentelemetry/sdk-metrics");
let _opentelemetry_core = require("@opentelemetry/core");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
// src/PrometheusSerializer.ts
const ATTR_OTEL_SCOPE_SCHEMA_URL = "otel.scope.schema_url";
function createPrometheusMetadata(help, unit, type) {
	return {
		help,
		unit,
		type
	};
}
function escapeCharacter(char) {
	return char === "\n" ? "\\n" : `\\${char}`;
}
function escapeString(str) {
	return str.replace(/[\\\n]/g, escapeCharacter);
}
function quoteDiagnosticValue(value) {
	return JSON.stringify(value);
}
/**
* String Attribute values are converted directly to Prometheus attribute values.
* Non-string values are represented as JSON-encoded strings.
*
* Note: This does *not* currently guard against unserializable attribute
* values, e.g. BigInt or circular references. This is relying, as is
* the sdk-metrics package, that users follow the requirement to only use
* simple attributes. (See OTEP 4485.)
*/
function escapeAttributeValue(val = "") {
	let str;
	if (typeof val !== "string") str = JSON.stringify(val);
	else str = val;
	return str.replace(/[\\\n"]/g, escapeCharacter);
}
const invalidCharacterRegex = /[^a-z0-9_]/gi;
const multipleUnderscoreRegex = /_{2,}/g;
/**
* Ensures metric names are valid Prometheus metric names by removing
* characters allowed by OpenTelemetry but disallowed by Prometheus.
*
* https://prometheus.io/docs/concepts/data_model/#metric-names-and-attributes
*
* 1. Names must match `[a-zA-Z_:][a-zA-Z0-9_:]*`
*
* 2. Colons are reserved for user defined recording rules.
* They should not be used by exporters or direct instrumentation.
*
* OpenTelemetry metric names are already validated in the Meter when they are created,
* and they match the format `[a-zA-Z][a-zA-Z0-9_.\-]*` which is very close to a valid
* prometheus metric name, so we only need to strip characters valid in OpenTelemetry
* but not valid in prometheus and replace them with '_'.
*
* @param name name to be sanitized
*/
function sanitizePrometheusMetricName(name) {
	return name.replace(invalidCharacterRegex, "_").replace(multipleUnderscoreRegex, "_");
}
/**
* @private
*
* Helper method which assists in enforcing the naming conventions for metric
* names in Prometheus
* @param name the name of the metric
* @param type the kind of metric
* @returns string
*/
function enforcePrometheusNamingConvention(name, data) {
	if (!name.endsWith("_total") && data.dataPointType === _opentelemetry_sdk_metrics.DataPointType.SUM && data.isMonotonic) name = name + "_total";
	return name;
}
function valueString(value) {
	if (value === 1e400) return "+Inf";
	else if (value === -1e400) return "-Inf";
	else return `${value}`;
}
function toPrometheusType(metricData) {
	switch (metricData.dataPointType) {
		case _opentelemetry_sdk_metrics.DataPointType.SUM:
			if (metricData.isMonotonic) return "counter";
			return "gauge";
		case _opentelemetry_sdk_metrics.DataPointType.GAUGE: return "gauge";
		case _opentelemetry_sdk_metrics.DataPointType.HISTOGRAM: return "histogram";
		default: return "untyped";
	}
}
function serializeAttributes(attributes) {
	let attributesStr = "";
	for (const [key, val] of Object.entries(attributes)) {
		const sanitizedAttributeName = sanitizePrometheusMetricName(key);
		attributesStr += `${attributesStr.length > 0 ? "," : ""}${sanitizedAttributeName}="${escapeAttributeValue(val)}"`;
	}
	return attributesStr;
}
function stringify(metricName, attributesStr, value, timestamp, additionalAttributes) {
	if (additionalAttributes) {
		const additionalAttributesStr = serializeAttributes(additionalAttributes);
		if (additionalAttributesStr.length > 0) attributesStr += `${attributesStr.length > 0 ? "," : ""}${additionalAttributesStr}`;
	}
	if (attributesStr.length > 0) metricName += `{${attributesStr}}`;
	return `${metricName} ${valueString(value)}${timestamp !== void 0 ? " " + String(timestamp) : ""}\n`;
}
const NO_REGISTERED_METRICS = "# no registered metrics";
var PrometheusSerializer = class {
	_prefix;
	_appendTimestamp;
	_additionalAttributes;
	_withResourceConstantLabels;
	_withoutScopeInfo;
	_withoutTargetInfo;
	_previousMetadataConflicts = /* @__PURE__ */ new Set();
	constructor(prefix, appendTimestamp = false, withResourceConstantLabels, withoutTargetInfo, withoutScopeInfo) {
		if (prefix) this._prefix = prefix + "_";
		this._appendTimestamp = appendTimestamp;
		this._withResourceConstantLabels = withResourceConstantLabels;
		this._withoutScopeInfo = !!withoutScopeInfo;
		this._withoutTargetInfo = !!withoutTargetInfo;
	}
	serialize(resourceMetrics) {
		let str = "";
		let resource = "";
		const metricFamilies = this._collectMetricFamilies(resourceMetrics);
		this._additionalAttributes = this._filterResourceConstantLabels(resourceMetrics.resource.attributes, this._withResourceConstantLabels);
		for (const [name, family] of metricFamilies) {
			if (family.metadata === void 0) continue;
			let writeMetadata = true;
			if (name === "target_info" && !this._withoutTargetInfo) {
				resource = this._serializeResource(resourceMetrics.resource, family.metadata, writeMetadata);
				writeMetadata = false;
			}
			for (const { metric, scope } of family.metrics) {
				const metricStr = this._serializeMetricData(metric, scope, name, family.metadata, writeMetadata);
				if (metricStr) {
					str += metricStr + "\n";
					writeMetadata = false;
				}
			}
		}
		if (str === "") str += NO_REGISTERED_METRICS;
		return resource + str;
	}
	_filterResourceConstantLabels(attributes, pattern) {
		if (pattern) {
			const filteredAttributes = {};
			for (const [key, value] of Object.entries(attributes)) if (key.match(pattern)) filteredAttributes[key] = value;
			return filteredAttributes;
		}
	}
	_warnMetadataConflict(currentMetadataConflicts, kind, name, firstValue, secondValue, selected) {
		const key = `${kind}:${name}:${selected ?? ""}`;
		if (currentMetadataConflicts.has(key)) return;
		currentMetadataConflicts.add(key);
		if (this._previousMetadataConflicts.has(key)) return;
		const formattedValues = `${quoteDiagnosticValue(firstValue)}, ${quoteDiagnosticValue(secondValue)}`;
		if (selected === void 0) _opentelemetry_api.diag.warn(`Conflicting ${kind} comments for metric "${name}": ${formattedValues}; dropping the metric.`);
		else _opentelemetry_api.diag.warn(`Conflicting ${kind} comments for metric "${name}": ${formattedValues}; exporting ${quoteDiagnosticValue(selected)}.`);
	}
	_collectMetricFamilies(resourceMetrics) {
		const metricFamilies = /* @__PURE__ */ new Map();
		const currentMetadataConflicts = /* @__PURE__ */ new Set();
		if (!this._withoutTargetInfo) metricFamilies.set("target_info", {
			metadata: createPrometheusMetadata("Target metadata", "", "gauge"),
			metrics: []
		});
		for (const scopeMetrics of resourceMetrics.scopeMetrics) for (const metric of scopeMetrics.metrics) {
			const name = this._getPrometheusMetricName(metric);
			if (name === void 0) continue;
			const type = toPrometheusType(metric);
			const family = metricFamilies.get(name);
			if (family === void 0) {
				metricFamilies.set(name, {
					metadata: createPrometheusMetadata(metric.descriptor.description, metric.descriptor.unit, type),
					metrics: [{
						metric,
						scope: scopeMetrics.scope
					}]
				});
				continue;
			}
			const metadata = family.metadata;
			if (metadata === void 0) continue;
			if (metadata.type !== type) {
				this._warnMetadataConflict(currentMetadataConflicts, "TYPE", name, metadata.type, type, void 0);
				family.metadata = void 0;
				family.metrics = [];
				continue;
			}
			family.metrics.push({
				metric,
				scope: scopeMetrics.scope
			});
		}
		for (const [name, family] of metricFamilies) {
			const metadata = family.metadata;
			if (metadata === void 0) continue;
			for (const { metric } of family.metrics) {
				const { description: help, unit } = metric.descriptor;
				if (help) {
					if (!metadata.help) metadata.help = help;
					else if (metadata.help !== help) this._warnMetadataConflict(currentMetadataConflicts, "HELP", name, metadata.help, help, metadata.help);
				}
				if (unit) {
					if (!metadata.unit) metadata.unit = unit;
					else if (metadata.unit !== unit) this._warnMetadataConflict(currentMetadataConflicts, "UNIT", name, metadata.unit, unit, metadata.unit);
				}
			}
		}
		this._previousMetadataConflicts = currentMetadataConflicts;
		return metricFamilies;
	}
	_serializeMetricData(metricData, scope, normalizedName, metadata, writeMetadata = true) {
		const name = normalizedName ?? this._getPrometheusMetricName(metricData);
		if (name === void 0) return "";
		const currentMetadata = metadata ?? createPrometheusMetadata(metricData.descriptor.description, metricData.descriptor.unit, toPrometheusType(metricData));
		const help = `# HELP ${name} ${escapeString(currentMetadata.help || "description missing")}`;
		const unit = currentMetadata.unit ? `\n# UNIT ${name} ${escapeString(currentMetadata.unit)}` : "";
		const type = `# TYPE ${name} ${currentMetadata.type}`;
		const dataPointType = metricData.dataPointType;
		let additionalAttributes;
		if (this._withoutScopeInfo) additionalAttributes = this._additionalAttributes;
		else {
			const scopeInfo = { [_opentelemetry_semantic_conventions.ATTR_OTEL_SCOPE_NAME]: scope.name };
			if (scope.schemaUrl) scopeInfo[ATTR_OTEL_SCOPE_SCHEMA_URL] = scope.schemaUrl;
			if (scope.version) scopeInfo[_opentelemetry_semantic_conventions.ATTR_OTEL_SCOPE_VERSION] = scope.version;
			additionalAttributes = Object.assign(scopeInfo, this._additionalAttributes);
		}
		let results = "";
		switch (dataPointType) {
			case _opentelemetry_sdk_metrics.DataPointType.SUM:
			case _opentelemetry_sdk_metrics.DataPointType.GAUGE:
				results = metricData.dataPoints.map((it) => this._serializeSingularDataPoint(name, metricData, it, additionalAttributes)).join("");
				break;
			case _opentelemetry_sdk_metrics.DataPointType.HISTOGRAM:
				results = metricData.dataPoints.map((it) => this._serializeHistogramDataPoint(name, metricData, it, additionalAttributes)).join("");
				break;
			default: _opentelemetry_api.diag.error(`Unrecognizable DataPointType: ${dataPointType} for metric "${name}"`);
		}
		return `${writeMetadata ? `${help}${unit}\n${type}\n` : ""}${results}`.trim();
	}
	_getPrometheusMetricName(metricData) {
		let name = sanitizePrometheusMetricName(escapeString(metricData.descriptor.name));
		if (this._prefix) name = `${this._prefix}${name}`;
		if (name === "") {
			_opentelemetry_api.diag.error(`Normalization for metric "${metricData.descriptor.name}" resulted in empty name`);
			return;
		} else if (name === "_") {
			_opentelemetry_api.diag.error(`Normalization for metric "${metricData.descriptor.name}" resulted in an invalid name: "_"`);
			return;
		} else if (name[0] >= "0" && name[0] <= "9") name = `_${name}`;
		return enforcePrometheusNamingConvention(name, metricData);
	}
	_serializeSingularDataPoint(name, data, dataPoint, additionalAttributes) {
		let results = "";
		const { value, attributes } = dataPoint;
		const timestamp = (0, _opentelemetry_core.hrTimeToMilliseconds)(dataPoint.endTime);
		results += stringify(name, serializeAttributes(attributes), value, this._appendTimestamp ? timestamp : void 0, additionalAttributes);
		return results;
	}
	_serializeHistogramDataPoint(name, data, dataPoint, additionalAttributes) {
		let results = "";
		const attributesStr = serializeAttributes(dataPoint.attributes);
		const histogram = dataPoint.value;
		const timestamp = (0, _opentelemetry_core.hrTimeToMilliseconds)(dataPoint.endTime);
		/** Histogram["bucket"] is not typed with `number` */
		for (const key of ["count", "sum"]) {
			const value = histogram[key];
			if (value != null) results += stringify(name + "_" + key, attributesStr, value, this._appendTimestamp ? timestamp : void 0, additionalAttributes);
		}
		let cumulativeSum = 0;
		const countEntries = histogram.buckets.counts.entries();
		let infiniteBoundaryDefined = false;
		for (const [idx, val] of countEntries) {
			cumulativeSum += val;
			const upperBound = histogram.buckets.boundaries[idx];
			/** HistogramAggregator is producing different boundary output -
			* in one case not including infinity values, in other -
			* full, e.g. [0, 100] and [0, 100, Infinity]
			* we should consider that in export, if Infinity is defined, use it
			* as boundary
			*/
			if (upperBound === void 0 && infiniteBoundaryDefined) break;
			if (upperBound === 1e400) infiniteBoundaryDefined = true;
			results += stringify(name + "_bucket", attributesStr, cumulativeSum, this._appendTimestamp ? timestamp : void 0, Object.assign({}, additionalAttributes, { le: upperBound === void 0 || upperBound === 1e400 ? "+Inf" : String(upperBound) }));
		}
		return results;
	}
	_serializeResource(resource, metadata = createPrometheusMetadata("Target metadata", "", "gauge"), writeMetadata = true) {
		if (this._withoutTargetInfo === true) return "";
		const name = "target_info";
		const help = `# HELP ${name} ${escapeString(metadata.help)}`;
		const unit = metadata.unit ? `\n# UNIT ${name} ${escapeString(metadata.unit)}` : "";
		const type = `# TYPE ${name} ${metadata.type}`;
		const results = stringify(name, serializeAttributes(resource.attributes), 1).trim();
		return `${writeMetadata ? `${help}${unit}\n${type}\n` : ""}${results}\n`;
	}
};
exports.PrometheusSerializer = PrometheusSerializer;

//# sourceMappingURL=PrometheusSerializer.cjs.map