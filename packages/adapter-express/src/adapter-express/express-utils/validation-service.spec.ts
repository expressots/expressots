import type { Request, Response } from "express";
import { ValidationService } from "./validation-service";
import { validatedBody, validatedQuery } from "./validation-decorators";
import { ZodValidatorAdapter } from "@expressots/core";

function fakeSchema(predicate: (value: unknown) => boolean) {
  return {
    safeParseAsync: async (data: unknown) =>
      predicate(data)
        ? { success: true as const, data }
        : { success: false as const, error: { issues: [{ message: "invalid" }] } },
  };
}

describe("ValidationService", () => {
  it("tracks enabled state and exposes helpers", () => {
    const service = new ValidationService();
    expect(service.isEnabled()).toBe(false);

    service.enable({
      adapters: [ZodValidatorAdapter],
      smartDetection: false,
      autoDetection: false,
    });
    expect(service.isEnabled()).toBe(true);
    expect(service.getRegistry()).toBeDefined();
    expect(service.getSmartDetector()).toBeDefined();
    expect(service.getErrorFormatter()).toBeDefined();

    service.disable();
    expect(service.isEnabled()).toBe(false);
  });

  it("returns args unchanged when validation is disabled", async () => {
    const service = new ValidationService();
    class Controller {
      create(_dto: unknown): void {}
    }
    const args = [{ ok: true }];
    const res = {
      status: jest.fn().mockReturnThis(),
      type: jest.fn().mockReturnThis(),
      json: jest.fn(),
    } as unknown as Response;

    const result = await service.validateParameters({} as Request, res, Controller, "create", args);

    expect(result).toBe(args);
  });

  it("validates decorated body parameters and returns transformed args", async () => {
    const service = new ValidationService();
    service.enable({
      adapters: [ZodValidatorAdapter],
      smartDetection: false,
      autoDetection: false,
    });

    class CreateDto {}
    class Controller {
      create(_dto: CreateDto): void {}
    }
    const schema = fakeSchema((value) => typeof value === "object" && value !== null);
    validatedBody(schema)(Controller.prototype, "create", 0);

    const res = {
      status: jest.fn().mockReturnThis(),
      type: jest.fn().mockReturnThis(),
      json: jest.fn(),
    } as unknown as Response;
    const req = { body: { name: "Ada" } } as Request;

    const result = await service.validateParameters(req, res, Controller, "create", [req.body]);

    expect(result).toEqual([{ name: "Ada" }]);
    expect(res.status).not.toHaveBeenCalled();
  });

  it("returns validation errors for invalid decorated query parameters", async () => {
    const service = new ValidationService();
    service.enable({
      adapters: [ZodValidatorAdapter],
      smartDetection: false,
      autoDetection: false,
    });

    class ItemsController {
      search(_page: string): void {}
    }
    validatedQuery(fakeSchema(() => false))(ItemsController.prototype, "search", 0);

    const req = { query: { page: "bad" } } as unknown as Request;
    const res = {
      status: jest.fn().mockReturnThis(),
      type: jest.fn().mockReturnThis(),
      json: jest.fn(),
    } as unknown as Response;

    const result = await service.validateParameters(req, res, ItemsController, "search", ["bad"]);

    expect(result).toBeNull();
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it("uses smart detection when enabled and no explicit validation metadata exists", async () => {
    const service = new ValidationService();
    service.enable({
      adapters: [ZodValidatorAdapter],
      smartDetection: true,
      autoDetection: false,
    });

    class Controller {
      create(_dto: unknown): void {}
    }

    const req = { body: { email: "not-an-email" } } as unknown as Request;
    const res = {
      status: jest.fn().mockReturnThis(),
      type: jest.fn().mockReturnThis(),
      json: jest.fn(),
    } as unknown as Response;

    const result = await service.validateParameters(req, res, Controller, "create", [req.body]);

    expect(result === null || Array.isArray(result)).toBe(true);
  });

  it("scopes validation errors to named parameters", async () => {
    const service = new ValidationService();
    service.enable({
      adapters: [ZodValidatorAdapter],
      smartDetection: false,
      autoDetection: false,
    });

    class ItemsController {
      search(_id: string): void {}
    }

    const schema = fakeSchema(() => false);
    validatedQuery("id", schema)(ItemsController.prototype, "search", 0);

    const req = { query: { id: "bad" } } as unknown as Request;
    const res = {
      status: jest.fn().mockReturnThis(),
      type: jest.fn().mockReturnThis(),
      json: jest.fn(),
    } as unknown as Response;

    await service.validateParameters(req, res, ItemsController, "search", ["bad"]);

    expect(res.status).toHaveBeenCalledWith(400);
  });
});

describe("ValidationService.appliesWithoutSchema()", () => {
  it("is false when only a schema named in a decorator is applied", () => {
    const service = new ValidationService();
    service.enableExplicitOnly();

    expect(service.appliesWithoutSchema()).toBe(false);
  });

  it("is true when a schema is inferred from the parameter types", () => {
    const service = new ValidationService();
    service.enable({ smartDetection: false });

    expect(service.appliesWithoutSchema()).toBe(true);
  });

  it("is true when fields are detected by name", () => {
    const service = new ValidationService();
    service.enable({ autoDetection: false, smartDetection: true });

    expect(service.appliesWithoutSchema()).toBe(true);
  });

  it("is false with both switched off", () => {
    const service = new ValidationService();
    service.enable({ autoDetection: false, smartDetection: false });

    expect(service.appliesWithoutSchema()).toBe(false);
  });
});
