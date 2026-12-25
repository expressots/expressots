export { AppContainer } from "./application-container.js";
export { warnOfCustomScopes } from "./custom-scope-warning.js";
export { ServerEnvironment } from "./application.types.js";
export {
  bootstrap,
  BootstrapOptions,
  BootstrapConfig,
  EnvironmentName,
  EnvironmentFileMap,
  EnvironmentFileConfig,
  loadEnvSync,
  LoadEnvSyncOptions,
} from "./bootstrap.js";

export {
  isCheckRun,
  reportCheckResult,
  describeCheckFailure,
  type CheckResult,
  type CheckFailure,
} from "./check-run.js";

// Tombstones for names removed in v4; see removed-apis.ts.
export { AppFactory } from "./removed-apis.js";
