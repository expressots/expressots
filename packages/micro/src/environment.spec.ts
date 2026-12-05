import { micro } from "./micro";

// What a deployed Lambda function looks like: AWS_LAMBDA_FUNCTION_NAME set,
// NODE_ENV not. Node-only: the environment is changed for one test at a time.
describe("the environment on AWS Lambda", () => {
  const saved = { node: process.env.NODE_ENV, lambda: process.env.AWS_LAMBDA_FUNCTION_NAME };

  afterEach(() => {
    if (saved.node === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = saved.node;
    if (saved.lambda === undefined) delete process.env.AWS_LAMBDA_FUNCTION_NAME;
    else process.env.AWS_LAMBDA_FUNCTION_NAME = saved.lambda;
  });

  const failing = () =>
    micro()
      .get("/users", () => [])
      .get("/boom", () => {
        throw new Error("connect ECONNREFUSED db.internal:5432 user=admin");
      });

  it("is production when NODE_ENV is not set", async () => {
    delete process.env.NODE_ENV;
    process.env.AWS_LAMBDA_FUNCTION_NAME = "orders";
    const app = failing();
    const quiet = jest.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const error = await (await app.handler(new Request("https://lambda.test/boom"))).json();
      expect(error.detail).toBe("An unexpected error occurred.");
      const missing = await (await app.handler(new Request("https://lambda.test/user"))).json();
      expect(missing.suggestions).toBeUndefined();
    } finally {
      quiet.mockRestore();
    }
  });

  it("follows NODE_ENV when it is set", async () => {
    process.env.NODE_ENV = "development";
    process.env.AWS_LAMBDA_FUNCTION_NAME = "orders";
    const missing = await (await failing().handler(new Request("https://lambda.test/user"))).json();
    expect(missing.suggestions).toBeDefined();
  });
});
