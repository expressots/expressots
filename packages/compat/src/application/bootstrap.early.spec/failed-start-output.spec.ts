import { IWebServer } from "@expressots/shared";
import { Logger } from "../../provider/logger/logger.provider";
import { bootstrap } from "../bootstrap";

/**
 * An adapter holds output back during a start. The real one, in a process of
 * its own, is tested in adapter-express: `failed-start-output.spec.ts`.
 */
describe("a start that fails while the adapter holds output back", () => {
  const order: Array<string> = [];

  const failure = (AppClass: unknown): Promise<Error> =>
    bootstrap(AppClass as new () => IWebServer, { port: 0 }).then(
      () => {
        throw new Error("it started");
      },
      (error) => error,
    );

  beforeEach(() => {
    order.length = 0;
    jest.spyOn(Logger.prototype, "error").mockImplementation((message) => {
      order.push(String(message));
    });
  });

  afterEach(() => jest.restoreAllMocks());

  it("lets the output go before it logs the error", async () => {
    class App {
      static stopBuffering(): void {
        order.push("stop");
      }
      static flushBufferedLogs(): void {
        order.push("flush");
      }
      constructor() {
        throw new Error("no database");
      }
    }

    expect((await failure(App)).message).toBe("no database");
    expect(order).toEqual([
      "stop",
      "flush",
      expect.stringContaining("no database"),
    ]);
  });

  it("logs the error with an adapter that holds nothing back", async () => {
    class App {
      constructor() {
        throw new Error("no database");
      }
    }

    expect((await failure(App)).message).toBe("no database");
    expect(order).toEqual([expect.stringContaining("no database")]);
  });
});
