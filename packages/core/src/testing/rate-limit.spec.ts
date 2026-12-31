/** `rateLimit()` of `@expressots/micro/node` under `createTestApp()`. */

import { rateLimit } from "@expressots/micro/node";
import { GET, controller, createApp, createModule } from "../next/index";
import { createTestApp } from "./index";

describe("rateLimit()", () => {
  const shared = rateLimit({ max: 2 });

  @controller("/limited")
  class LimitedController {
    @GET("/", { middleware: [shared] }) read(): string {
      return "in";
    }

    @GET("/too", { middleware: [shared] }) readToo(): string {
      return "in";
    }
  }
  const limited = createApp([createModule([LimitedController])]);

  it("counts from zero for each test application, also for two open at once", async () => {
    const first = await createTestApp(limited);
    const second = await createTestApp(limited);
    const get = async (
      test: typeof first,
      path: string,
      status: number,
    ): Promise<unknown> =>
      test.request.get(path).expectStatus(status).execute();
    try {
      await get(first, "/limited", 200);
      await get(first, "/limited/too", 200);
      await get(first, "/limited", 429);
      await get(second, "/limited", 200);
      await get(second, "/limited", 200);
      await get(second, "/limited/too", 429);
      await get(first, "/limited", 429);
    } finally {
      await first.cleanup();
      await second.cleanup();
    }
    const third = await createTestApp(limited);
    await get(third, "/limited", 200);
    await third.cleanup();
  });
});
