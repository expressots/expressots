import "@opentelemetry/api";
import "@opentelemetry/resources";
/**
 * Well-known symbol used by Node.js `util.inspect` (and `console.*`) to
 * render an object via a custom representation. Defined as a global Symbol
 * so it works without importing from `node:util`, keeping this module safe
 * for browser builds (where the symbol is simply never looked up).
 */
export declare const inspectCustom: unique symbol;
export type InspectFn = (value: unknown, options: unknown) => string;
export interface InspectStylizeOptions {
  depth?: number | null;
  stylize?: (text: string, styleType: string) => string;
}
//# sourceMappingURL=inspect.d.mts.map