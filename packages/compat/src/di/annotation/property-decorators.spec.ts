/**
 * ts-jest reports type errors, so this file fails to compile when one of these
 * decorators stops being accepted where it works, or when an
 * `@ts-expect-error` line starts to compile.
 */

import "reflect-metadata";
import {
  Container,
  inject,
  injectable,
  named,
  optional,
  tagged,
  targetName,
  unmanaged,
} from "../inversify";

const CACHE = Symbol("Cache");

describe("@optional(), @named() and @tagged()", () => {
  @injectable()
  class OnProperties {
    @inject(CACHE) @optional() public cache?: string;
    @inject(CACHE) @named("fast") public fast!: string;
    @inject(CACHE) @tagged("size", 5) public sized!: string;
    @inject("absent") @optional() public absent = "default";
  }

  @injectable()
  class OnParameters {
    constructor(
      @inject("absent") @optional() public readonly absent: unknown,
      @inject(CACHE) @named("fast") public readonly fast: string,
      @inject(CACHE) @tagged("size", 5) public readonly sized: string,
    ) {}
  }

  const container = new Container();
  container.bind(CACHE).toConstantValue("plain").whenTargetIsDefault();
  container.bind(CACHE).toConstantValue("fast").whenTargetNamed("fast");
  container.bind(CACHE).toConstantValue("sized").whenTargetTagged("size", 5);
  container.bind(OnProperties).toSelf();
  container.bind(OnParameters).toSelf();

  it("work on a property", () => {
    expect(container.get(OnProperties)).toEqual({
      cache: "plain",
      fast: "fast",
      sized: "sized",
      absent: "default",
    });
  });

  it("work on a constructor parameter", () => {
    expect(container.get(OnParameters)).toEqual({
      absent: undefined,
      fast: "fast",
      sized: "sized",
    });
  });

  it("are refused on a method", () => {
    class OnMethods {
      // @ts-expect-error a method is not injected
      @optional() public one(): void {}
      // @ts-expect-error a method is not injected
      @tagged("size", 5) public two(): void {}
    }
    expect(OnMethods).toBeDefined();
  });
});

describe("@targetName() and @unmanaged()", () => {
  const refused = "must be applied to the parameters of a class constructor";

  it("work on a constructor parameter", () => {
    @injectable()
    class OnParameters {
      constructor(
        @inject("cache") @targetName("cache") public readonly cache: string,
        @unmanaged() public readonly size = 5,
      ) {}
    }
    const container = new Container();
    const names: Array<string> = [];
    container
      .bind("cache")
      .toConstantValue("plain")
      .when(({ target }) => names.push(target.name.value()) > 0);
    container.bind(OnParameters).toSelf();

    expect(container.get(OnParameters)).toEqual({ cache: "plain", size: 5 });
    expect(names).toEqual(["cache"]);
  });

  it("do not compile on a property, where they throw", () => {
    expect(() => {
      class Named {
        // @ts-expect-error it throws at run time
        @targetName("cache") public cache!: string;
      }
      return Named;
    }).toThrow(refused);
    expect(() => {
      class Unmanaged {
        // @ts-expect-error it throws at run time
        @unmanaged() public size!: number;
      }
      return Unmanaged;
    }).toThrow(refused);
  });
});
