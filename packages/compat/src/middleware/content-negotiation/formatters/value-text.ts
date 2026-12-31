/**
 * A value as text. `String()` throws for an object without a usable
 * `toString()`, as one made with `Object.create(null)` is: it gets the text
 * that any other object has.
 */
export function valueText(value: unknown): string {
  try {
    return String(value);
  } catch {
    return Array.isArray(value)
      ? value.map((item) => valueText(item ?? "")).join(",")
      : Object.prototype.toString.call(value);
  }
}
