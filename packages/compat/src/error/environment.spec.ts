import { isProductionEnvironment } from "./environment";

describe("isProductionEnvironment", () => {
  const savedEnv = process.env.NODE_ENV;
  const savedNavigator = Object.getOwnPropertyDescriptor(
    globalThis,
    "navigator",
  );

  const runOn = (userAgent: string | undefined): void => {
    Object.defineProperty(globalThis, "navigator", {
      value: userAgent === undefined ? undefined : { userAgent },
      configurable: true,
    });
  };

  afterEach(() => {
    if (savedEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = savedEnv;
    if (savedNavigator)
      Object.defineProperty(globalThis, "navigator", savedNavigator);
    else delete (globalThis as { navigator?: unknown }).navigator;
  });

  it("follows NODE_ENV when it is set, on any runtime", () => {
    runOn("Cloudflare-Workers");
    process.env.NODE_ENV = "development";
    expect(isProductionEnvironment()).toBe(false);
    process.env.NODE_ENV = "production";
    expect(isProductionEnvironment()).toBe(true);
  });

  it("treats a Cloudflare Worker with no NODE_ENV as production", () => {
    delete process.env.NODE_ENV;
    runOn("Cloudflare-Workers");
    expect(isProductionEnvironment()).toBe(true);
  });

  it("treats an AWS Lambda function with no NODE_ENV as production", () => {
    delete process.env.NODE_ENV;
    runOn("Node.js/22");
    process.env.AWS_LAMBDA_FUNCTION_NAME = "orders";
    try {
      expect(isProductionEnvironment()).toBe(true);
      process.env.NODE_ENV = "development";
      expect(isProductionEnvironment()).toBe(false);
    } finally {
      delete process.env.AWS_LAMBDA_FUNCTION_NAME;
    }
  });

  it("treats Node with no NODE_ENV as development, as before", () => {
    delete process.env.NODE_ENV;
    runOn("Node.js/22");
    expect(isProductionEnvironment()).toBe(false);
    runOn(undefined);
    expect(isProductionEnvironment()).toBe(false);
  });
});
