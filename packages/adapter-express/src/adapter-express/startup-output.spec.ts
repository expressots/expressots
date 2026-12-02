// What an application prints when it starts under a test run.
//
// Boots a real application through `createTestApp` and reads what reached
// standard output. A test run is not a person at a terminal, so it gets the
// compact banner, and the environment is named for what it is.

import "reflect-metadata";
import { createTestApp, CreateModule, type TestAppResult } from "@expressots/core";
import { AppExpress } from "./application-express";
import { controller, Get } from "./express-utils/decorators";

@controller("/startup-output")
class StartupOutputController {
  @Get("/") ping(): { ok: boolean } {
    return { ok: true };
  }
}

class StartupOutputApp extends AppExpress {
  private readonly modules = this.configContainer([CreateModule([StartupOutputController])]);
  globalConfiguration(): void {}
  async configureServices(): Promise<void> {}
  async postServerInitialization(): Promise<void> {}
  async serverShutdown(): Promise<void> {}
}

describe("startup output under a test run", () => {
  let testApp: TestAppResult | undefined;
  let output = "";

  beforeAll(async () => {
    const write = jest
      .spyOn(process.stdout, "write")
      .mockImplementation((chunk: string | Uint8Array): boolean => {
        output += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString();
        return true;
      });
    try {
      testApp = await createTestApp(StartupOutputApp, { autoCleanup: false });
    } finally {
      write.mockRestore();
    }
  });

  afterAll(async () => {
    await testApp?.cleanup();
  });

  it("names the environment test, not development", () => {
    expect(output).toContain("Environment: test");
    expect(output).not.toMatch(/Env(ironment)?: development/);
  });

  it("prints the compact banner, with no box drawing", () => {
    expect(output).not.toMatch(/[╔═║█]/);
    expect(output).toContain("ExpressoTS v");
  });

  it("keeps startup output short", () => {
    // The full banner was about 3.4 KB per boot.
    expect(Buffer.byteLength(output)).toBeLessThan(1024);
  });

  it("still serves requests", async () => {
    const response = await fetch(`${testApp!.baseUrl}/startup-output`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });
});
