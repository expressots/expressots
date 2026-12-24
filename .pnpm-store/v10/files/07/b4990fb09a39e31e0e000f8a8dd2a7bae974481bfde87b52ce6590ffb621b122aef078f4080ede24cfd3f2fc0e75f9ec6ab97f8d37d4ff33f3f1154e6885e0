import { InstrumentationAbstract } from "../../instrumentation.cjs";
import { Instrumentation, InstrumentationConfig } from "../../types.cjs";
/**
 * Base abstract class for instrumenting web plugins
 */
export declare abstract class InstrumentationBase<ConfigType extends InstrumentationConfig = InstrumentationConfig> extends InstrumentationAbstract<ConfigType> implements Instrumentation<ConfigType> {
  /** Subclasses set this to true when their enable() succeeds and to false in
   * their disable(); isEnabled() returns it. */
  protected _enabled: boolean;
  constructor(instrumentationName: string, instrumentationVersion: string, config: ConfigType);
  /** Returns `_enabled`, which stays false unless the subclass's enable() sets it. */
  isEnabled(): boolean;
}
//# sourceMappingURL=instrumentation.d.cts.map