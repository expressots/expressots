import { WinstonInstrumentationConfig } from "./types.cjs";
import { InstrumentationBase, InstrumentationNodeModuleDefinition } from "@opentelemetry/instrumentation";
export declare class WinstonInstrumentation extends InstrumentationBase<WinstonInstrumentationConfig> {
  constructor(config?: WinstonInstrumentationConfig);
  protected init(): InstrumentationNodeModuleDefinition[];
  private _callHook;
  private _getPatchedWrite;
  private _getPatchedLog;
  private _getPatchedConfigure;
  private _handleLogCorrelation;
  private _winstonLevelFromSeverity;
  private _getPermissiveLevel;
}
//# sourceMappingURL=instrumentation.d.cts.map