import { KnexInstrumentationConfig } from "./types.mjs";
import { InstrumentationBase, InstrumentationNodeModuleDefinition } from "@opentelemetry/instrumentation";
export declare class KnexInstrumentation extends InstrumentationBase<KnexInstrumentationConfig> {
  constructor(config?: KnexInstrumentationConfig);
  setConfig(config?: KnexInstrumentationConfig): void;
  init(): InstrumentationNodeModuleDefinition;
  private getRunnerNodeModuleFileInstrumentation;
  private getClientNodeModuleFileInstrumentation;
  private createQueryWrapper;
  private storeContext;
  ensureWrapped(obj: any, methodName: string, wrapper: (original: any) => any): void;
}
//# sourceMappingURL=instrumentation.d.mts.map