// Unit tests for: PermissionService.hasPermission

import { PermissionService } from "../permission-service";
import { Logger } from "../../../provider/logger/logger.provider";

describe("PermissionService.hasPermission() hasPermission method", () => {
  let service: PermissionService;
  let mockLogger: Logger;

  beforeEach(() => {
    mockLogger = {
      warn: jest.fn(),
    } as unknown as Logger;
    service = new PermissionService(mockLogger);
  });

  it("should return false: the default service knows no permissions", async () => {
    expect(await service.hasPermission("user123", "read")).toBe(false);
  });

  describe("when getPermissions() is overridden", () => {
    let getPermissions: jest.SpyInstance;

    beforeEach(() => {
      getPermissions = jest
        .spyOn(service, "getPermissions")
        .mockResolvedValue(["read", "write"]);
    });

    it("should return true when user has permission", async () => {
      expect(await service.hasPermission("user123", "read")).toBe(true);
    });

    it("should return false when user does not have permission", async () => {
      expect(await service.hasPermission("user123", "delete")).toBe(false);
    });

    it("should check permissions with tenant scope", async () => {
      // Act
      await service.hasPermission("user123", "read", "tenant1");

      // Assert
      expect(getPermissions).toHaveBeenCalledWith("user123", "tenant1");
    });
  });
});

// End of unit tests for: PermissionService.hasPermission
