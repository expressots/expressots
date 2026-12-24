import { UndiciInstrumentationConfig } from "./types.mjs";
import { InstrumentationBase } from "@opentelemetry/instrumentation";
import { ConfigProvider } from "@opentelemetry/api-config";
export declare class UndiciInstrumentation extends InstrumentationBase<UndiciInstrumentationConfig> {
  private _channelSubs;
  private _recordFromReq;
  private _httpClientDurationHistogram;
  constructor(config?: UndiciInstrumentationConfig);
  /** Merges settings from declarative config into the current config. */
  setConfigProvider(configProvider: ConfigProvider): void;
  protected init(): undefined;
  disable(): void;
  enable(): void;
  protected _updateMetricInstruments(): void;
  private subscribeToChannel;
  private parseRequestHeaders;
  private onRequestCreated;
  private onRequestHeaders;
  private onResponseHeaders;
  private onDone;
  private onError;
  private recordRequestDuration;
  private getRequestMethod;
}
//# sourceMappingURL=undici.d.mts.map