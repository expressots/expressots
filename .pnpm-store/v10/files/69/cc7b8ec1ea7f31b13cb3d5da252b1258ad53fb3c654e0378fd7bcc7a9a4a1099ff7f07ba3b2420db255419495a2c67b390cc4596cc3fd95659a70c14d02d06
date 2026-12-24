import { MongooseInstrumentationConfig } from "./types.cjs";
import { InstrumentationBase, InstrumentationModuleDefinition } from "@opentelemetry/instrumentation";
export declare class MongooseInstrumentation extends InstrumentationBase<MongooseInstrumentationConfig> {
  constructor(config?: MongooseInstrumentationConfig);
  protected init(): InstrumentationModuleDefinition;
  private patch;
  private unpatch;
  private patchAggregateExec;
  private patchQueryExec;
  private patchOnModelMethods;
  private _patchDocumentUpdateMethods;
  private patchModelStatic;
  private patchModelAggregate;
  private patchAndCaptureSpanContext;
  private _startSpan;
  private _handleResponse;
  private _callOriginalFunction;
}
//# sourceMappingURL=mongoose.d.cts.map