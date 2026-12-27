import { micro } from "./micro";

// Each runtime without NODE_ENV, or with an empty one, answers as production:
// whoever forgot the variable tells strangers nothing. Node-only: the
// environment is changed for one test at a time.
describe("the environment", () => {
  const saved = { ...process.env };

  afterEach(() => {
    process.env = { ...saved };
  });

  const answers = async () => {
    const app = micro()
      .get("/users", () => [])
      .get("/boom", () => {
        throw new Error("connect ECONNREFUSED db.internal:5432 user=admin");
      });
    const quiet = jest.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const error = await (await app.handler(new Request("https://api.test/boom"))).json();
      const missing = await (await app.handler(new Request("https://api.test/user"))).json();
      return { detail: error.detail, suggests: missing.suggestions !== undefined };
    } finally {
      quiet.mockRestore();
    }
  };

  it.each([
    ["Node", undefined, {}],
    ["Node", "", {}],
    ["AWS Lambda", undefined, { AWS_LAMBDA_FUNCTION_NAME: "orders" }],
  ])("is production on %s with NODE_ENV %p", async (_, value, variables) => {
    delete process.env.NODE_ENV;
    Object.assign(process.env, variables, value === undefined ? {} : { NODE_ENV: value });
    expect(await answers()).toEqual({
      detail: "An unexpected error occurred.",
      suggests: false,
    });
  });

  it("follows NODE_ENV when it is set", async () => {
    Object.assign(process.env, { NODE_ENV: "development", AWS_LAMBDA_FUNCTION_NAME: "orders" });
    expect(await answers()).toEqual({
      detail: "connect ECONNREFUSED db.internal:5432 user=admin",
      suggests: true,
    });
  });
});
