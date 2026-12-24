"use strict";
const require_utils = require("./utils.cjs");
const require_version = require("../version.cjs");
const require_semconv = require("../semconv.cjs");
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
let _opentelemetry_redis_common = require("@opentelemetry/redis-common");
// src/v2-v3/instrumentation.ts
/** @knipignore */
var RedisInstrumentationV2_V3 = class RedisInstrumentationV2_V3 extends _opentelemetry_instrumentation.InstrumentationBase {
	static COMPONENT = "redis";
	constructor(config = {}) {
		super(require_version.PACKAGE_NAME, require_version.PACKAGE_VERSION, config);
	}
	setConfig(config = {}) {
		super.setConfig(config);
	}
	init() {
		return [new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition("redis", [">=2.6.0 <4"], (moduleExports) => {
			if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports.RedisClient.prototype["internal_send_command"])) this._unwrap(moduleExports.RedisClient.prototype, "internal_send_command");
			this._wrap(moduleExports.RedisClient.prototype, "internal_send_command", this._getPatchInternalSendCommand());
			if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports.RedisClient.prototype["create_stream"])) this._unwrap(moduleExports.RedisClient.prototype, "create_stream");
			this._wrap(moduleExports.RedisClient.prototype, "create_stream", this._getPatchCreateStream());
			if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports.createClient)) this._unwrap(moduleExports, "createClient");
			this._wrap(moduleExports, "createClient", this._getPatchCreateClient());
			return moduleExports;
		}, (moduleExports) => {
			if (moduleExports === void 0) return;
			this._unwrap(moduleExports.RedisClient.prototype, "internal_send_command");
			this._unwrap(moduleExports.RedisClient.prototype, "create_stream");
			this._unwrap(moduleExports, "createClient");
		})];
	}
	/**
	* Patch internal_send_command(...) to trace requests
	*/
	_getPatchInternalSendCommand() {
		const instrumentation = this;
		return function internal_send_command(original) {
			return function internal_send_command_trace(cmd) {
				if (arguments.length !== 1 || typeof cmd !== "object") return original.apply(this, arguments);
				const config = instrumentation.getConfig();
				const hasNoParentSpan = _opentelemetry_api.trace.getSpan(_opentelemetry_api.context.active()) === void 0;
				if (config.requireParentSpan === true && hasNoParentSpan) return original.apply(this, arguments);
				const dbStatementSerializer = config?.dbStatementSerializer || _opentelemetry_redis_common.defaultDbStatementSerializer;
				const attributes = {};
				Object.assign(attributes, {
					[_opentelemetry_semantic_conventions.ATTR_DB_SYSTEM_NAME]: require_semconv.DB_SYSTEM_NAME_VALUE_REDIS,
					[_opentelemetry_semantic_conventions.ATTR_DB_OPERATION_NAME]: cmd.command,
					[_opentelemetry_semantic_conventions.ATTR_DB_QUERY_TEXT]: dbStatementSerializer(cmd.command, cmd.args)
				});
				const span = instrumentation.tracer.startSpan(`${RedisInstrumentationV2_V3.COMPONENT}-${cmd.command}`, {
					kind: _opentelemetry_api.SpanKind.CLIENT,
					attributes
				});
				if (this.connection_options) {
					const connectionAttributes = {};
					Object.assign(connectionAttributes, {
						[_opentelemetry_semantic_conventions.ATTR_SERVER_ADDRESS]: this.connection_options.host,
						[_opentelemetry_semantic_conventions.ATTR_SERVER_PORT]: this.connection_options.port
					});
					span.setAttributes(connectionAttributes);
				}
				const originalCallback = arguments[0].callback;
				if (originalCallback) {
					const originalContext = _opentelemetry_api.context.active();
					arguments[0].callback = function callback(err, reply) {
						if (config?.responseHook) {
							const responseHook = config.responseHook;
							(0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => {
								responseHook(span, cmd.command, cmd.args, reply);
							}, (err) => {
								if (err) instrumentation._diag.error("Error executing responseHook", err);
							}, true);
						}
						require_utils.endSpan(span, err);
						return _opentelemetry_api.context.with(originalContext, originalCallback, this, ...arguments);
					};
				}
				try {
					return original.apply(this, arguments);
				} catch (rethrow) {
					require_utils.endSpan(span, rethrow);
					throw rethrow;
				}
			};
		};
	}
	_getPatchCreateClient() {
		return function createClient(original) {
			return require_utils.getTracedCreateClient(original);
		};
	}
	_getPatchCreateStream() {
		return function createReadStream(original) {
			return require_utils.getTracedCreateStreamTrace(original);
		};
	}
};
exports.RedisInstrumentationV2_V3 = RedisInstrumentationV2_V3;

//# sourceMappingURL=instrumentation.cjs.map