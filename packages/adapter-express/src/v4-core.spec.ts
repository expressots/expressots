const CORE = "@expressots/core";

/** Load the package where core has only these of its real exports. */
function loadWith(core: (real: object) => object): () => void {
  return () =>
    jest.isolateModules(() => {
      jest.doMock(CORE, () => core(jest.requireActual(CORE)));
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require("./index");
    });
}

describe("@expressots/core beside the adapter", () => {
  afterEach(() => jest.dontMock(CORE));

  it("is EXP1012 where it is v5, before a name it lacks is used", () => {
    const load = loadWith((real) => ({
      FrameworkError: (real as { FrameworkError: unknown }).FrameworkError,
    }));
    expect(load).toThrow('"@expressots/core": "npm:@expressots/compat@^5.0.0"');
    expect(load).toThrow("with npm: npm install @expressots/core@npm:@expressots/compat@5)");
    expect(load).toThrow("Code: EXP1012");
  });

  it("is accepted where it is v4's API", () => {
    expect(loadWith((real) => real)).not.toThrow();
  });
});
