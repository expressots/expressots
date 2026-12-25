import { AwsSdkInstrumentationConfig } from "./types.mjs";
import { InstrumentationBase, InstrumentationModuleDefinition } from "@opentelemetry/instrumentation";
export declare class AwsInstrumentation extends InstrumentationBase<AwsSdkInstrumentationConfig> {
  static readonly component = "aws-sdk";
  private servicesExtensions;
  constructor(config?: AwsSdkInstrumentationConfig);
  protected init(): InstrumentationModuleDefinition[];
  protected patchV3ConstructStack(moduleExports: any, moduleVersion?: string): any;
  protected unpatchV3ConstructStack(moduleExports: any): any;
  protected patchV3SmithyClient(moduleExports: any, moduleVersion?: string): any;
  protected unpatchV3SmithyClient(moduleExports: any): any;
  private _startAwsV3Span;
  private _callUserPreRequestHook;
  private _callUserResponseHook;
  private _callUserExceptionResponseHook;
  private _getV3ConstructStackPatch;
  private _getV3SmithyClientSendPatch;
  private patchV3MiddlewareStack;
  private _getV3MiddlewareStackClonePatch;
  private _getV3MiddlewareStackResolvePatch;
  private _callOriginalFunction;
  _updateMetricInstruments(): void;
}
//# sourceMappingURL=aws-sdk.d.mts.map