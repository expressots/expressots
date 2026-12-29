// Unit tests for: tryGetFromScope

import { Scope } from "../../constants/literal_types";
import { tryGetFromScope } from "../scope";
import { interfaces } from "../../interfaces/interfaces";

describe("tryGetFromScope() tryGetFromScope function", () => {
  let mockRequestScope: interfaces.RequestScope;
  let mockBinding: interfaces.Binding<unknown>;

  beforeEach(() => {
    mockRequestScope = new Map() as interfaces.RequestScope;
    mockBinding = {
      id: 1,
      scope: Scope.Transient,
      activated: false,
      cache: null,
    } as interfaces.Binding<unknown>;
  });

  describe("Happy Path", () => {
    it("should return cached instance for Singleton scope", () => {
      // Arrange
      const instance = { value: "test" };
      mockBinding.scope = Scope.Singleton;
      mockBinding.activated = true;
      mockBinding.cache = instance;

      // Act
      const result = tryGetFromScope(mockRequestScope, mockBinding);

      // Assert
      expect(result).toBe(instance);
    });

    it("should return instance from request scope for Request scope", () => {
      // Arrange
      const instance = { value: "test" };
      mockBinding.scope = Scope.Request;
      mockRequestScope.set(mockBinding.id, instance);

      // Act
      const result = tryGetFromScope(mockRequestScope, mockBinding);

      // Assert
      expect(result).toBe(instance);
    });

    it("should refuse a custom scope", () => {
      // Arrange
      mockBinding.scope = "custom";

      // Act and assert
      expect(() => tryGetFromScope(mockRequestScope, mockBinding)).toThrow(
        expect.objectContaining({ code: "EXP4013" }),
      );
    });

    it("should return null for Transient scope", () => {
      // Arrange
      mockBinding.scope = Scope.Transient;

      // Act
      const result = tryGetFromScope(mockRequestScope, mockBinding);

      // Assert
      expect(result).toBeNull();
    });

    it("should return null when instance not found in scope", () => {
      // Arrange
      mockBinding.scope = Scope.Request;

      // Act
      const result = tryGetFromScope(mockRequestScope, mockBinding);

      // Assert
      expect(result).toBeNull();
    });
  });
});

// End of unit tests for: tryGetFromScope
