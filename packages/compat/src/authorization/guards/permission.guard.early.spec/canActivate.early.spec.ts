// Unit tests for: PermissionGuard.canActivate

import "reflect-metadata";
import { Container, inject, injectable } from "../../../di/inversify";
import { setupAuthorization } from "../../setup";
import { PermissionGuard } from "../permission.guard";
import { GuardResult } from "../../guard.interface";
import type { GuardContext, Principal } from "../../guard.interface";
import { AppError, StatusCode } from "../../../error";
import { Logger } from "../../../provider/logger/logger.provider";

describe("PermissionGuard.canActivate() canActivate method", () => {
  let guard: PermissionGuard;
  let mockContext: GuardContext;
  let mockPrincipal: Principal;

  beforeEach(() => {
    mockPrincipal = {
      details: { id: "user123" },
      isAuthenticated: jest.fn().mockResolvedValue(true),
      isInRole: jest.fn(),
      isResourceOwner: jest.fn(),
    } as unknown as Principal;

    mockContext = {
      request: {} as any,
      response: {} as any,
      principal: mockPrincipal,
      container: {} as any,
      scope: { request: "req-123" },
      route: {
        controller: "TestController",
        method: "testMethod",
        path: "/test",
        params: {},
        query: {},
      },
      getScoped: jest.fn(),
      getTenantId: jest.fn(),
      getRequestId: jest.fn(),
    };
  });

  describe("Happy Path", () => {
    it("should allow access when principal.hasPermission returns true", async () => {
      // Arrange
      guard = new PermissionGuard("documents:read");
      (mockPrincipal as any).hasPermission = jest.fn().mockResolvedValue(true);

      // Act
      const result = await guard.canActivate(mockContext);

      // Assert
      expect(result).toBeInstanceOf(GuardResult);
      expect(result.allowed).toBe(true);
      expect((mockPrincipal as any).hasPermission).toHaveBeenCalledWith(
        "documents:read",
      );
    });

    it("should deny access when principal.hasPermission returns false", async () => {
      // Arrange
      guard = new PermissionGuard("documents:read");
      (mockPrincipal as any).hasPermission = jest.fn().mockResolvedValue(false);

      // Act
      const result = await guard.canActivate(mockContext);

      // Assert
      expect(result).toBeInstanceOf(GuardResult);
      expect(result.allowed).toBe(false);
      expect(result.error?.statusCode).toBe(StatusCode.Forbidden);
      expect(result.error?.message).toBe("Access denied");
    });

    it("should ask a caller that is not authenticated to authenticate", async () => {
      guard = new PermissionGuard("documents:read");
      (mockPrincipal as any).hasPermission = jest.fn().mockResolvedValue(false);
      (mockPrincipal.isAuthenticated as jest.Mock).mockResolvedValue(false);

      const result = await guard.canActivate(mockContext);

      expect(result.allowed).toBe(false);
      expect(result.error?.statusCode).toBe(StatusCode.Unauthorized);
      expect(result.error?.message).toBe("Authentication required");
    });

    it("should allow a caller that is not authenticated and passes the check", async () => {
      guard = new PermissionGuard("documents:read");
      (mockPrincipal as any).hasPermission = jest.fn().mockResolvedValue(true);
      (mockPrincipal.isAuthenticated as jest.Mock).mockResolvedValue(false);

      expect((await guard.canActivate(mockContext)).allowed).toBe(true);
    });
  });

  describe("A guard made by the container", () => {
    @injectable()
    class CanPublish extends PermissionGuard {
      constructor() {
        super("documents:publish");
      }
    }

    it("gets what its own constructor asks for", () => {
      @injectable()
      class CanAudit extends PermissionGuard {
        constructor(
          readonly byType: Logger,
          @inject("reason") readonly reason: string,
        ) {
          super("documents:audit");
        }
      }
      const container = new Container();
      container.bind(Logger).toSelf();
      container.bind("reason").toConstantValue("quarterly");
      container.bind(CanAudit).toSelf();

      const audit = container.get(CanAudit);

      expect(audit.byType).toBeInstanceOf(Logger);
      expect(audit.reason).toBe("quarterly");
    });

    it.each([true, false])(
      "asks the principal, who answers %s, as any other guard does",
      async (answer) => {
        const container = new Container();
        container.bind(Container).toConstantValue(container);
        container.bind(Logger).toSelf();
        container.bind(CanPublish).toSelf();
        setupAuthorization(container);
        const hasPermission = jest.fn().mockResolvedValue(answer);
        (mockPrincipal as any).hasPermission = hasPermission;

        const result = await container.get(CanPublish).canActivate(mockContext);

        expect(result.allowed).toBe(answer);
        expect(hasPermission).toHaveBeenCalledWith("documents:publish");
      },
    );
  });

  describe("Edge Cases", () => {
    it("should deny access when no permission checking is available", async () => {
      const logged = jest
        .spyOn(Logger.prototype, "error")
        .mockImplementation(() => undefined);
      // Arrange
      guard = new PermissionGuard("documents:read");
      // Principal doesn't have hasPermission method

      // Act
      const result = await guard.canActivate(mockContext);

      // Assert
      expect(result).toBeInstanceOf(GuardResult);
      expect(result.allowed).toBe(false);
      expect(result.error?.message).toBe("Access denied");
      expect(logged).toHaveBeenCalledWith(
        expect.stringContaining(
          "cannot check documents:read: the principal has no hasPermission()",
        ),
        "authorization",
      );
    });

    it("should ask a caller it cannot check to authenticate, and log why", async () => {
      const logged = jest
        .spyOn(Logger.prototype, "error")
        .mockImplementation(() => undefined);
      logged.mockClear();
      guard = new PermissionGuard("documents:read");
      (mockPrincipal.isAuthenticated as jest.Mock).mockResolvedValue(false);

      const result = await guard.canActivate(mockContext);

      expect(result.allowed).toBe(false);
      expect(result.error?.statusCode).toBe(StatusCode.Unauthorized);
      expect(logged).toHaveBeenCalledWith(
        expect.stringContaining("the principal has no hasPermission()"),
        "authorization",
      );
    });
  });
});

// End of unit tests for: PermissionGuard.canActivate
