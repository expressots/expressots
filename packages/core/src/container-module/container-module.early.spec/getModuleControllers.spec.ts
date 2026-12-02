// The controllers a module lists: what the HTTP adapter reads to decide
// which controllers an application serves.

import "reflect-metadata";
import { ContainerModule, type interfaces } from "../../di/inversify";
import {
  CreateModule,
  combineModules,
  createModule,
  getModuleControllers,
} from "../container-module";

class OrderController {}
class UserController {}
class ReportController {}

describe("getModuleControllers()", () => {
  it("returns the controllers a module was created with, in order", () => {
    const module = CreateModule([OrderController, UserController]);

    expect(getModuleControllers(module)).toEqual([
      OrderController,
      UserController,
    ]);
  });

  it("returns them whatever else the module was given", () => {
    const withScope = CreateModule([OrderController], "Singleton");
    const withBindings = CreateModule(
      [UserController],
      (bind: interfaces.Bind) => {
        bind("token").toConstantValue(1);
      },
    );

    expect(getModuleControllers(withScope)).toEqual([OrderController]);
    expect(getModuleControllers(withBindings)).toEqual([UserController]);
  });

  it("returns the controllers of every module in a combined module", () => {
    const combined = combineModules(
      CreateModule([OrderController]),
      CreateModule([UserController, ReportController]),
    );

    expect(getModuleControllers(combined)).toEqual([
      OrderController,
      UserController,
      ReportController,
    ]);
  });

  it("follows combined modules that are themselves combined", () => {
    const inner = combineModules(CreateModule([OrderController]));
    const outer = combineModules(inner, CreateModule([UserController]));

    expect(getModuleControllers(outer)).toEqual([
      OrderController,
      UserController,
    ]);
  });

  it("returns nothing for a module with no controllers", () => {
    expect(getModuleControllers(CreateModule([]))).toEqual([]);
    expect(getModuleControllers(createModule(() => {}))).toEqual([]);
    expect(getModuleControllers(new ContainerModule(() => {}))).toEqual([]);
  });

  it("does not change when the array the module was given changes", () => {
    const given = [OrderController];
    const module = CreateModule(given);
    given.push(UserController);

    expect(getModuleControllers(module)).toEqual([OrderController]);
  });

  it("is found by another copy of the package", () => {
    // A copy loaded twice (the ES module build beside the CommonJS one)
    // has its own module state, and shares only registered symbols.
    const module = CreateModule([OrderController]);
    const key = Symbol.for("expressots.module.controllers");

    expect((module as unknown as Record<symbol, unknown>)[key]).toEqual([
      OrderController,
    ]);
  });
});
