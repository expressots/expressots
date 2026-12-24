"use strict";
const require_sqs = require("./sqs.cjs");
const require_bedrock_runtime = require("./bedrock-runtime.cjs");
const require_dynamodb = require("./dynamodb.cjs");
const require_secretsmanager = require("./secretsmanager.cjs");
const require_sns = require("./sns.cjs");
const require_stepfunctions = require("./stepfunctions.cjs");
const require_lambda = require("./lambda.cjs");
const require_s3 = require("./s3.cjs");
const require_kinesis = require("./kinesis.cjs");
// src/services/ServicesExtensions.ts
var ServicesExtensions = class {
	services = /* @__PURE__ */ new Map();
	constructor() {
		this.registerServices();
	}
	registerServices() {
		this.services.set("SecretsManager", new require_secretsmanager.SecretsManagerServiceExtension());
		this.services.set("SFN", new require_stepfunctions.StepFunctionsServiceExtension());
		this.services.set("SQS", new require_sqs.SqsServiceExtension());
		this.services.set("SNS", new require_sns.SnsServiceExtension());
		this.services.set("DynamoDB", new require_dynamodb.DynamodbServiceExtension());
		this.services.set("Lambda", new require_lambda.LambdaServiceExtension());
		this.services.set("S3", new require_s3.S3ServiceExtension());
		this.services.set("Kinesis", new require_kinesis.KinesisServiceExtension());
		this.services.set("BedrockRuntime", new require_bedrock_runtime.BedrockRuntimeServiceExtension());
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
exports.ServicesExtensions = ServicesExtensions;

//# sourceMappingURL=ServicesExtensions.cjs.map