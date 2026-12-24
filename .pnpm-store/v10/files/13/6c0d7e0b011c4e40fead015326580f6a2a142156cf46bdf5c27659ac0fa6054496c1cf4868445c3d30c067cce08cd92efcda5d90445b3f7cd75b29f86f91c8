import { DB_SYSTEM_NAME_VALUE_REDIS } from "./semconv.mjs";
import { endSpan } from "./utils.mjs";
import { PACKAGE_NAME, PACKAGE_VERSION } from "./version.mjs";
import { SpanKind, context, diag, trace } from "@opentelemetry/api";
import { InstrumentationBase, InstrumentationNodeModuleDefinition, isWrapped, safeExecuteInTheMiddle } from "@opentelemetry/instrumentation";
import { ATTR_DB_OPERATION_NAME, ATTR_DB_QUERY_TEXT, ATTR_DB_SYSTEM_NAME, ATTR_SERVER_ADDRESS, ATTR_SERVER_PORT } from "@opentelemetry/semantic-conventions";
import { defaultDbStatementSerializer } from "@opentelemetry/redis-common";
// src/instrumentation.ts
/** @knipignore */
const DEFAULT_CONFIG = { requireParentSpan: true };
var IORedisInstrumentation = class extends InstrumentationBase {
	constructor(config = {}) {
		super(PACKAGE_NAME, PACKAGE_VERSION, {
			...DEFAULT_CONFIG,
			...config
		});
	}
	setConfig(config = {}) {
		super.setConfig({
			...DEFAULT_CONFIG,
			...config
		});
	}
	init() {
		return [new InstrumentationNodeModuleDefinition("ioredis", [">=2.0.0 <7"], (module, moduleVersion) => {
			const moduleExports = module[Symbol.toStringTag] === "Module" ? module.default : module;
			if (isWrapped(moduleExports.prototype.sendCommand)) this._unwrap(moduleExports.prototype, "sendCommand");
			this._wrap(moduleExports.prototype, "sendCommand", this._patchSendCommand(moduleVersion));
			if (isWrapped(moduleExports.prototype.connect)) this._unwrap(moduleExports.prototype, "connect");
			this._wrap(moduleExports.prototype, "connect", this._patchConnection());
			return module;
		}, (module) => {
			if (module === void 0) return;
			const moduleExports = module[Symbol.toStringTag] === "Module" ? module.default : module;
			this._unwrap(moduleExports.prototype, "sendCommand");
			this._unwrap(moduleExports.prototype, "connect");
		})];
	}
	/**
	* Patch send command internal to trace requests
	*/
	_patchSendCommand(moduleVersion) {
		return (original) => {
			return this._traceSendCommand(original, moduleVersion);
		};
	}
	_patchConnection() {
		return (original) => {
			return this._traceConnection(original);
		};
	}
	_traceSendCommand(original, moduleVersion) {
		const instrumentation = this;
		return function(cmd) {
			if (arguments.length < 1 || typeof cmd !== "object") return original.apply(this, arguments);
			const config = instrumentation.getConfig();
			const dbStatementSerializer = config.dbStatementSerializer || defaultDbStatementSerializer;
			const hasNoParentSpan = trace.getSpan(context.active()) === void 0;
			if (config.requireParentSpan === true && hasNoParentSpan) return original.apply(this, arguments);
			const attributes = {};
			let operationName = cmd.name;
			const command = cmd;
			/**
			* ioredis sets metadata differently for MULTI/EXEC vs pipelines:
			* - MULTI/EXEC: queued commands have inTransaction = true; pipelineIndex tracks order in the transaction.
			* - Pipeline: commands have inTransaction = false; pipelineIndex increments per command (0, 1, 2…).
			*
			* Control commands ('multi'/'exec') are not prefixed.
			* These flags are used to prefix operation names so spans reflect transactional or pipelined commands.
			* Older ioredis versions (<=4.12.x) do not support prefixed operation names for multi/pipeline commands.
			*/
			if (command.inTransaction && cmd.name !== "multi" && cmd.name !== "exec") operationName = `MULTI ${cmd.name}`;
			else if (command.pipelineIndex != null && cmd.name !== "multi" && cmd.name !== "exec") operationName = `PIPELINE ${cmd.name}`;
			attributes[ATTR_DB_OPERATION_NAME] = operationName;
			const { host, port } = this.options;
			try {
				attributes[ATTR_DB_QUERY_TEXT] = dbStatementSerializer(cmd.name, cmd.args);
			} catch (error) {
				diag.error("ioredis instrumentation: dbStatementSerializer failed", error);
			}
			attributes[ATTR_DB_SYSTEM_NAME] = DB_SYSTEM_NAME_VALUE_REDIS;
			attributes[ATTR_SERVER_ADDRESS] = host;
			attributes[ATTR_SERVER_PORT] = port;
			const span = instrumentation.tracer.startSpan(cmd.name, {
				kind: SpanKind.CLIENT,
				attributes
			});
			const { requestHook } = config;
			if (requestHook) safeExecuteInTheMiddle(() => requestHook(span, {
				moduleVersion,
				cmdName: cmd.name,
				cmdArgs: cmd.args
			}), (e) => {
				if (e) diag.error("ioredis instrumentation: request hook failed", e);
			}, true);
			try {
				const result = original.apply(this, arguments);
				const origResolve = cmd.resolve;
				cmd.resolve = function(result) {
					safeExecuteInTheMiddle(() => config.responseHook?.(span, cmd.name, cmd.args, result), (e) => {
						if (e) diag.error("ioredis instrumentation: response hook failed", e);
					}, true);
					endSpan(span, null);
					origResolve(result);
				};
				const origReject = cmd.reject;
				cmd.reject = function(err) {
					endSpan(span, err);
					origReject(err);
				};
				return result;
			} catch (error) {
				endSpan(span, error);
				throw error;
			}
		};
	}
	_traceConnection(original) {
		const instrumentation = this;
		return function() {
			const hasNoParentSpan = trace.getSpan(context.active()) === void 0;
			if (instrumentation.getConfig().requireParentSpan === true && hasNoParentSpan) return original.apply(this, arguments);
			const attributes = {};
			const { host, port } = this.options;
			attributes[ATTR_DB_SYSTEM_NAME] = DB_SYSTEM_NAME_VALUE_REDIS;
			attributes[ATTR_DB_QUERY_TEXT] = "connect";
			attributes[ATTR_SERVER_ADDRESS] = host;
			attributes[ATTR_SERVER_PORT] = port;
			const span = instrumentation.tracer.startSpan("connect", {
				kind: SpanKind.CLIENT,
				attributes
			});
			try {
				const client = original.apply(this, arguments);
				endSpan(span, null);
				return client;
			} catch (error) {
				endSpan(span, error);
				throw error;
			}
		};
	}
};
export { IORedisInstrumentation };

//# sourceMappingURL=instrumentation.mjs.map