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
* Enum value "alibaba_cloud_ecs" for attribute {@link ATTR_CLOUD_PLATFORM}.
*
* Alibaba Cloud Elastic Compute Service
*
* @experimental This enum value is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const CLOUD_PLATFORM_VALUE_ALIBABA_CLOUD_ECS = "alibaba_cloud_ecs";
/**
* Enum value "alibaba_cloud" for attribute {@link ATTR_CLOUD_PROVIDER}.
*
* Alibaba Cloud
*
* @experimental This enum value is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const CLOUD_PROVIDER_VALUE_ALIBABA_CLOUD = "alibaba_cloud";
exports.ATTR_CLOUD_ACCOUNT_ID = ATTR_CLOUD_ACCOUNT_ID;
exports.ATTR_CLOUD_AVAILABILITY_ZONE = ATTR_CLOUD_AVAILABILITY_ZONE;
exports.ATTR_CLOUD_PLATFORM = ATTR_CLOUD_PLATFORM;
exports.ATTR_CLOUD_PROVIDER = ATTR_CLOUD_PROVIDER;
exports.ATTR_CLOUD_REGION = ATTR_CLOUD_REGION;
exports.ATTR_HOST_ID = ATTR_HOST_ID;
exports.ATTR_HOST_NAME = ATTR_HOST_NAME;
exports.ATTR_HOST_TYPE = ATTR_HOST_TYPE;
exports.CLOUD_PLATFORM_VALUE_ALIBABA_CLOUD_ECS = CLOUD_PLATFORM_VALUE_ALIBABA_CLOUD_ECS;
exports.CLOUD_PROVIDER_VALUE_ALIBABA_CLOUD = CLOUD_PROVIDER_VALUE_ALIBABA_CLOUD;

//# sourceMappingURL=semconv.cjs.map