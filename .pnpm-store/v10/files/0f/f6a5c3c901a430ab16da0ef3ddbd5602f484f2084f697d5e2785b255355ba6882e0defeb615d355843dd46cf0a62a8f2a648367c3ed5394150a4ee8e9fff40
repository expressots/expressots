"use strict";
// src/semconv.ts
/**
* The URL of the AWS SQS Queue. It's a unique identifier for a queue in Amazon Simple Queue Service (SQS) and is used to access the queue and perform actions on it.
*
* @example https://sqs.us-east-1.amazonaws.com/123456789012/MyQueue
*
* @experimental This attribute is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const ATTR_AWS_SQS_QUEUE_URL = "aws.sqs.queue.url";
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
* A boolean that is true if the serverless function is executed for the first time (aka cold-start).
*
* @experimental This attribute is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const ATTR_FAAS_COLDSTART = "faas.coldstart";
/**
* The invocation ID of the current function invocation.
*
* @example "af9d5aa4-a685-4c5f-a22b-444f80b3cc28"
*
* @experimental This attribute is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const ATTR_FAAS_INVOCATION_ID = "faas.invocation_id";
/**
* Type of the trigger which caused this function invocation.
*
* @experimental This attribute is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const ATTR_FAAS_TRIGGER = "faas.trigger";
/**
* The number of messages sent, received, or processed in the scope of the batching operation.
*
* @example 0
* @example 1
* @example 2
*
* @note Instrumentations **SHOULD NOT** set `messaging.batch.message_count` on spans that operate with a single message. When a messaging client library supports both batch and single-message API for the same operation, instrumentations **SHOULD** use `messaging.batch.message_count` for batching APIs and **SHOULD NOT** use it for single-message APIs.
*
* @experimental This attribute is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const ATTR_MESSAGING_BATCH_MESSAGE_COUNT = "messaging.batch.message_count";
/**
* The message destination name
*
* @example MyQueue
* @example MyTopic
*
* @note Destination name **SHOULD** uniquely identify a specific queue, topic or other entity within the broker. If
* the broker doesn't have such notion, the destination name **SHOULD** uniquely identify the broker.
*
* @experimental This attribute is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const ATTR_MESSAGING_DESTINATION_NAME = "messaging.destination.name";
/**
* A value used by the messaging system as an identifier for the message, represented as a string.
*
* @example "452a7c7c7c7048c2f887f61572b18fc2"
*
* @experimental This attribute is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const ATTR_MESSAGING_MESSAGE_ID = "messaging.message.id";
/**
* The system-specific name of the messaging operation.
*
* @example ack
* @example nack
* @example send
*
* @experimental This attribute is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const ATTR_MESSAGING_OPERATION_NAME = "messaging.operation.name";
/**
* A string identifying the type of the messaging operation.
*
* @note If a custom value is used, it **MUST** be of low cardinality.
* @experimental This attribute is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const ATTR_MESSAGING_OPERATION_TYPE = "messaging.operation.type";
/**
* The messaging system as identified by the client instrumentation.
*
* @note The actual messaging system may differ from the one known by the client. For example, when using Kafka client libraries to communicate with Azure Event Hubs, the `messaging.system` is set to `kafka` based on the instrumentation's best knowledge.
*
* @experimental This attribute is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const ATTR_MESSAGING_SYSTEM = "messaging.system";
/**
* Enum value "pubsub" for attribute {@link ATTR_FAAS_TRIGGER}.
*
* A function is set to be executed when messages are sent to a messaging system
*
* @experimental This enum value is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const FAAS_TRIGGER_VALUE_PUBSUB = "pubsub";
/**
* Enum value "process" for attribute {@link ATTR_MESSAGING_OPERATION_TYPE}.
*
* One or more messages are processed by a consumer.
*
* @experimental This enum value is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const MESSAGING_OPERATION_TYPE_VALUE_PROCESS = "process";
/**
* Enum value "aws_sqs" for attribute {@link ATTR_MESSAGING_SYSTEM}.
*
* Amazon Simple Queue Service (SQS)
*
* @experimental This enum value is experimental and is subject to breaking changes in minor releases of `@opentelemetry/semantic-conventions`.
*/
const MESSAGING_SYSTEM_VALUE_AWS_SQS = "aws_sqs";
exports.ATTR_AWS_SQS_QUEUE_URL = ATTR_AWS_SQS_QUEUE_URL;
exports.ATTR_CLOUD_ACCOUNT_ID = ATTR_CLOUD_ACCOUNT_ID;
exports.ATTR_CLOUD_RESOURCE_ID = ATTR_CLOUD_RESOURCE_ID;
exports.ATTR_FAAS_COLDSTART = ATTR_FAAS_COLDSTART;
exports.ATTR_FAAS_INVOCATION_ID = ATTR_FAAS_INVOCATION_ID;
exports.ATTR_FAAS_TRIGGER = ATTR_FAAS_TRIGGER;
exports.ATTR_MESSAGING_BATCH_MESSAGE_COUNT = ATTR_MESSAGING_BATCH_MESSAGE_COUNT;
exports.ATTR_MESSAGING_DESTINATION_NAME = ATTR_MESSAGING_DESTINATION_NAME;
exports.ATTR_MESSAGING_MESSAGE_ID = ATTR_MESSAGING_MESSAGE_ID;
exports.ATTR_MESSAGING_OPERATION_NAME = ATTR_MESSAGING_OPERATION_NAME;
exports.ATTR_MESSAGING_OPERATION_TYPE = ATTR_MESSAGING_OPERATION_TYPE;
exports.ATTR_MESSAGING_SYSTEM = ATTR_MESSAGING_SYSTEM;
exports.FAAS_TRIGGER_VALUE_PUBSUB = FAAS_TRIGGER_VALUE_PUBSUB;
exports.MESSAGING_OPERATION_TYPE_VALUE_PROCESS = MESSAGING_OPERATION_TYPE_VALUE_PROCESS;
exports.MESSAGING_SYSTEM_VALUE_AWS_SQS = MESSAGING_SYSTEM_VALUE_AWS_SQS;

//# sourceMappingURL=semconv.cjs.map