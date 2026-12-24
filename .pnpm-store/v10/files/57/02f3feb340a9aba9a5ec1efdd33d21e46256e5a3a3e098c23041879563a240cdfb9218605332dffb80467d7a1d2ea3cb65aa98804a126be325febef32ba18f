import { diag } from "@opentelemetry/api";
import { AmqplibInstrumentation } from "@opentelemetry/instrumentation-amqplib";
import { AwsLambdaInstrumentation } from "@opentelemetry/instrumentation-aws-lambda";
import { AwsInstrumentation } from "@opentelemetry/instrumentation-aws-sdk";
import { BunyanInstrumentation } from "@opentelemetry/instrumentation-bunyan";
import { CassandraDriverInstrumentation } from "@opentelemetry/instrumentation-cassandra-driver";
import { ConnectInstrumentation } from "@opentelemetry/instrumentation-connect";
import { CucumberInstrumentation } from "@opentelemetry/instrumentation-cucumber";
import { DataloaderInstrumentation } from "@opentelemetry/instrumentation-dataloader";
import { DnsInstrumentation } from "@opentelemetry/instrumentation-dns";
import { ExpressInstrumentation } from "@opentelemetry/instrumentation-express";
import { FsInstrumentation } from "@opentelemetry/instrumentation-fs";
import { GenericPoolInstrumentation } from "@opentelemetry/instrumentation-generic-pool";
import { GraphQLInstrumentation } from "@opentelemetry/instrumentation-graphql";
import { GrpcInstrumentation } from "@opentelemetry/instrumentation-grpc";
import { HapiInstrumentation } from "@opentelemetry/instrumentation-hapi";
import { HostMetricsInstrumentation } from "@opentelemetry/instrumentation-host-metrics";
import { HttpInstrumentation } from "@opentelemetry/instrumentation-http";
import { IORedisInstrumentation } from "@opentelemetry/instrumentation-ioredis";
import { KafkaJsInstrumentation } from "@opentelemetry/instrumentation-kafkajs";
import { KnexInstrumentation } from "@opentelemetry/instrumentation-knex";
import { KoaInstrumentation } from "@opentelemetry/instrumentation-koa";
import { LruMemoizerInstrumentation } from "@opentelemetry/instrumentation-lru-memoizer";
import { MemcachedInstrumentation } from "@opentelemetry/instrumentation-memcached";
import { MongoDBInstrumentation } from "@opentelemetry/instrumentation-mongodb";
import { MongooseInstrumentation } from "@opentelemetry/instrumentation-mongoose";
import { MySQL2Instrumentation } from "@opentelemetry/instrumentation-mysql2";
import { MySQLInstrumentation } from "@opentelemetry/instrumentation-mysql";
import { NestInstrumentation } from "@opentelemetry/instrumentation-nestjs-core";
import { NetInstrumentation } from "@opentelemetry/instrumentation-net";
import { OpenAIInstrumentation } from "@opentelemetry/instrumentation-openai";
import { OracleInstrumentation } from "@opentelemetry/instrumentation-oracledb";
import { PgInstrumentation } from "@opentelemetry/instrumentation-pg";
import { PinoInstrumentation } from "@opentelemetry/instrumentation-pino";
import { RedisInstrumentation } from "@opentelemetry/instrumentation-redis";
import { RestifyInstrumentation } from "@opentelemetry/instrumentation-restify";
import { RouterInstrumentation } from "@opentelemetry/instrumentation-router";
import { RuntimeNodeInstrumentation } from "@opentelemetry/instrumentation-runtime-node";
import { SocketIoInstrumentation } from "@opentelemetry/instrumentation-socket.io";
import { TediousInstrumentation } from "@opentelemetry/instrumentation-tedious";
import { UndiciInstrumentation } from "@opentelemetry/instrumentation-undici";
import { WinstonInstrumentation } from "@opentelemetry/instrumentation-winston";
import { alibabaCloudEcsDetector } from "@opentelemetry/resource-detector-alibaba-cloud";
import { awsBeanstalkDetector, awsEc2Detector, awsEcsDetector, awsEksDetector, awsLambdaDetector } from "@opentelemetry/resource-detector-aws";
import { containerDetector } from "@opentelemetry/resource-detector-container";
import { gcpDetector } from "@opentelemetry/resource-detector-gcp";
import { envDetector, hostDetector, osDetector, processDetector, serviceInstanceIdDetector } from "@opentelemetry/resources";
import { azureAppServiceDetector, azureFunctionsDetector, azureVmDetector } from "@opentelemetry/resource-detector-azure";
// src/utils.ts
const RESOURCE_DETECTOR_CONTAINER = "container";
const RESOURCE_DETECTOR_ENVIRONMENT = "env";
const RESOURCE_DETECTOR_HOST = "host";
const RESOURCE_DETECTOR_OS = "os";
const RESOURCE_DETECTOR_SERVICE_INSTANCE_ID = "serviceinstance";
const RESOURCE_DETECTOR_PROCESS = "process";
const RESOURCE_DETECTOR_ALIBABA = "alibaba";
const RESOURCE_DETECTOR_AWS = "aws";
const RESOURCE_DETECTOR_AZURE = "azure";
const RESOURCE_DETECTOR_GCP = "gcp";
const InstrumentationMap = {
	"@opentelemetry/instrumentation-amqplib": AmqplibInstrumentation,
	"@opentelemetry/instrumentation-aws-lambda": AwsLambdaInstrumentation,
	"@opentelemetry/instrumentation-aws-sdk": AwsInstrumentation,
	"@opentelemetry/instrumentation-bunyan": BunyanInstrumentation,
	"@opentelemetry/instrumentation-cassandra-driver": CassandraDriverInstrumentation,
	"@opentelemetry/instrumentation-connect": ConnectInstrumentation,
	"@opentelemetry/instrumentation-cucumber": CucumberInstrumentation,
	"@opentelemetry/instrumentation-dataloader": DataloaderInstrumentation,
	"@opentelemetry/instrumentation-dns": DnsInstrumentation,
	"@opentelemetry/instrumentation-express": ExpressInstrumentation,
	"@opentelemetry/instrumentation-fs": FsInstrumentation,
	"@opentelemetry/instrumentation-generic-pool": GenericPoolInstrumentation,
	"@opentelemetry/instrumentation-graphql": GraphQLInstrumentation,
	"@opentelemetry/instrumentation-grpc": GrpcInstrumentation,
	"@opentelemetry/instrumentation-hapi": HapiInstrumentation,
	"@opentelemetry/instrumentation-host-metrics": HostMetricsInstrumentation,
	"@opentelemetry/instrumentation-http": HttpInstrumentation,
	"@opentelemetry/instrumentation-ioredis": IORedisInstrumentation,
	"@opentelemetry/instrumentation-kafkajs": KafkaJsInstrumentation,
	"@opentelemetry/instrumentation-knex": KnexInstrumentation,
	"@opentelemetry/instrumentation-koa": KoaInstrumentation,
	"@opentelemetry/instrumentation-lru-memoizer": LruMemoizerInstrumentation,
	"@opentelemetry/instrumentation-memcached": MemcachedInstrumentation,
	"@opentelemetry/instrumentation-mongodb": MongoDBInstrumentation,
	"@opentelemetry/instrumentation-mongoose": MongooseInstrumentation,
	"@opentelemetry/instrumentation-mysql2": MySQL2Instrumentation,
	"@opentelemetry/instrumentation-mysql": MySQLInstrumentation,
	"@opentelemetry/instrumentation-nestjs-core": NestInstrumentation,
	"@opentelemetry/instrumentation-net": NetInstrumentation,
	"@opentelemetry/instrumentation-openai": OpenAIInstrumentation,
	"@opentelemetry/instrumentation-oracledb": OracleInstrumentation,
	"@opentelemetry/instrumentation-pg": PgInstrumentation,
	"@opentelemetry/instrumentation-pino": PinoInstrumentation,
	"@opentelemetry/instrumentation-redis": RedisInstrumentation,
	"@opentelemetry/instrumentation-restify": RestifyInstrumentation,
	"@opentelemetry/instrumentation-router": RouterInstrumentation,
	"@opentelemetry/instrumentation-runtime-node": RuntimeNodeInstrumentation,
	"@opentelemetry/instrumentation-socket.io": SocketIoInstrumentation,
	"@opentelemetry/instrumentation-tedious": TediousInstrumentation,
	"@opentelemetry/instrumentation-undici": UndiciInstrumentation,
	"@opentelemetry/instrumentation-winston": WinstonInstrumentation
};
const defaultExcludedInstrumentations = ["@opentelemetry/instrumentation-fs", "@opentelemetry/instrumentation-host-metrics"];
function shouldDisableInstrumentation(name, userConfig, enabledInstrumentationsFromEnv, disabledInstrumentationsFromEnv) {
	if (userConfig.enabled === false) {
		diag.debug(`Disabling instrumentation for ${name} - disabled by user config`);
		return true;
	}
	if (userConfig.enabled === true) {
		diag.debug(`Enabling instrumentation for ${name} - explicitly enabled by user config`);
		return false;
	}
	if (disabledInstrumentationsFromEnv.includes(name)) {
		diag.debug(`Disabling instrumentation for ${name} - disabled by env var`);
		return true;
	}
	const isEnabledEnvSet = !!process.env.OTEL_NODE_ENABLED_INSTRUMENTATIONS;
	if (isEnabledEnvSet && !enabledInstrumentationsFromEnv.includes(name)) {
		diag.debug(`Disabling instrumentation for ${name} - not in enabled env var list`);
		return true;
	}
	if (!isEnabledEnvSet && defaultExcludedInstrumentations.includes(name)) {
		diag.debug(`Disabling instrumentation for ${name} - excluded by default`);
		return true;
	}
	return false;
}
function getNodeAutoInstrumentations(inputConfigs = {}) {
	checkManuallyProvidedInstrumentationNames(Object.keys(inputConfigs));
	const enabledInstrumentationsFromEnv = getEnabledInstrumentationsFromEnv();
	const disabledInstrumentationsFromEnv = getDisabledInstrumentationsFromEnv();
	const instrumentations = [];
	for (const name of Object.keys(InstrumentationMap)) {
		const Instance = InstrumentationMap[name];
		const userConfig = inputConfigs[name] ?? {};
		if (shouldDisableInstrumentation(name, userConfig, enabledInstrumentationsFromEnv, disabledInstrumentationsFromEnv)) continue;
		try {
			diag.debug(`Loading instrumentation for ${name}`);
			instrumentations.push(new Instance(userConfig));
		} catch (e) {
			diag.error(e);
		}
	}
	return instrumentations;
}
function checkManuallyProvidedInstrumentationNames(manuallyProvidedInstrumentationNames) {
	for (const name of manuallyProvidedInstrumentationNames) if (!Object.prototype.hasOwnProperty.call(InstrumentationMap, name)) diag.error(`Provided instrumentation name "${name}" not found`);
}
function getInstrumentationsFromEnv(envVar) {
	const envVarValue = process.env[envVar];
	if (envVarValue == null) return [];
	const instrumentationsFromEnv = envVarValue?.split(",").map((instrumentationPkgSuffix) => `@opentelemetry/instrumentation-${instrumentationPkgSuffix.trim()}`);
	checkManuallyProvidedInstrumentationNames(instrumentationsFromEnv);
	return instrumentationsFromEnv;
}
/**
* Returns the list of instrumentations that are enabled based on the environment variable.
* If the environment variable is unset, returns all instrumentation that are enabled by default.
*/
function getEnabledInstrumentationsFromEnv() {
	if (!process.env.OTEL_NODE_ENABLED_INSTRUMENTATIONS) return Object.keys(InstrumentationMap).filter((key) => !defaultExcludedInstrumentations.includes(key));
	return getInstrumentationsFromEnv("OTEL_NODE_ENABLED_INSTRUMENTATIONS");
}
/**
* Returns the list of instrumentations that are disabled based on the environment variable.
*/
function getDisabledInstrumentationsFromEnv() {
	if (!process.env.OTEL_NODE_DISABLED_INSTRUMENTATIONS) return [];
	return getInstrumentationsFromEnv("OTEL_NODE_DISABLED_INSTRUMENTATIONS");
}
function getResourceDetectorsFromEnv() {
	const resourceDetectors = /* @__PURE__ */ new Map([
		[RESOURCE_DETECTOR_CONTAINER, containerDetector],
		[RESOURCE_DETECTOR_HOST, hostDetector],
		[RESOURCE_DETECTOR_OS, osDetector],
		[RESOURCE_DETECTOR_SERVICE_INSTANCE_ID, serviceInstanceIdDetector],
		[RESOURCE_DETECTOR_PROCESS, processDetector],
		[RESOURCE_DETECTOR_ALIBABA, alibabaCloudEcsDetector],
		[RESOURCE_DETECTOR_GCP, gcpDetector],
		[RESOURCE_DETECTOR_AWS, [
			awsEc2Detector,
			awsEcsDetector,
			awsEksDetector,
			awsBeanstalkDetector,
			awsLambdaDetector
		]],
		[RESOURCE_DETECTOR_AZURE, [
			azureAppServiceDetector,
			azureFunctionsDetector,
			azureVmDetector
		]],
		[RESOURCE_DETECTOR_ENVIRONMENT, envDetector]
	]);
	const resourceDetectorsFromEnv = process.env.OTEL_NODE_RESOURCE_DETECTORS?.split(",") ?? ["all"];
	if (resourceDetectorsFromEnv.includes("all")) return [...resourceDetectors.values()].flat();
	if (resourceDetectorsFromEnv.includes("none")) return [];
	return resourceDetectorsFromEnv.flatMap((detector) => {
		const resourceDetector = resourceDetectors.get(detector);
		if (!resourceDetector) diag.error(`Invalid resource detector "${detector}" specified in the environment variable OTEL_NODE_RESOURCE_DETECTORS`);
		return resourceDetector || [];
	});
}
export { getNodeAutoInstrumentations, getResourceDetectorsFromEnv };

//# sourceMappingURL=utils.mjs.map