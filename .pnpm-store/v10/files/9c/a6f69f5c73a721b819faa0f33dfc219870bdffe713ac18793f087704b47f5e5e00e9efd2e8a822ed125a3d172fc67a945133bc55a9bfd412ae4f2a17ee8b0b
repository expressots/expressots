import { Resource } from "@opentelemetry/resources";
import { AnyValue, Attributes, HrTime, SeverityNumber, SpanContext } from "@opentelemetry/api";
import { InstrumentationScope } from "@opentelemetry/core";
export interface ReadableLogRecord {
  readonly hrTime: HrTime;
  readonly hrTimeObserved: HrTime;
  readonly spanContext?: SpanContext;
  readonly severityText?: string;
  readonly severityNumber?: SeverityNumber;
  readonly body?: AnyValue;
  readonly eventName?: string;
  readonly resource: Resource;
  /**
   * The instrumentation scope associated with this log record. Identity of this object
   * MUST be stable across identical scopes, as it is intended be used for efficient scope-based
   * filtering and grouping.
   */
  readonly instrumentationScope: InstrumentationScope & {
    attributes?: Attributes;
    droppedAttributesCount?: number;
  };
  readonly attributes: Attributes;
  readonly droppedAttributesCount: number;
}
//# sourceMappingURL=ReadableLogRecord.d.cts.map