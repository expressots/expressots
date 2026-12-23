import "reflect-metadata";
import type { NextFunction, Request, Response } from "express";
import { Logger } from "@expressots/core";
import { InversifyExpressServer } from "../inversify-express-server";

jest.mock("../guard-utils", () => ({
  getControllerGuards: jest.fn().mockReturnValue([class TestGuard {}]),
  getMethodGuards: jest.fn().mockReturnValue([]),
}));

class GuardedController {
  action(): string {
    return "ok";
  }
}

function buildGuardedHandler(container: { isBound: jest.Mock; get: jest.Mock }): {
  handler: (req: Request, res: Response, next: NextFunction) => Promise<void>;
  executeRouteHandler: jest.Mock;
} {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const server = Object.create(InversifyExpressServer.prototype) as any;
  server._container = container;
  server.executeRouteHandler = jest.fn().mockResolvedValue(undefined);

  return {
    handler: server.handlerFactory("GuardedController", "action", [], GuardedController),
    executeRouteHandler: server.executeRouteHandler,
  };
}

describe("InversifyExpressServer.handlerFactory()", () => {
  it("runs guard middleware before the route handler when guards are configured", async () => {
    const container = {
      isBound: jest.fn().mockReturnValue(true),
      get: jest.fn().mockReturnValue({
        execute: (_req: Request, _res: Response, next: NextFunction) => next(),
      }),
    };
    const { handler, executeRouteHandler } = buildGuardedHandler(container);

    await handler({ path: "/secure" } as Request, {} as Response, jest.fn());

    expect(container.get).toHaveBeenCalled();
    expect(executeRouteHandler).toHaveBeenCalled();
  });

  it.each([
    ["is not set up", { isBound: jest.fn().mockReturnValue(false), get: jest.fn() }],
    [
      "cannot be created",
      {
        isBound: jest.fn((service: unknown) => service !== Logger),
        get: jest.fn(() => {
          throw new Error("guard init failed");
        }),
      },
    ],
  ])("answers 500 and logs once when the guard system %s", async (_case, container) => {
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => undefined);
    const { handler, executeRouteHandler } = buildGuardedHandler(container);
    const res = {
      status: jest.fn().mockReturnThis(),
      type: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
    };
    const next = jest.fn();

    await handler({ path: "/secure" } as Request, res as unknown as Response, next);
    await handler({ path: "/secure" } as Request, res as unknown as Response, next);

    expect(executeRouteHandler).not.toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.type).toHaveBeenCalledWith("application/problem+json");
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "https://doc.expresso-ts.com/docs/errors/internal-server-error",
        status: 500,
        errorCode: "EXP4004",
      }),
    );
    expect(errorSpy).toHaveBeenCalledTimes(1);
    errorSpy.mockRestore();
  });

  it("forwards guard errors to Express error middleware", async () => {
    const guardError = new Error("guard denied");
    const container = {
      isBound: jest.fn().mockReturnValue(true),
      get: jest.fn().mockReturnValue({
        execute: (_req: Request, _res: Response, next: NextFunction) => next(guardError),
      }),
    };
    const { handler } = buildGuardedHandler(container);
    const next = jest.fn();

    await handler({ path: "/secure" } as Request, {} as Response, next);

    expect(next).toHaveBeenCalledWith(guardError);
  });
});
