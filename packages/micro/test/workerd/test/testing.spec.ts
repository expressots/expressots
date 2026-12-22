/**
 * createTestApp() from @expressots/core/testing with a v5 application,
 * inside workerd: requests in process, start() and stop(), and mocks.
 */

import { expect, it } from "vitest";
import {
  GET,
  controller,
  createApp,
  createModule,
  inject,
  provideSingleton,
} from "@expressots/core/next";
import { createTestApp } from "@expressots/core/testing";

@provideSingleton()
class Clock {
  running = false;
  bootstrap(): void {
    this.running = true;
  }
  shutdown(): void {
    this.running = false;
  }
}

@controller("/clock")
class ClockController {
  private readonly clock = inject(Clock);
  @GET("/") read(): { running: boolean } {
    return { running: this.clock.running };
  }
}

const app = createApp([createModule([ClockController], { name: "ClockModule" })]);

it("tests a v5 application on workerd, as on Node", async () => {
  const test = await createTestApp(app, { autoCleanup: false });
  await test.request.get("/clock").expectStatus(200).expectBody({ running: true }).execute();
  await test.request.get("/none").expectBodyPath("errorCode", "EXP2003").execute();
  await test.cleanup();
  expect(test.app.get(Clock).running).toBe(false);

  const mocked = await createTestApp(app, {
    autoCleanup: false,
    mockProviders: [{ provide: Clock, useValue: { running: false } }],
  });
  await mocked.request.get("/clock").expectBody({ running: false }).execute();
  await mocked.cleanup();
});
