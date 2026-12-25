"use strict";
// src/semconv.ts
/**
* The cloud account ID the resource is assigned to.
*
* @example 111111111111
* @example opentelemetry
*
* @experimental This attribute is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const ATTR_CLOUD_ACCOUNT_ID = "cloud.account.id";
/**
* Cloud regions often have multiple, isolated locations known as zones to increase availability. Availability zone represents the zone where the resource is running.
*
* @example us-east-1c
*
* @note Availability zones are called "zones" on Alibaba Cloud and Google Cloud.
*
* @experimental This attribute is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const ATTR_CLOUD_AVAILABILITY_ZONE = "cloud.availability_zone";
/**
* The cloud platform in use.
*
* @note The prefix of the service **SHOULD** match the one specified in `cloud.provider`.
*
* @experimental This attribute is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const ATTR_CLOUD_PLATFORM = "cloud.platform";
/**
* Name of the cloud provider.
*
* @experimental This attribute is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const ATTR_CLOUD_PROVIDER = "cloud.provider";
/**
* The geographical region within a cloud provider. When associated with a resource, this attribute specifies the region where the resource operates. When calling services or APIs deployed on a cloud, this attribute identifies the region where the called destination is deployed.
*
* @example us-central1
* @example us-east-1
*
* @note Refer to your provider's docs to see the available regions, for example [Alibaba Cloud regions](https://www.alibabacloud.com/help/doc-detail/40654.htm), [AWS regions](https://aws.amazon.com/about-aws/global-infrastructure/regions_az/), [Azure regions](https://azure.microsoft.com/global-infrastructure/geographies/), [Google Cloud regions](https://cloud.google.com/about/locations), or [Tencent Cloud regions](https://www.tencentcloud.com/document/product/213/6091).
*
* @experimental This attribute is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const ATTR_CLOUD_REGION = "cloud.region";
/**
* Cloud provider-specific native identifier of the monitored cloud resource (e.g. an [ARN](https://docs.aws.amazon.com/general/latest/gr/aws-arns-and-namespaces.html) on AWS, a [fully qualified resource ID](https://learn.microsoft.com/rest/api/resources/resources/get-by-id) on Azure, a [full resource name](https://google.aip.dev/122#full-resource-names) on GCP)
*
* @example arn:aws:lambda:REGION:ACCOUNT_ID:function:my-function
* @example //run.googleapis.com/projects/PROJECT_ID/locations/LOCATION_ID/services/SERVICE_ID
* @example /subscriptions/<SUBSCRIPTION_GUID>/resourceGroups/<RG>/providers/Microsoft.Web/sites/<FUNCAPP>/functions/<FUNC>
*
* @note On some cloud providers, it may not be possible to determine the full ID at startup,
* so it may be necessary to set `cloud.resource_id` as a span attribute instead.
*
* The exact value to use for `cloud.resource_id` depends on the cloud provider.
* The following well-known definitions **MUST** be used if you set this attribute and they apply:
*
*   - **AWS Lambda:** The function [ARN](https://docs.aws.amazon.com/general/latest/gr/aws-arns-and-namespaces.html).
*     Take care not to use the "invoked ARN" directly but replace any
*     [alias suffix](https://docs.aws.amazon.com/lambda/latest/dg/configuration-aliases.html)
*     with the resolved function version, as the same runtime instance may be invocable with
*     multiple different aliases.
*   - **GCP:** The [URI of the resource](https://cloud.google.com/iam/docs/full-resource-names)
*   - **Azure:** The [Fully Qualified Resource ID](https://learn.microsoft.com/rest/api/resources/resources/get-by-id) of the invoked function,
*     *not* the function app, having the form
*     `/subscriptions/<SUBSCRIPTION_GUID>/resourceGroups/<RG>/providers/Microsoft.Web/sites/<FUNCAPP>/functions/<FUNC>`.
*     This means that a span attribute **MUST** be used, as an Azure function app can host multiple functions that would usually share
*     a TracerProvider.
*
* @experimental This attribute is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const ATTR_CLOUD_RESOURCE_ID = "cloud.resource_id";
/**
* The execution environment ID as a string, that will be potentially reused for other invocations to the same function/function version.
*
* @example 2021/06/28/[$LATEST]2f399eb14537447da05ab2a2e39309de
*
* @note - **AWS Lambda:** Use the (full) log stream name.
*
* @experimental This attribute is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const ATTR_FAAS_INSTANCE = "faas.instance";
/**
* The name of the single function that this runtime instance executes.
*
* @example my-function
* @example myazurefunctionapp/some-function-name
*
* @note This is the name of the function as configured/deployed on the FaaS
* platform and is usually different from the name of the callback
* function (which may be stored in the
* [`code.namespace`/`code.function.name`](/docs/general/attributes.md#source-code-attributes)
* span attributes).
*
* For some cloud providers, the above definition is ambiguous. The following
* definition of function name **MUST** be used for this attribute
* (and consequently the span name) for the listed cloud providers/products:
*
*   - **Azure:**  The full name `<FUNCAPP>/<FUNC>`, i.e., function app name
*     followed by a forward slash followed by the function name (this form
*     can also be seen in the resource JSON for the function).
*     This means that a span attribute **MUST** be used, as an Azure function
*     app can host multiple functions that would usually share
*     a TracerProvider (see also the `cloud.resource_id` attribute).
*
* @experimental This attribute is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const ATTR_FAAS_NAME = "faas.name";
/**
* The immutable version of the function being executed.
*
* @example 26
* @example pinkfroid-00002
*
* @note Depending on the cloud provider and platform, use:
*
*   - **AWS Lambda:** The [function version](https://docs.aws.amazon.com/lambda/latest/dg/configuration-versions.html)
*     (an integer represented as a decimal string).
*   - **Google Cloud Run (Services):** The [revision](https://cloud.google.com/run/docs/managing/revisions)
*     (i.e., the function name plus the revision suffix).
*   - **Google Cloud Functions:** The value of the
*     [`K_REVISION` environment variable](https://cloud.google.com/functions/docs/env-var#runtime_environment_variables_set_automatically).
*   - **Azure Functions:** Not applicable. Do not set this attribute.
*
* @experimental This attribute is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const ATTR_FAAS_VERSION = "faas.version";
/**
* The name of the Cloud Run [execution](https://cloud.google.com/run/docs/managing/job-executions) being run for the Job, as set by the [`CLOUD_RUN_EXECUTION`](https://cloud.google.com/run/docs/container-contract#jobs-env-vars) environment variable.
*
* @example job-name-xxxx
* @example sample-job-mdw84
*
* @experimental This attribute is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const ATTR_GCP_CLOUD_RUN_JOB_EXECUTION = "gcp.cloud_run.job.execution";
/**
* The index for a task within an execution as provided by the [`CLOUD_RUN_TASK_INDEX`](https://cloud.google.com/run/docs/container-contract#jobs-env-vars) environment variable.
*
* @example 0
* @example 1
*
* @experimental This attribute is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const ATTR_GCP_CLOUD_RUN_JOB_TASK_INDEX = "gcp.cloud_run.job.task_index";
/**
* The hostname of a GCE instance. This is the full value of the default or [custom hostname](https://cloud.google.com/compute/docs/instances/custom-hostname-vm).
*
* @example my-host1234.example.com
* @example sample-vm.us-west1-b.c.my-project.internal
*
* @experimental This attribute is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const ATTR_GCP_GCE_INSTANCE_HOSTNAME = "gcp.gce.instance.hostname";
/**
* The instance name of a GCE instance. This is the value provided by `host.name`, the visible name of the instance in the Cloud Console UI, and the prefix for the default hostname of the instance as defined by the [default internal DNS name](https://cloud.google.com/compute/docs/internal-dns#instance-fully-qualified-domain-names).
*
* @example instance-1
* @example my-vm-name
*
* @experimental This attribute is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const ATTR_GCP_GCE_INSTANCE_NAME = "gcp.gce.instance.name";
/**
* The name of the Instance Group Manager (IGM) that manages this VM, if any.
*
* @example web-igm
* @example my-managed-group
*
* @experimental This attribute is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const ATTR_GCP_GCE_INSTANCE_GROUP_MANAGER_NAME = "gcp.gce.instance_group_manager.name";
/**
* The region of a **regional** Instance Group Manager (e.g., `us-central1`). Set this **only** when the IGM is regional.
*
* @example us-central1
* @example europe-west1
*
* @experimental This attribute is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const ATTR_GCP_GCE_INSTANCE_GROUP_MANAGER_REGION = "gcp.gce.instance_group_manager.region";
/**
* The zone of a **zonal** Instance Group Manager (e.g., `us-central1-a`). Set this **only** when the IGM is zonal.
*
* @example us-central1-a
* @example europe-west1-b
*
* @experimental This attribute is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const ATTR_GCP_GCE_INSTANCE_GROUP_MANAGER_ZONE = "gcp.gce.instance_group_manager.zone";
/**
* Unique host ID. For Cloud, this must be the instance_id assigned by the cloud provider. For non-containerized systems, this should be the `machine-id`. See the table below for the sources to use to determine the `machine-id` based on operating system.
*
* @example fdbf79e8af94cb7f9e8df36789187052
*
* @experimental This attribute is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const ATTR_HOST_ID = "host.id";
/**
* Name of the host. On Unix systems, it may contain what the hostname command returns, or the fully qualified hostname, or another name specified by the user.
*
* @example opentelemetry-test
*
* @experimental This attribute is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const ATTR_HOST_NAME = "host.name";
/**
* Type of host. For Cloud, this must be the machine type.
*
* @example n1-standard-1
*
* @experimental This attribute is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const ATTR_HOST_TYPE = "host.type";
/**
* The name of the cluster.
*
* @example opentelemetry-cluster
*
* @experimental This attribute is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const ATTR_K8S_CLUSTER_NAME = "k8s.cluster.name";
/**
* Enum value "gcp_app_engine" for attribute {@link ATTR_CLOUD_PLATFORM}.
*
* Google Cloud App Engine (GAE)
*
* @experimental This enum value is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const CLOUD_PLATFORM_VALUE_GCP_APP_ENGINE = "gcp_app_engine";
/**
* Enum value "gcp_cloud_functions" for attribute {@link ATTR_CLOUD_PLATFORM}.
*
* Google Cloud Functions (GCF)
*
* @experimental This enum value is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const CLOUD_PLATFORM_VALUE_GCP_CLOUD_FUNCTIONS = "gcp_cloud_functions";
/**
* Enum value "gcp_cloud_run" for attribute {@link ATTR_CLOUD_PLATFORM}.
*
* Google Cloud Run
*
* @experimental This enum value is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const CLOUD_PLATFORM_VALUE_GCP_CLOUD_RUN = "gcp_cloud_run";
/**
* Enum value "gcp_compute_engine" for attribute {@link ATTR_CLOUD_PLATFORM}.
*
* Google Cloud Compute Engine (GCE)
*
* @experimental This enum value is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const CLOUD_PLATFORM_VALUE_GCP_COMPUTE_ENGINE = "gcp_compute_engine";
/**
* Enum value "gcp_kubernetes_engine" for attribute {@link ATTR_CLOUD_PLATFORM}.
*
* Google Cloud Kubernetes Engine (GKE)
*
* @experimental This enum value is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const CLOUD_PLATFORM_VALUE_GCP_KUBERNETES_ENGINE = "gcp_kubernetes_engine";
exports.ATTR_CLOUD_ACCOUNT_ID = ATTR_CLOUD_ACCOUNT_ID;
exports.ATTR_CLOUD_AVAILABILITY_ZONE = ATTR_CLOUD_AVAILABILITY_ZONE;
exports.ATTR_CLOUD_PLATFORM = ATTR_CLOUD_PLATFORM;
exports.ATTR_CLOUD_PROVIDER = ATTR_CLOUD_PROVIDER;
exports.ATTR_CLOUD_REGION = ATTR_CLOUD_REGION;
exports.ATTR_CLOUD_RESOURCE_ID = ATTR_CLOUD_RESOURCE_ID;
exports.ATTR_FAAS_INSTANCE = ATTR_FAAS_INSTANCE;
exports.ATTR_FAAS_NAME = ATTR_FAAS_NAME;
exports.ATTR_FAAS_VERSION = ATTR_FAAS_VERSION;
exports.ATTR_GCP_CLOUD_RUN_JOB_EXECUTION = ATTR_GCP_CLOUD_RUN_JOB_EXECUTION;
exports.ATTR_GCP_CLOUD_RUN_JOB_TASK_INDEX = ATTR_GCP_CLOUD_RUN_JOB_TASK_INDEX;
exports.ATTR_GCP_GCE_INSTANCE_GROUP_MANAGER_NAME = ATTR_GCP_GCE_INSTANCE_GROUP_MANAGER_NAME;
exports.ATTR_GCP_GCE_INSTANCE_GROUP_MANAGER_REGION = ATTR_GCP_GCE_INSTANCE_GROUP_MANAGER_REGION;
exports.ATTR_GCP_GCE_INSTANCE_GROUP_MANAGER_ZONE = ATTR_GCP_GCE_INSTANCE_GROUP_MANAGER_ZONE;
exports.ATTR_GCP_GCE_INSTANCE_HOSTNAME = ATTR_GCP_GCE_INSTANCE_HOSTNAME;
exports.ATTR_GCP_GCE_INSTANCE_NAME = ATTR_GCP_GCE_INSTANCE_NAME;
exports.ATTR_HOST_ID = ATTR_HOST_ID;
exports.ATTR_HOST_NAME = ATTR_HOST_NAME;
exports.ATTR_HOST_TYPE = ATTR_HOST_TYPE;
exports.ATTR_K8S_CLUSTER_NAME = ATTR_K8S_CLUSTER_NAME;
exports.CLOUD_PLATFORM_VALUE_GCP_APP_ENGINE = CLOUD_PLATFORM_VALUE_GCP_APP_ENGINE;
exports.CLOUD_PLATFORM_VALUE_GCP_CLOUD_FUNCTIONS = CLOUD_PLATFORM_VALUE_GCP_CLOUD_FUNCTIONS;
exports.CLOUD_PLATFORM_VALUE_GCP_CLOUD_RUN = CLOUD_PLATFORM_VALUE_GCP_CLOUD_RUN;
exports.CLOUD_PLATFORM_VALUE_GCP_COMPUTE_ENGINE = CLOUD_PLATFORM_VALUE_GCP_COMPUTE_ENGINE;
exports.CLOUD_PLATFORM_VALUE_GCP_KUBERNETES_ENGINE = CLOUD_PLATFORM_VALUE_GCP_KUBERNETES_ENGINE;

//# sourceMappingURL=semconv.cjs.map