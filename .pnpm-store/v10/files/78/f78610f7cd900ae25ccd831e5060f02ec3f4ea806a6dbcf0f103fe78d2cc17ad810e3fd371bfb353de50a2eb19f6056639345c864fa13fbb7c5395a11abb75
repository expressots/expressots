import { DetectedResource, ResourceDetector } from "@opentelemetry/resources";
/**
 * The AzureAksDetector can be used to detect if a process is running in an Azure Kubernetes Service (AKS) cluster.
 * It reads cluster metadata from environment variables populated from the aks-cluster-metadata ConfigMap
 * in the kube-public namespace, or from the ConfigMap file if mounted.
 *
 * The ConfigMap contains a single key 'clusterResourceId' with the full ARM resource ID.
 * The cluster name is extracted from this resource ID.
 * Pod identity is read from K8S_POD_NAME and K8S_POD_UID environment variables
 * populated through the Kubernetes Downward API.
 *
 * @returns a {@link Resource} populated with data about the AKS environment or an empty Resource if detection fails.
 */
declare class AzureAksDetector implements ResourceDetector {
  detect(): DetectedResource;
  private getAksMetadata;
  private getAksMetadataFromFile;
  /**
   * Reads the raw AKS metadata content, supporting the layouts the
   * aks-cluster-metadata ConfigMap can take inside a pod:
   *
   * - mounted as a volume, where Kubernetes creates a directory containing one
   *   file per key, so the value lives in `<path>/clusterResourceId`
   * - mounted with `subPath`, or written by tooling, where the path is a file
   *   holding either the raw resource ID or `clusterResourceId=<resource ID>`
   */
  private readAksMetadataContent;
  private parseAksMetadata;
}
export declare const azureAksDetector: AzureAksDetector;
export {};
//# sourceMappingURL=AzureAksDetector.d.cts.map