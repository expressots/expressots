import { ResourceMetrics } from "@opentelemetry/sdk-metrics";
import { Resource } from "@opentelemetry/resources";
type PrometheusDataTypeLiteral = 'counter' | 'gauge' | 'histogram' | 'summary' | 'untyped';
interface PrometheusMetadata {
  help: string;
  unit: string;
  type: PrometheusDataTypeLiteral;
}
export declare class PrometheusSerializer {
  private _prefix;
  private _appendTimestamp;
  private _additionalAttributes;
  private _withResourceConstantLabels;
  private _withoutScopeInfo;
  private _withoutTargetInfo;
  private _previousMetadataConflicts;
  constructor(prefix?: string, appendTimestamp?: boolean, withResourceConstantLabels?: RegExp, withoutTargetInfo?: boolean, withoutScopeInfo?: boolean);
  serialize(resourceMetrics: ResourceMetrics): string;
  private _filterResourceConstantLabels;
  private _warnMetadataConflict;
  private _collectMetricFamilies;
  private _serializeMetricData;
  private _getPrometheusMetricName;
  private _serializeSingularDataPoint;
  private _serializeHistogramDataPoint;
  protected _serializeResource(resource: Resource, metadata?: PrometheusMetadata, writeMetadata?: boolean): string;
}
export {};
//# sourceMappingURL=PrometheusSerializer.d.cts.map