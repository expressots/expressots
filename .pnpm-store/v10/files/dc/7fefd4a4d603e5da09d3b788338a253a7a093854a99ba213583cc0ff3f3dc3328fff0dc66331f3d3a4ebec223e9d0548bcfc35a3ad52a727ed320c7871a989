/// <reference types="node" />
import { InstrumentationConfig } from "@opentelemetry/instrumentation";
import { Span } from "@opentelemetry/api";
/**
 * Function that can be used to serialize the db.query.text attribute
 * @param cmdName - The name of the command (eg. set, get, mset)
 * @param cmdArgs - Array of arguments passed to the command
 *
 * @returns serialized string that will be used as the db.query.text attribute.
 */
export type DbStatementSerializer = (cmdName: string, cmdArgs: Array<string | Buffer>) => string;
/**
 * Function that can be used to add custom attributes to span on response from redis server
 * @param span - The span created for the redis command, on which attributes can be set
 * @param cmdName - The name of the command (eg. set, get, mset)
 * @param cmdArgs - Array of arguments passed to the command
 * @param response - The response object which is returned to the user who called this command.
 *  Can be used to set custom attributes on the span.
 *  The type of the response varies depending on the specific command.
 */
export interface RedisResponseCustomAttributeFunction {
  (span: Span, cmdName: string, cmdArgs: Array<string | Buffer>, response: unknown): void;
}
export interface RedisInstrumentationConfig extends InstrumentationConfig {
  /** Custom serializer function for the db.query.text attribute */
  dbStatementSerializer?: DbStatementSerializer;
  /** Function for adding custom attributes on db response */
  responseHook?: RedisResponseCustomAttributeFunction;
  /** Require parent to create redis span, default when unset is false */
  requireParentSpan?: boolean;
}
//# sourceMappingURL=types.d.cts.map