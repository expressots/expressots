import { MySQLInstrumentationConfig } from "./types.mjs";
import { InstrumentationBase, InstrumentationNodeModuleDefinition } from "@opentelemetry/instrumentation";
export declare class MySQLInstrumentation extends InstrumentationBase<MySQLInstrumentationConfig> {
  private _connectionsCount;
  constructor(config?: MySQLInstrumentationConfig);
  protected _updateMetricInstruments(): void;
  /**
   * Convenience function for updating the `db.client.connection.count` metric.
   */
  private _connCountAdd;
  protected init(): InstrumentationNodeModuleDefinition[];
  private _patchCreateConnection;
  private _patchCreatePool;
  private _patchPoolEnd;
  private _patchCreatePoolCluster;
  private _patchAdd;
  private _patchGetConnection;
  private _getConnectionCallbackPatchFn;
  private _patchQuery;
  private _patchCallbackQuery;
  private _setPoolCallbacks;
}
//# sourceMappingURL=instrumentation.d.mts.map