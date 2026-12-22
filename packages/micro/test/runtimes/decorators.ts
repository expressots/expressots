/** Says which decorators the runtime compiled, so a run in the wrong mode fails. */
let second: unknown;
const look = (...args: Array<unknown>): void => void (second = args[1]);

class Probe {
  // @ts-ignore: typed for neither mode.
  @look
  method(): void {}
}

describe("the decorators of this run", () => {
  it(`are ${process.env.MICRO_DECORATORS}`, () => {
    // Standard ones get a context object, legacy ones the member's name.
    expect(typeof second === "object" ? "standard" : "legacy").toBe(process.env.MICRO_DECORATORS);
    expect(typeof Probe.prototype.method).toBe("function");
  });
});
