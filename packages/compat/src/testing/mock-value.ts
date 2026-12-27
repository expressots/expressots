import { FrameworkError } from "@expressots/core-v5/diagnostics";
import type { MockProviderConfig } from "./testing.interfaces.js";

/**
 * What stands in for a provider in a test.
 *
 * @param calledIn - The function that was given the mock.
 * @throws `EXP4015` when the mock has no value: the test would run with the
 *   real provider.
 */
export function valueOfMock(
  mock: MockProviderConfig,
  calledIn: string,
): unknown {
  let value: unknown;
  if (mock.useValue !== undefined) value = mock.useValue;
  else if (mock.useFactory) value = mock.useFactory();
  else if (mock.useClass) value = new mock.useClass();
  if (value !== undefined) return value;

  const { provide } = mock;
  const name = typeof provide === "function" ? provide.name : String(provide);
  throw new FrameworkError(`The mock for ${name} has no value.`, "EXP4015", {
    requestedBy: calledIn,
    why: mock.useFactory
      ? "its useFactory() returned undefined, so the test would run with the real provider."
      : "it has no useValue, useClass or useFactory, or that is undefined, so the test would run with the real provider.",
    fix: `write { provide: ${name}, useValue: yourMock }, or remove it to use the real provider.`,
  });
}
