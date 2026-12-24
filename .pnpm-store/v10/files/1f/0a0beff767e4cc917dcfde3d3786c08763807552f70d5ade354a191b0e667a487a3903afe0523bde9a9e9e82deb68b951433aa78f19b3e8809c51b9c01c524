import { ConfigProvider } from "../types/ConfigProvider.cjs";
export declare class ConfigAPI {
  private static _instance?;
  private constructor();
  static getInstance(): ConfigAPI;
  /**
   * Set the global ConfigProvider. The first registration wins; a later call is
   * ignored.
   *
   * @returns true if the provider was set, false if one was already registered.
   */
  setGlobalConfigProvider(provider: ConfigProvider): boolean;
  /**
   * Returns the global ConfigProvider, or a no-op provider when none is
   * registered.
   */
  getConfigProvider(): ConfigProvider;
  /** Remove the global ConfigProvider. */
  disable(): void;
}
//# sourceMappingURL=config.d.cts.map