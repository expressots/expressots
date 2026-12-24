import { ResourceDetectionConfig } from "../config.mjs";
import { DetectedResource } from "../types.mjs";
import { ResourceAttributesEnvDetector } from "./ResourceAttributesEnvDetector.mjs";
/**
 * EnvDetector reads attributes from OTEL_RESOURCE_ATTRIBUTES and
 * OTEL_SERVICE_NAME.
 *
 * @deprecated Use {ResourceAttributesEnvDetector} and {ServiceNameEnvDetector}
 */
declare class EnvDetector extends ResourceAttributesEnvDetector {
  /**
   * Returns a {@link Resource} populated with attributes from the
   * OTEL_RESOURCE_ATTRIBUTES environment variable. Note this is an async
   * function to conform to the Detector interface.
   *
   * @param config The resource detection config
   */
  detect(_config?: ResourceDetectionConfig): DetectedResource;
}
/**
 * @deprecated Use {resourceAttributesEnvDetector} and {serviceNameEnvDetector}
 */
export declare const envDetector: EnvDetector;
export {};
//# sourceMappingURL=EnvDetector.d.mts.map