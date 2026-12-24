import { PgInstrumentationConfig } from "./types.mjs";
import { InstrumentationBase, InstrumentationNodeModuleDefinition } from "@opentelemetry/instrumentation";
import { ConfigProvider } from "@opentelemetry/api-config";
export declare class PgInstrumentation extends InstrumentationBase<PgInstrumentationConfig> {
  private _operationDuration;
  private _connectionsCount;
  private _connectionMax;
  private _connectionPendingRequests;
  private _poolMaxValues;
  private _connectionsCounter;
  constructor(config?: PgInstrumentationConfig);
  /** Merges settings from declarative config into the current config. */
  setConfigProvider(configProvider: ConfigProvider): void;
  _updateMetricInstruments(): void;
  protected init(): InstrumentationNodeModuleDefinition[];
  private _patchPgClient;
  private _unpatchPgClient;
  private _getClientConnectPatch;
  private recordOperationDuration;
  private _getClientQueryPatch;
  private _setPoolConnectEventListeners;
  private _recordPoolMax;
  private _removePoolMax;
  private _getPoolConnectPatch;
  private _getPoolEndPatch;
}
//# sourceMappingURL=instrumentation.d.mts.map