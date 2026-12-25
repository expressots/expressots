"use strict";
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_instrumentation_amqplib = require("@opentelemetry/instrumentation-amqplib");
let _opentelemetry_instrumentation_aws_lambda = require("@opentelemetry/instrumentation-aws-lambda");
let _opentelemetry_instrumentation_aws_sdk = require("@opentelemetry/instrumentation-aws-sdk");
let _opentelemetry_instrumentation_bunyan = require("@opentelemetry/instrumentation-bunyan");
let _opentelemetry_instrumentation_cassandra_driver = require("@opentelemetry/instrumentation-cassandra-driver");
let _opentelemetry_instrumentation_connect = require("@opentelemetry/instrumentation-connect");
let _opentelemetry_instrumentation_cucumber = require("@opentelemetry/instrumentation-cucumber");
let _opentelemetry_instrumentation_dataloader = require("@opentelemetry/instrumentation-dataloader");
let _opentelemetry_instrumentation_dns = require("@opentelemetry/instrumentation-dns");
let _opentelemetry_instrumentation_express = require("@opentelemetry/instrumentation-express");
let _opentelemetry_instrumentation_fs = require("@opentelemetry/instrumentation-fs");
let _opentelemetry_instrumentation_generic_pool = require("@opentelemetry/instrumentation-generic-pool");
let _opentelemetry_instrumentation_graphql = require("@opentelemetry/instrumentation-graphql");
let _opentelemetry_instrumentation_grpc = require("@opentelemetry/instrumentation-grpc");
let _opentelemetry_instrumentation_hapi = require("@opentelemetry/instrumentation-hapi");
let _opentelemetry_instrumentation_host_metrics = require("@opentelemetry/instrumentation-host-metrics");
let _opentelemetry_instrumentation_http = require("@opentelemetry/instrumentation-http");
let _opentelemetry_instrumentation_ioredis = require("@opentelemetry/instrumentation-ioredis");
let _opentelemetry_instrumentation_kafkajs = require("@opentelemetry/instrumentation-kafkajs");
let _opentelemetry_instrumentation_knex = require("@opentelemetry/instrumentation-knex");
let _opentelemetry_instrumentation_koa = require("@opentelemetry/instrumentation-koa");
let _opentelemetry_instrumentation_lru_memoizer = require("@opentelemetry/instrumentation-lru-memoizer");
let _opentelemetry_instrumentation_memcached = require("@opentelemetry/instrumentation-memcached");
let _opentelemetry_instrumentation_mongodb = require("@opentelemetry/instrumentation-mongodb");
let _opentelemetry_instrumentation_mongoose = require("@opentelemetry/instrumentation-mongoose");
let _opentelemetry_instrumentation_mysql2 = require("@opentelemetry/instrumentation-mysql2");
let _opentelemetry_instrumentation_mysql = require("@opentelemetry/instrumentation-mysql");
let _opentelemetry_instrumentation_nestjs_core = require("@opentelemetry/instrumentation-nestjs-core");
let _opentelemetry_instrumentation_net = require("@opentelemetry/instrumentation-net");
let _opentelemetry_instrumentation_openai = require("@opentelemetry/instrumentation-openai");
let _opentelemetry_instrumentation_oracledb = require("@opentelemetry/instrumentation-oracledb");
let _opentelemetry_instrumentation_pg = require("@opentelemetry/instrumentation-pg");
let _opentelemetry_instrumentation_pino = require("@opentelemetry/instrumentation-pino");
let _opentelemetry_instrumentation_redis = require("@opentelemetry/instrumentation-redis");
let _opentelemetry_instrumentation_restify = require("@opentelemetry/instrumentation-restify");
let _opentelemetry_instrumentation_router = require("@opentelemetry/instrumentation-router");
let _opentelemetry_instrumentation_runtime_node = require("@opentelemetry/instrumentation-runtime-node");
let _opentelemetry_instrumentation_socket_io = require("@opentelemetry/instrumentation-socket.io");
let _opentelemetry_instrumentation_tedious = require("@opentelemetry/instrumentation-tedious");
let _opentelemetry_instrumentation_undici = require("@opentelemetry/instrumentation-undici");
let _opentelemetry_instrumentation_winston = require("@opentelemetry/instrumentation-winston");
let _opentelemetry_resource_detector_alibaba_cloud = require("@opentelemetry/resource-detector-alibaba-cloud");
let _opentelemetry_resource_detector_aws = require("@opentelemetry/resource-detector-aws");
let _opentelemetry_resource_detector_container = require("@opentelemetry/resource-detector-container");
let _opentelemetry_resource_detector_gcp = require("@opentelemetry/resource-detector-gcp");
let _opentelemetry_resources = require("@opentelemetry/resources");
let _opentelemetry_resource_detector_azure = require("@opentelemetry/resource-detector-azure");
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
	"@opentelemetry/instrumentation-amqplib": _opentelemetry_instrumentation_amqplib.AmqplibInstrumentation,
	"@opentelemetry/instrumentation-aws-lambda": _opentelemetry_instrumentation_aws_lambda.AwsLambdaInstrumentation,
	"@opentelemetry/instrumentation-aws-sdk": _opentelemetry_instrumentation_aws_sdk.AwsInstrumentation,
	"@opentelemetry/instrumentation-bunyan": _opentelemetry_instrumentation_bunyan.BunyanInstrumentation,
	"@opentelemetry/instrumentation-cassandra-driver": _opentelemetry_instrumentation_cassandra_driver.CassandraDriverInstrumentation,
	"@opentelemetry/instrumentation-connect": _opentelemetry_instrumentation_connect.ConnectInstrumentation,
	"@opentelemetry/instrumentation-cucumber": _opentelemetry_instrumentation_cucumber.CucumberInstrumentation,
	"@opentelemetry/instrumentation-dataloader": _opentelemetry_instrumentation_dataloader.DataloaderInstrumentation,
	"@opentelemetry/instrumentation-dns": _opentelemetry_instrumentation_dns.DnsInstrumentation,
	"@opentelemetry/instrumentation-express": _opentelemetry_instrumentation_express.ExpressInstrumentation,
	"@opentelemetry/instrumentation-fs": _opentelemetry_instrumentation_fs.FsInstrumentation,
	"@opentelemetry/instrumentation-generic-pool": _opentelemetry_instrumentation_generic_pool.GenericPoolInstrumentation,
	"@opentelemetry/instrumentation-graphql": _opentelemetry_instrumentation_graphql.GraphQLInstrumentation,
	"@opentelemetry/instrumentation-grpc": _opentelemetry_instrumentation_grpc.GrpcInstrumentation,
	"@opentelemetry/instrumentation-hapi": _opentelemetry_instrumentation_hapi.HapiInstrumentation,
	"@opentelemetry/instrumentation-host-metrics": _opentelemetry_instrumentation_host_metrics.HostMetricsInstrumentation,
	"@opentelemetry/instrumentation-http": _opentelemetry_instrumentation_http.HttpInstrumentation,
	"@opentelemetry/instrumentation-ioredis": _opentelemetry_instrumentation_ioredis.IORedisInstrumentation,
	"@opentelemetry/instrumentation-kafkajs": _opentelemetry_instrumentation_kafkajs.KafkaJsInstrumentation,
	"@opentelemetry/instrumentation-knex": _opentelemetry_instrumentation_knex.KnexInstrumentation,
	"@opentelemetry/instrumentation-koa": _opentelemetry_instrumentation_koa.KoaInstrumentation,
	"@opentelemetry/instrumentation-lru-memoizer": _opentelemetry_instrumentation_lru_memoizer.LruMemoizerInstrumentation,
	"@opentelemetry/instrumentation-memcached": _opentelemetry_instrumentation_memcached.MemcachedInstrumentation,
	"@opentelemetry/instrumentation-mongodb": _opentelemetry_instrumentation_mongodb.MongoDBInstrumentation,
	"@opentelemetry/instrumentation-mongoose": _opentelemetry_instrumentation_mongoose.MongooseInstrumentation,
	"@opentelemetry/instrumentation-mysql2": _opentelemetry_instrumentation_mysql2.MySQL2Instrumentation,
	"@opentelemetry/instrumentation-mysql": _opentelemetry_instrumentation_mysql.MySQLInstrumentation,
	"@opentelemetry/instrumentation-nestjs-core": _opentelemetry_instrumentation_nestjs_core.NestInstrumentation,
	"@opentelemetry/instrumentation-net": _opentelemetry_instrumentation_net.NetInstrumentation,
	"@opentelemetry/instrumentation-openai": _opentelemetry_instrumentation_openai.OpenAIInstrumentation,
	"@opentelemetry/instrumentation-oracledb": _opentelemetry_instrumentation_oracledb.OracleInstrumentation,
	"@opentelemetry/instrumentation-pg": _opentelemetry_instrumentation_pg.PgInstrumentation,
	"@opentelemetry/instrumentation-pino": _opentelemetry_instrumentation_pino.PinoInstrumentation,
	"@opentelemetry/instrumentation-redis": _opentelemetry_instrumentation_redis.RedisInstrumentation,
	"@opentelemetry/instrumentation-restify": _opentelemetry_instrumentation_restify.RestifyInstrumentation,
	"@opentelemetry/instrumentation-router": _opentelemetry_instrumentation_router.RouterInstrumentation,
	"@opentelemetry/instrumentation-runtime-node": _opentelemetry_instrumentation_runtime_node.RuntimeNodeInstrumentation,
	"@opentelemetry/instrumentation-socket.io": _opentelemetry_instrumentation_socket_io.SocketIoInstrumentation,
	"@opentelemetry/instrumentation-tedious": _opentelemetry_instrumentation_tedious.TediousInstrumentation,
	"@opentelemetry/instrumentation-undici": _opentelemetry_instrumentation_undici.UndiciInstrumentation,
	"@opentelemetry/instrumentation-winston": _opentelemetry_instrumentation_winston.WinstonInstrumentation
};
const defaultExcludedInstrumentations = ["@opentelemetry/instrumentation-fs", "@opentelemetry/instrumentation-host-metrics"];
function shouldDisableInstrumentation(name, userConfig, enabledInstrumentationsFromEnv, disabledInstrumentationsFromEnv) {
	if (userConfig.enabled === false) {
		_opentelemetry_api.diag.debug(`Disabling instrumentation for ${name} - disabled by user config`);
		return true;
	}
	if (userConfig.enabled === true) {
		_opentelemetry_api.diag.debug(`Enabling instrumentation for ${name} - explicitly enabled by user config`);
		return false;
	}
	if (disabledInstrumentationsFromEnv.includes(name)) {
		_opentelemetry_api.diag.debug(`Disabling instrumentation for ${name} - disabled by env var`);
		return true;
	}
	const isEnabledEnvSet = !!process.env.OTEL_NODE_ENABLED_INSTRUMENTATIONS;
	if (isEnabledEnvSet && !enabledInstrumentationsFromEnv.includes(name)) {
		_opentelemetry_api.diag.debug(`Disabling instrumentation for ${name} - not in enabled env var list`);
		return true;
	}
	if (!isEnabledEnvSet && defaultExcludedInstrumentations.includes(name)) {
		_opentelemetry_api.diag.debug(`Disabling instrumentation for ${name} - excluded by default`);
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
			_opentelemetry_api.diag.debug(`Loading instrumentation for ${name}`);
			instrumentations.push(new Instance(userConfig));
		} catch (e) {
			_opentelemetry_api.diag.error(e);
		}
	}
	return instrumentations;
}
function checkManuallyProvidedInstrumentationNames(manuallyProvidedInstrumentationNames) {
	for (const name of manuallyProvidedInstrumentationNames) if (!Object.prototype.hasOwnProperty.call(InstrumentationMap, name)) _opentelemetry_api.diag.error(`Provided instrumentation name "${name}" not found`);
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
		[RESOURCE_DETECTOR_CONTAINER, _opentelemetry_resource_detector_container.containerDetector],
		[RESOURCE_DETECTOR_HOST, _opentelemetry_resources.hostDetector],
		[RESOURCE_DETECTOR_OS, _opentelemetry_resources.osDetector],
		[RESOURCE_DETECTOR_SERVICE_INSTANCE_ID, _opentelemetry_resources.serviceInstanceIdDetector],
		[RESOURCE_DETECTOR_PROCESS, _opentelemetry_resources.processDetector],
		[RESOURCE_DETECTOR_ALIBABA, _opentelemetry_resource_detector_alibaba_cloud.alibabaCloudEcsDetector],
		[RESOURCE_DETECTOR_GCP, _opentelemetry_resource_detector_gcp.gcpDetector],
		[RESOURCE_DETECTOR_AWS, [
			_opentelemetry_resource_detector_aws.awsEc2Detector,
			_opentelemetry_resource_detector_aws.awsEcsDetector,
			_opentelemetry_resource_detector_aws.awsEksDetector,
			_opentelemetry_resource_detector_aws.awsBeanstalkDetector,
			_opentelemetry_resource_detector_aws.awsLambdaDetector
		]],
		[RESOURCE_DETECTOR_AZURE, [
			_opentelemetry_resource_detector_azure.azureAppServiceDetector,
			_opentelemetry_resource_detector_azure.azureFunctionsDetector,
			_opentelemetry_resource_detector_azure.azureVmDetector
		]],
		[RESOURCE_DETECTOR_ENVIRONMENT, _opentelemetry_resources.envDetector]
	]);
	const resourceDetectorsFromEnv = process.env.OTEL_NODE_RESOURCE_DETECTORS?.split(",") ?? ["all"];
	if (resourceDetectorsFromEnv.includes("all")) return [...resourceDetectors.values()].flat();
	if (resourceDetectorsFromEnv.includes("none")) return [];
	return resourceDetectorsFromEnv.flatMap((detector) => {
		const resourceDetector = resourceDetectors.get(detector);
		if (!resourceDetector) _opentelemetry_api.diag.error(`Invalid resource detector "${detector}" specified in the environment variable OTEL_NODE_RESOURCE_DETECTORS`);
		return resourceDetector || [];
	});
}
exports.getNodeAutoInstrumentations = getNodeAutoInstrumentations;
exports.getResourceDetectorsFromEnv = getResourceDetectorsFromEnv;

//# sourceMappingURL=utils.cjs.map