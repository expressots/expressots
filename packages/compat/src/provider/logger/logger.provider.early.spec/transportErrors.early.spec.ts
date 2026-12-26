// Unit tests for: Logger log() method - transport error handling

import { Logger } from "../logger.provider";
import { LogLevel } from "../utils/log-levels";

describe("Logger log() - transport error handling", () => {
  let logger: Logger;
  let consoleErrorSpy: jest.SpyInstance;

  beforeEach(() => {
    logger = new Logger();
    consoleErrorSpy = jest.spyOn(console, "error").mockImplementation();
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
  });

  it("should handle synchronous transport errors", () => {
    // Arrange
    const mockTransport = {
      name: "failing-transport",
      enabled: true,
      level: LogLevel.DEBUG,
      log: jest.fn().mockImplementation(() => {
        throw new Error("Transport error");
      }),
    };
    logger.configure({ transports: [mockTransport] });

    // Act
    logger.info("Test message");

    // Assert
    expect(consoleErrorSpy).toHaveBeenCalledWith(
      "[Logger] Transport failing-transport failed:",
      expect.any(Error),
    );
  });

  it("should handle asynchronous transport errors", async () => {
    // Arrange
    const mockTransport = {
      name: "failing-async-transport",
      enabled: true,
      level: LogLevel.DEBUG,
      log: jest.fn().mockRejectedValue(new Error("Async transport error")),
    };
    logger.configure({ transports: [mockTransport] });

    // Act
    logger.info("Test message");

    // Wait for promise rejection
    await new Promise((resolve) => setTimeout(resolve, 10));

    // Assert
    expect(consoleErrorSpy).toHaveBeenCalledWith(
      "[Logger] Transport failing-async-transport failed:",
      expect.any(Error),
    );
  });

  it("should handle the error of a transport whose promise is another library's", async () => {
    const error = new Error("Async transport error");
    const thenable = {
      then: (_: unknown, reject: (error: Error) => void) => reject(error),
    };
    logger.configure({
      transports: [
        {
          name: "thenable-transport",
          enabled: true,
          level: LogLevel.DEBUG,
          log: () => thenable as unknown as Promise<void>,
        },
      ],
    });

    logger.info("Test message");
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      "[Logger] Transport thenable-transport failed:",
      error,
    );
  });

  it("should continue logging to other transports when one fails", () => {
    // Arrange
    const failingTransport = {
      name: "failing-transport",
      enabled: true,
      level: LogLevel.DEBUG,
      log: jest.fn().mockImplementation(() => {
        throw new Error("Transport error");
      }),
    };
    const workingTransport = {
      name: "working-transport",
      enabled: true,
      level: LogLevel.DEBUG,
      log: jest.fn().mockResolvedValue(undefined),
    };
    logger.configure({ transports: [failingTransport, workingTransport] });

    // Act
    logger.info("Test message");

    // Assert
    expect(workingTransport.log).toHaveBeenCalled();
    expect(consoleErrorSpy).toHaveBeenCalled();
  });
});
