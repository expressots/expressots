// The options that setupAuthorizationForExpress() no longer has, over HTTP:
// an application in JavaScript can still set them. Whatever they say, the same callers get in and the same guards run in
// the same order. What the warning tells people to do instead does work.

import "reflect-metadata";
import {
  createTestApp,
  CreateModule,
  Guard,
  injectable,
  Logger,
  PermissionGuard,
  RequirePermissions,
  UseGuards,
  type GuardContext,
  type GuardScope,
  type IGuard,
} from "@expressots/core";
import type { Request } from "express";
import { AppExpress } from "./application-express";
import { controller, Get } from "./express-utils/decorators";
import type { AuthProvider } from "./express-utils/interfaces";
import type { IScopeExtractor } from "./express-utils/scope-extractor.interface";
import { setupAuthorizationForExpress } from "./express-utils/setup-authorization";

@injectable()
class HeaderAuthProvider implements AuthProvider {
  async getUser(req: Request) {
    const granted = new Set(String(req.headers["x-permissions"] ?? "").split(","));
    return {
      details: { id: "u1" },
      isAuthenticated: async () => true,
      isInRole: async () => false,
      isResourceOwner: async () => false,
      hasPermission: async (permission: string) => granted.has(permission),
    };
  }
}

/** The guards that ran, with the tenant and the session each was given. */
let ran: Array<string>;
const note = async (name: string, { scope }: GuardContext): Promise<boolean> => {
  ran.push(`${name} ${scope.tenant} ${scope.session}`);
  return true;
};

@Guard()
class PlainGuard implements IGuard {
  canActivate(context: GuardContext) {
    return note("plain", context);
  }
}

@Guard({ priority: 60 })
class SixtyGuard implements IGuard {
  canActivate(context: GuardContext) {
    return note("sixty", context);
  }
}

@Guard({ cacheable: true })
class CacheableGuard implements IGuard {
  canActivate(context: GuardContext) {
    return note("cacheable", context);
  }
}

/** Made by the container: until 5.0 it was refused whatever the principal said. */
@injectable()
class CanRead extends PermissionGuard {
  constructor() {
    super("documents:read");
  }
}

@controller("/options")
class OptionsController {
  @Get("/permission")
  @RequirePermissions("documents:read")
  permission() {
    return { ok: true };
  }

  @Get("/bound")
  @UseGuards(CanRead)
  bound() {
    return { ok: true };
  }

  @Get("/guards")
  @UseGuards(PlainGuard, SixtyGuard, CacheableGuard, CacheableGuard)
  guards() {
    return { ok: true };
  }
}

@injectable()
class OwnScopeExtractor implements IScopeExtractor {
  async extract(): Promise<GuardScope> {
    return { tenant: "own", request: "r1", session: "s1" };
  }
}

/** What an application with these options answers, and which guards ran. */
async function behaviour(config: object, extractor?: new () => IScopeExtractor) {
  class OptionsApp extends AppExpress {
    private readonly modules = this.configContainer([CreateModule([OptionsController])]);
    globalConfiguration(): void {}
    async configureServices(): Promise<void> {
      const container = this.modules.Container;
      container.bind(CanRead).toSelf();
      if (extractor) container.bind("IScopeExtractor").to(extractor).inSingletonScope();
      setupAuthorizationForExpress(container, config, this.Middleware, HeaderAuthProvider);
    }
    async postServerInitialization(): Promise<void> {}
    async serverShutdown(): Promise<void> {}
  }

  ran = [];
  const testApp = await createTestApp(OptionsApp, { autoCleanup: false });
  try {
    const status = async (path: string, headers: Record<string, string> = {}): Promise<number> => {
      const response = await fetch(`${testApp.baseUrl}/options${path}`, { headers });
      await response.text();
      return response.status;
    };
    return {
      granted: await status("/permission", { "x-permissions": "documents:read" }),
      refused: await status("/permission"),
      boundGranted: await status("/bound", { "x-permissions": "documents:read" }),
      boundRefused: await status("/bound"),
      guarded: await status("/guards", { "x-tenant-id": "header" }),
      ran,
    };
  } finally {
    await testApp.cleanup();
  }
}

beforeAll(() => {
  jest.spyOn(Logger.prototype, "warn").mockImplementation(() => undefined);
});

afterAll(() => {
  jest.restoreAllMocks();
});

const WITHOUT_OPTIONS = {
  granted: 200,
  refused: 403,
  boundGranted: 200,
  boundRefused: 403,
  guarded: 200,
  // The second CacheableGuard has its answer from the cache.
  ran: ["sixty header undefined", "plain header undefined", "cacheable header undefined"],
};

const extractors = { tenant: jest.fn(() => "option"), session: jest.fn(() => "option") };

it.each<[string, object]>([
  ["no option", {}],
  ["enablePreloading: true", { enablePreloading: true }],
  ["enablePreloading: false", { enablePreloading: false }],
  ["enableCaching: true", { enableCaching: true }],
  ["enableCaching: false", { enableCaching: false }],
  ["scopeExtractors", { scopeExtractors: extractors }],
  ["defaultGuardPriority: 1", { defaultGuardPriority: 1 }],
])("guards decide the same with %s", async (_, config) => {
  expect(await behaviour(config)).toEqual(WITHOUT_OPTIONS);
  expect(extractors.tenant).not.toHaveBeenCalled();
  expect(extractors.session).not.toHaveBeenCalled();
});

it("an IScopeExtractor bound before the setup is the one that is asked", async () => {
  const { ran } = await behaviour({}, OwnScopeExtractor);

  expect(ran[0]).toBe("sixty own s1");
});
