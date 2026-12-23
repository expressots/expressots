// `permissionHierarchy` and what a guard asks, over HTTP.
//
// The option is deprecated because no guard reads it. Making one read it
// would let in callers that applications refuse today, so these requests
// pin the refusals down, together with the two ways that do work: the
// principal answers for the included roles, or code asks the service.

import "reflect-metadata";
import {
  createTestApp,
  CreateModule,
  inject,
  injectable,
  Logger,
  RequirePermissions,
  RequireRoles,
  type IPermissionHierarchy,
  type TestAppResult,
} from "@expressots/core";
import type { Request } from "express";
import { AppExpress } from "./application-express";
import { controller, Get } from "./express-utils/decorators";
import type { AuthProvider } from "./express-utils/interfaces";
import { setupAuthorizationForExpress } from "./express-utils/setup-authorization";

const permissionHierarchy = { admin: ["user", "documents:read"] };

/** Signs in whoever the headers name: `x-roles`, and `x-includes` for a principal that answers for included roles. */
@injectable()
class HeaderAuthProvider implements AuthProvider {
  async getUser(req: Request) {
    const own = String(req.headers["x-roles"] ?? "").split(",");
    const granted = new Set(own);
    if (req.headers["x-includes"]) {
      for (const role of own) {
        for (const included of permissionHierarchy[role as "admin"] ?? []) granted.add(included);
      }
    }
    return {
      details: { id: "u1" },
      isAuthenticated: async () => true,
      isInRole: async (role: string) => granted.has(role),
      isResourceOwner: async () => false,
      hasPermission: async (permission: string) => granted.has(permission),
    };
  }
}

@controller("/hierarchy")
class HierarchyController {
  @inject("IPermissionHierarchy") private readonly hierarchy!: IPermissionHierarchy;

  @Get("/role")
  @RequireRoles("user")
  role() {
    return { ok: true };
  }

  @Get("/permission")
  @RequirePermissions("documents:read")
  permission() {
    return { ok: true };
  }

  @Get("/asked")
  asked() {
    return { inherits: this.hierarchy.inheritsFrom("admin", "documents:read") };
  }
}

class HierarchyApp extends AppExpress {
  private readonly modules = this.configContainer([CreateModule([HierarchyController])]);
  globalConfiguration(): void {}
  async configureServices(): Promise<void> {
    setupAuthorizationForExpress(
      this.modules.Container,
      { permissionHierarchy },
      this.Middleware,
      HeaderAuthProvider,
    );
  }
  async postServerInitialization(): Promise<void> {}
  async serverShutdown(): Promise<void> {}
}

let testApp: TestAppResult;
let warnings: Array<string>;

beforeAll(async () => {
  warnings = [];
  jest.spyOn(Logger.prototype, "warn").mockImplementation((message: string) => {
    warnings.push(message);
  });
  testApp = await createTestApp(HierarchyApp, { autoCleanup: false });
});

afterAll(async () => {
  await testApp.cleanup();
  jest.restoreAllMocks();
});

async function status(path: string, headers: Record<string, string>): Promise<number> {
  const response = await fetch(`${testApp.baseUrl}/hierarchy${path}`, { headers });
  await response.text();
  return response.status;
}

describe.each([
  ["RequireRoles", "/role", "user"],
  ["RequirePermissions", "/permission", "documents:read"],
])("%s", (_name, path, wanted) => {
  it("lets in a caller who has it", async () => {
    expect(await status(path, { "x-roles": wanted })).toBe(200);
  });

  it("refuses a caller who has it only through permissionHierarchy", async () => {
    expect(await status(path, { "x-roles": "admin" })).toBe(403);
  });

  it("lets in a caller whose principal answers for included roles", async () => {
    expect(await status(path, { "x-roles": "admin", "x-includes": "1" })).toBe(200);
  });
});

it("warns once at the start that no guard reads it", () => {
  expect(warnings.filter((message) => message.includes("permissionHierarchy"))).toHaveLength(1);
});

it("still answers code that asks IPermissionHierarchy", async () => {
  const response = await fetch(`${testApp.baseUrl}/hierarchy/asked`);
  expect(await response.json()).toEqual({ inherits: true });
});
