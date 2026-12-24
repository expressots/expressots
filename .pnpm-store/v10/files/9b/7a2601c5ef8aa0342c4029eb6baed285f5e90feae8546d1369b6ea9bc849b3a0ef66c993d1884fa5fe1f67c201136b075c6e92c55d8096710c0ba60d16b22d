import { Instrumentation, InstrumentationConfig } from "../../types.cjs";
import { massUnwrap, massWrap, unwrap, wrap } from "../../shimmer.cjs";
import { InstrumentationAbstract } from "../../instrumentation.cjs";
/**
 * Base abstract class for instrumenting node plugins
 */
export declare abstract class InstrumentationBase<ConfigType extends InstrumentationConfig = InstrumentationConfig> extends InstrumentationAbstract<ConfigType> implements Instrumentation<ConfigType> {
  private _modules;
  private _hooks;
  private _requireInTheMiddleSingleton;
  /**
   * Returned by isEnabled(). Here the base enable() and disable() set it, so
   * subclasses only read it. The published typings come from this file on
   * every platform, but the browser InstrumentationBase leaves enable() and
   * disable() to subclasses, which must set it themselves.
   */
  protected _enabled: boolean;
  constructor(instrumentationName: string, instrumentationVersion: string, config: ConfigType);
  protected _wrap: typeof wrap;
  protected _unwrap: typeof unwrap;
  protected _massWrap: typeof massWrap;
  protected _massUnwrap: typeof massUnwrap;
  private _warnOnPreloadedModules;
  private _extractPackageVersion;
  private _onRequire;
  enable(): void;
  disable(): void;
  isEnabled(): boolean;
}
//# sourceMappingURL=instrumentation.d.cts.map