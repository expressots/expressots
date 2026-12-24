import { heldPromise, isPending } from "../micro.js";

/**
 * Forward every property of `real`'s prototype that `light` does not define
 * itself to the object `toReal` builds, so the light object behaves as the
 * real one in everything it does not do faster. The promise of a body's
 * reader, such as `json()`, can be awaited later, as `ctx.body()`'s can.
 *
 * @param listed - `for...in` lists what it lists of the real one.
 */
export function forward(
  light: object,
  real: object,
  toReal: (self: object) => object,
  listed = false,
): void {
  for (const name of Reflect.ownKeys(real)) {
    if (name === "constructor" || Object.prototype.hasOwnProperty.call(light, name)) continue;
    const descriptor = Object.getOwnPropertyDescriptor(real, name) as PropertyDescriptor;
    const enumerable = listed && descriptor.enumerable;
    if (typeof descriptor.value === "function") {
      Object.defineProperty(light, name, {
        configurable: true,
        enumerable,
        writable: true,
        value(this: object, ...args: Array<unknown>) {
          const target = toReal(this) as Record<PropertyKey, (...a: Array<unknown>) => unknown>;
          const result = target[name as string](...args);
          return isPending(result) ? heldPromise(result) : result;
        },
      });
    } else if (descriptor.get) {
      Object.defineProperty(light, name, {
        configurable: true,
        enumerable,
        get(this: object) {
          return (toReal(this) as Record<PropertyKey, unknown>)[name as string];
        },
        set:
          descriptor.set &&
          function (this: object, value: unknown): void {
            (toReal(this) as Record<PropertyKey, unknown>)[name as string] = value;
          },
      });
    }
  }
}
