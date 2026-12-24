import { endSpan, getTracedCreateClient, getTracedCreateStreamTrace } from "./utils.mjs";
import { PACKAGE_NAME, PACKAGE_VERSION } from "../version.mjs";
import { DB_SYSTEM_NAME_VALUE_REDIS } from "../semconv.mjs";
import { InstrumentationBase, InstrumentationNodeModuleDefinition, isWrapped, safeExecuteInTheMiddle } from "@opentelemetry/instrumentation";
import { SpanKind, context, trace } from "@opentelemetry/api";
import { ATTR_DB_OPERATION_NAME, ATTR_DB_QUERY_TEXT, ATTR_DB_SYSTEM_NAME, ATTR_SERVER_ADDRESS, ATTR_SERVER_PORT } from "@opentelemetry/semantic-conventions";
import { defaultDbStatementSerializer } from "@opentelemetry/redis-common";
// src/v2-v3/instrumentation.ts
/** @knipignore */
var RedisInstrumentationV2_V3 = class RedisInstrumentationV2_V3 extends InstrumentationBase {
	static COMPONENT = "redis";
	constructor(config = {}) {
		super(PACKAGE_NAME, PACKAGE_VERSION, config);
	}
	setConfig(config = {}) {
		super.setConfig(config);
	}
	init() {
		return [new InstrumentationNodeModuleDefinition("redis", [">=2.6.0 <4"], (moduleExports) => {
			if (isWrapped(moduleExports.RedisClient.prototype["internal_send_command"])) this._unwrap(moduleExports.RedisClient.prototype, "internal_send_command");
			this._wrap(moduleExports.RedisClient.prototype, "internal_send_command", this._getPatchInternalSendCommand());
			if (isWrapped(moduleExports.RedisClient.prototype["create_stream"])) this._unwrap(moduleExports.RedisClient.prototype, "create_stream");
			this._wrap(moduleExports.RedisClient.prototype, "create_stream", this._getPatchCreateStream());
			if (isWrapped(moduleExports.createClient)) this._unwrap(moduleExports, "createClient");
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
				const hasNoParentSpan = trace.getSpan(context.active()) === void 0;
				if (config.requireParentSpan === true && hasNoParentSpan) return original.apply(this, arguments);
				const dbStatementSerializer = config?.dbStatementSerializer || defaultDbStatementSerializer;
				const attributes = {};
				Object.assign(attributes, {
					[ATTR_DB_SYSTEM_NAME]: DB_SYSTEM_NAME_VALUE_REDIS,
					[ATTR_DB_OPERATION_NAME]: cmd.command,
					[ATTR_DB_QUERY_TEXT]: dbStatementSerializer(cmd.command, cmd.args)
				});
				const span = instrumentation.tracer.startSpan(`${RedisInstrumentationV2_V3.COMPONENT}-${cmd.command}`, {
					kind: SpanKind.CLIENT,
					attributes
				});
				if (this.connection_options) {
					const connectionAttributes = {};
					Object.assign(connectionAttributes, {
						[ATTR_SERVER_ADDRESS]: this.connection_options.host,
						[ATTR_SERVER_PORT]: this.connection_options.port
					});
					span.setAttributes(connectionAttributes);
				}
				const originalCallback = arguments[0].callback;
				if (originalCallback) {
					const originalContext = context.active();
					arguments[0].callback = function callback(err, reply) {
						if (config?.responseHook) {
							const responseHook = config.responseHook;
							safeExecuteInTheMiddle(() => {
								responseHook(span, cmd.command, cmd.args, reply);
							}, (err) => {
								if (err) instrumentation._diag.error("Error executing responseHook", err);
							}, true);
						}
						endSpan(span, err);
						return context.with(originalContext, originalCallback, this, ...arguments);
					};
				}
				try {
					return original.apply(this, arguments);
				} catch (rethrow) {
					endSpan(span, rethrow);
					throw rethrow;
				}
			};
		};
	}
	_getPatchCreateClient() {
		return function createClient(original) {
			return getTracedCreateClient(original);
		};
	}
	_getPatchCreateStream() {
		return function createReadStream(original) {
			return getTracedCreateStreamTrace(original);
		};
	}
};
export { RedisInstrumentationV2_V3 };

//# sourceMappingURL=instrumentation.mjs.map