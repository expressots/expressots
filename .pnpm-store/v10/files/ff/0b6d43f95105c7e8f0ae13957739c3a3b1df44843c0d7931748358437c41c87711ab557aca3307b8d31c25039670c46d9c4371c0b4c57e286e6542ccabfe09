import { ConfigProvider } from "@opentelemetry/api-config";
import { DiagLogger } from "@opentelemetry/api";
/**
 * Typed reads over one declarative config node. Each getter takes a dotted path
 * relative to the node and returns the value only when it is present and of the
 * expected type. A type mismatch warns; a missing or null property is silent, so
 * the instrumentation keeps its existing value.
 */
export interface ConfigPropertiesReader {
  getBoolean(path: string): boolean | undefined;
  getString(path: string): string | undefined;
  getNumber(path: string): number | undefined;
  getStringArray(path: string): string[] | undefined;
  getBooleanArray(path: string): boolean[] | undefined;
  getNumberArray(path: string): number[] | undefined;
}
/**
 * Maps declarative config onto an instrumentation's config fields. Called with
 * two typed readers:
 *
 * - `own`: this instrumentation's own node, `instrumentation/development.js.<name>`.
 * - `general`: the shared `instrumentation/development.general` node.
 *
 * Build the return value from the reader getters. Annotating the return type as
 * `Partial<MyConfig>` is what type-checks the mapping: a getter whose type does
 * not match the target field, or a field name that does not exist, fails to
 * compile. A getter yields `undefined` for a missing, null or wrong-typed
 * property, and those are pruned before merging, so an unset property keeps the
 * instrumentation's current value.
 *
 * ```ts
 * (own, general): Partial<MyConfig> => ({
 *   someField: own.getString('some_field'),
 *   captured: { headers: general.getStringArray('http.client.request_captured_headers') },
 * })
 * ```
 */
export type DeclarativeConfigReader<ConfigType> = (own: ConfigPropertiesReader, general: ConfigPropertiesReader) => Partial<ConfigType>;
/**
 * Read an instrumentation's declarative config and map it onto config fields.
 *
 * Builds typed readers over the instrumentation's own node and the shared
 * `general` node, passes them to `reader`, and returns a partial config to merge
 * over the current one. Nested fields are deep-merged with `currentConfig`, so
 * declarative config that sets one leaf does not drop sibling leaves set in
 * code. Reading never throws (a reader error is caught and warned), because
 * `setConfigProvider()` must not. Properties the instrumentation owns but the
 * reader did not read are reported together as unhandled.
 *
 * ```ts
 * setConfigProvider(configProvider: ConfigProvider): void {
 *   const config = readDeclarativeConfig({
 *     configProvider,
 *     instrumentationName: this.instrumentationName,
 *     generalDomains: ['http'],
 *     currentConfig: this.getConfig() as Record<string, unknown>,
 *     diag: this._diag,
 *     reader: (own, general): Partial<MyConfig> => ({
 *       redactedQueryParams: own.getStringArray('redacted_query_params'),
 *     }),
 *   });
 *   if (Object.keys(config).length > 0) {
 *     this.setConfig({ ...this.getConfig(), ...config });
 *   }
 * }
 * ```
 */
export declare function readDeclarativeConfig<ConfigType>(opts: {
  configProvider: ConfigProvider;
  instrumentationName: string;
  reader: DeclarativeConfigReader<ConfigType>;
  /**
   * The `general` domains this instrumentation is responsible for, e.g.
   * `['http']`. Unhandled properties are reported for these domains only,
   * because `general` is shared between instrumentations.
   */
  generalDomains?: string[];
  /**
   * The instrumentation's current config. Nested fields are merged over the
   * matching branch of this, so declarative config that sets one leaf does not
   * drop sibling leaves set in code.
   */
  currentConfig?: Record<string, unknown>;
  diag?: DiagLogger;
}): Partial<ConfigType>;
//# sourceMappingURL=readDeclarativeConfig.d.cts.map