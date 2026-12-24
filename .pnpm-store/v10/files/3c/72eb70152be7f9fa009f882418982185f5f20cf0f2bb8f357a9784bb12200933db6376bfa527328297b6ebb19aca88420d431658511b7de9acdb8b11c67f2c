import { InstrumentationConfig } from "@opentelemetry/instrumentation";
import { Context, Span } from "@opentelemetry/api";
import { Context as Context$1 } from "aws-lambda";
export type RequestHook = (span: Span, hookInfo: {
  event: any;
  context: Context$1;
}) => void;
export type ResponseHook = (span: Span, hookInfo: {
  err?: Error | string | null;
  res?: any;
}) => void;
export type EventContextExtractor = (event: any, context: Context$1) => Context;
export interface AwsLambdaInstrumentationConfig extends InstrumentationConfig {
  requestHook?: RequestHook;
  responseHook?: ResponseHook;
  eventContextExtractor?: EventContextExtractor;
  lambdaHandler?: string;
  lambdaStartTime?: number;
  useGlobalPropagatorForSqsExtraction?: boolean;
}
//# sourceMappingURL=types.d.cts.map