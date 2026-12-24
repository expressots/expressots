import { AmqplibInstrumentationConfig } from "./types.mjs";
import { InstrumentationBase, InstrumentationNodeModuleDefinition } from "@opentelemetry/instrumentation";
export declare class AmqplibInstrumentation extends InstrumentationBase<AmqplibInstrumentationConfig> {
  constructor(config?: AmqplibInstrumentationConfig);
  setConfig(config?: AmqplibInstrumentationConfig): void;
  protected init(): InstrumentationNodeModuleDefinition;
  private patchConnect;
  private unpatchConnect;
  private patchChannelModel;
  private unpatchChannelModel;
  private getConnectPatch;
  private getChannelEmitPatch;
  private getAckAllPatch;
  private getAckPatch;
  private getConsumePatch;
  private getConfirmedPublishPatch;
  private getPublishPatch;
  private createPublishSpan;
  private endConsumerSpan;
  private endAllSpansOnChannel;
  private callConsumeEndHook;
  private checkConsumeTimeoutOnChannel;
}
//# sourceMappingURL=amqplib.d.mts.map