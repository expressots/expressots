import { TediousInstrumentationConfig } from "./types.cjs";
import { InstrumentationBase, InstrumentationNodeModuleDefinition } from "@opentelemetry/instrumentation";
export declare class TediousInstrumentation extends InstrumentationBase<TediousInstrumentationConfig> {
  static readonly COMPONENT = "tedious";
  constructor(config?: TediousInstrumentationConfig);
  protected init(): InstrumentationNodeModuleDefinition[];
  private _patchConnect;
  private _buildTraceparent;
  /**
   * Fire a one-off `SET CONTEXT_INFO @opentelemetry_traceparent` on the same
   * connection. Marks the request with INJECTED_CTX so our patch skips it.
   */
  private _injectContextInfo;
  private _shouldInjectFor;
  private _patchQuery;
  private _patchCallbackQuery;
}
//# sourceMappingURL=instrumentation.d.cts.map