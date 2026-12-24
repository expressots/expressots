// Unit tests for: PermissionService.getPermissions

import { PermissionService } from "../permission-service";
import { Logger } from "../../../provider/logger/logger.provider";

describe("PermissionService.getPermissions() getPermissions method", () => {
  let service: PermissionService;
  let mockLogger: Logger;

  beforeEach(() => {
    mockLogger = {
      warn: jest.fn(),
    } as unknown as Logger;
    service = new PermissionService(mockLogger);
  });

  it("should return an empty array and log a warning that names the fix", async () => {
    // Act
    const result = await service.getPermissions("user123", "tenant1");

    // Assert
    expect(result).toEqual([]);
    expect(mockLogger.warn).toHaveBeenCalledWith(
      expect.stringContaining(
        'bind your own "IPermissionService" before setupAuthorization()',
      ),
      "permission-service",
    );
  });

  it("should return an empty array when tenantId is not provided", async () => {
    expect(await service.getPermissions("user123")).toEqual([]);
  });

  it("should work without a logger", async () => {
    expect(await new PermissionService().getPermissions("user123")).toEqual([]);
  });

  it("should warn once and keep nothing for many different users", async () => {
    // Act
    const results: Array<Array<string>> = [];
    for (let i = 0; i < 1000; i++) {
      results.push(await service.getPermissions(`user${i}`, `tenant${i % 7}`));
    }

    // Assert
    expect(mockLogger.warn).toHaveBeenCalledTimes(1);
    expect(new Set(results).size).toBe(1000);
    // Nothing the instance holds is a collection that could grow
    const held = Object.values(service).filter((v) => v !== mockLogger);
    expect(held.filter((v) => typeof v === "object")).toEqual([]);
  });

  it("should not let one caller change what another gets", async () => {
    // Arrange
    const first = await service.getPermissions("user123", "tenant1");
    first.push("admin");

    // Act & Assert
    expect(await service.getPermissions("user123", "tenant1")).toEqual([]);
    expect(await service.hasPermission("user123", "admin", "tenant1")).toBe(
      false,
    );
  });

  it("should warn once per instance", async () => {
    // Act
    await service.getPermissions("user123");
    await new PermissionService(mockLogger).getPermissions("user123");

    // Assert
    expect(mockLogger.warn).toHaveBeenCalledTimes(2);
  });
});

// End of unit tests for: PermissionService.getPermissions
