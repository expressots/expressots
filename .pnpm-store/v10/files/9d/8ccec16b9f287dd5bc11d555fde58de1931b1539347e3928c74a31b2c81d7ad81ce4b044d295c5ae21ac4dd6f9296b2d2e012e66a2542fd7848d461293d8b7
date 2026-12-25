import { InstrumentationConfig as InstrumentationConfig$1 } from "./types.cjs";
import * as api from "@opentelemetry/api";
import { InstrumentationBase, InstrumentationNodeModuleDefinition } from "@opentelemetry/instrumentation";
import * as Memcached from "memcached";
export declare class MemcachedInstrumentation extends InstrumentationBase<InstrumentationConfig$1> {
  static readonly COMPONENT = "memcached";
  static readonly DEFAULT_CONFIG: InstrumentationConfig$1;
  constructor(config?: InstrumentationConfig$1);
  setConfig(config?: InstrumentationConfig$1): void;
  init(): InstrumentationNodeModuleDefinition[];
  wrapCommand(moduleVersion: undefined | string, original: (queryCompiler: () => Memcached.CommandData, server?: string) => any): (this: Memcached, queryCompiler: () => Memcached.CommandData, server?: string) => any;
  wrapQueryCompiler(original: () => Memcached.CommandData, client: Memcached, server: undefined | string, callbackContext: api.Context, span: api.Span): (this: Memcached) => Memcached.CommandData;
  private ensureWrapped;
}
//# sourceMappingURL=instrumentation.d.cts.map