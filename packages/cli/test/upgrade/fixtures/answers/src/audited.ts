/** A decorator of the project's own, for TypeScript's legacy setting. */
export function audited(target: new (...args: Array<any>) => object): void {
    Object.defineProperty(target, "audited", { value: true });
}
