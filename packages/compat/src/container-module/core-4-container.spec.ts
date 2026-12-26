import { Container, interfaces } from "../di/inversify.js";
import { FrameworkError } from "../diagnostics/index.js";
import { CreateModule } from "./container-module.js";

class HealthController {}

describe("a container of core 4, from an adapter below 5", () => {
  it("is refused with EXP4018 when it loads a module", () => {
    // What core 4's bind() returns: the same object, without the mark.
    const bind = (() => ({ _binding: {} })) as unknown as interfaces.Bind;
    const { registry } = CreateModule([HealthController]);
    const load = (): unknown =>
      (registry as (bind: interfaces.Bind) => unknown)(bind);

    expect(load).toThrow(FrameworkError);
    expect(load).toThrow(
      '"@expressots/adapter-express" and "@expressots/shared" to "^5.0.0"',
    );
    expect(load).toThrow("Code: EXP4018");
  });

  it("is not another copy of this package, as with its two builds", () => {
    let OtherContainer!: typeof Container;
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      OtherContainer = require("../di/inversify").Container;
    });
    expect(OtherContainer).not.toBe(Container);
    const container = new OtherContainer();
    expect(() =>
      container.load(CreateModule([HealthController])),
    ).not.toThrow();
  });
});
