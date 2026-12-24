import { SqsServiceExtension } from "./sqs.mjs";
import { BedrockRuntimeServiceExtension } from "./bedrock-runtime.mjs";
import { DynamodbServiceExtension } from "./dynamodb.mjs";
import { SecretsManagerServiceExtension } from "./secretsmanager.mjs";
import { SnsServiceExtension } from "./sns.mjs";
import { StepFunctionsServiceExtension } from "./stepfunctions.mjs";
import { LambdaServiceExtension } from "./lambda.mjs";
import { S3ServiceExtension } from "./s3.mjs";
import { KinesisServiceExtension } from "./kinesis.mjs";
// src/services/ServicesExtensions.ts
var ServicesExtensions = class {
	services = /* @__PURE__ */ new Map();
	constructor() {
		this.registerServices();
	}
	registerServices() {
		this.services.set("SecretsManager", new SecretsManagerServiceExtension());
		this.services.set("SFN", new StepFunctionsServiceExtension());
		this.services.set("SQS", new SqsServiceExtension());
		this.services.set("SNS", new SnsServiceExtension());
		this.services.set("DynamoDB", new DynamodbServiceExtension());
		this.services.set("Lambda", new LambdaServiceExtension());
		this.services.set("S3", new S3ServiceExtension());
		this.services.set("Kinesis", new KinesisServiceExtension());
		this.services.set("BedrockRuntime", new BedrockRuntimeServiceExtension());
	}
	requestPreSpanHook(request, config, diag) {
		const serviceExtension = this.services.get(request.serviceName);
		if (!serviceExtension) return { isIncoming: false };
		return serviceExtension.requestPreSpanHook(request, config, diag);
	}
	requestPostSpanHook(request) {
		const serviceExtension = this.services.get(request.serviceName);
		if (!serviceExtension?.requestPostSpanHook) return;
		return serviceExtension.requestPostSpanHook(request);
	}
	responseHook(response, span, tracer, config, startTime) {
		return this.services.get(response.request.serviceName)?.responseHook?.(response, span, tracer, config, startTime);
	}
	updateMetricInstruments(meter) {
		for (const serviceExtension of this.services.values()) serviceExtension.updateMetricInstruments?.(meter);
	}
};
export { ServicesExtensions };

//# sourceMappingURL=ServicesExtensions.mjs.map