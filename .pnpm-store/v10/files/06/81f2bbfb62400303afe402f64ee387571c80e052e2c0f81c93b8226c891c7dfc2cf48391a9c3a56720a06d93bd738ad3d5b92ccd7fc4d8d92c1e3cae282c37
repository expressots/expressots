"use strict";
const require_utils = require("./utils.cjs");
const require_version = require("../version.cjs");
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
let _opentelemetry_redis_common = require("@opentelemetry/redis-common");
// src/v4-v5/instrumentation.ts
/** @knipignore */
const OTEL_OPEN_SPANS = Symbol("opentelemetry.instrumentation.redis.open_spans");
const MULTI_COMMAND_OPTIONS = Symbol("opentelemetry.instrumentation.redis.multi_command_options");
var RedisInstrumentationV4_V5 = class RedisInstrumentationV4_V5 extends _opentelemetry_instrumentation.InstrumentationBase {
	static COMPONENT = "redis";
	constructor(config = {}) {
		super(require_version.PACKAGE_NAME, require_version.PACKAGE_VERSION, config);
	}
	setConfig(config = {}) {
		super.setConfig(config);
	}
	init() {
		return [this._getInstrumentationNodeModuleDefinition("@redis/client"), this._getInstrumentationNodeModuleDefinition("@node-redis/client")];
	}
	_getInstrumentationNodeModuleDefinition(basePackageName) {
		const commanderModuleFile = new _opentelemetry_instrumentation.InstrumentationNodeModuleFile(`${basePackageName}/dist/lib/commander.js`, ["^1.0.0"], (moduleExports, moduleVersion) => {
			const transformCommandArguments = moduleExports.transformCommandArguments;
			if (!transformCommandArguments) {
				this._diag.error("internal instrumentation error, missing transformCommandArguments function");
				return moduleExports;
			}
			const functionToPatch = moduleVersion?.startsWith("1.0.") ? "extendWithCommands" : "attachCommands";
			if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports?.[functionToPatch])) this._unwrap(moduleExports, functionToPatch);
			this._wrap(moduleExports, functionToPatch, this._getPatchExtendWithCommands(transformCommandArguments));
			return moduleExports;
		}, (moduleExports) => {
			if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports?.extendWithCommands)) this._unwrap(moduleExports, "extendWithCommands");
			if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports?.attachCommands)) this._unwrap(moduleExports, "attachCommands");
		});
		const multiCommanderModule = new _opentelemetry_instrumentation.InstrumentationNodeModuleFile(`${basePackageName}/dist/lib/client/multi-command.js`, [
			"^1.0.0",
			"^5.0.0",
			"^6.0.0"
		], (moduleExports) => {
			const redisClientMultiCommandPrototype = moduleExports?.default?.prototype;
			if ((0, _opentelemetry_instrumentation.isWrapped)(redisClientMultiCommandPrototype?.exec)) this._unwrap(redisClientMultiCommandPrototype, "exec");
			this._wrap(redisClientMultiCommandPrototype, "exec", this._getPatchMultiCommandsExec(false));
			if ((0, _opentelemetry_instrumentation.isWrapped)(redisClientMultiCommandPrototype?.execAsPipeline)) this._unwrap(redisClientMultiCommandPrototype, "execAsPipeline");
			this._wrap(redisClientMultiCommandPrototype, "execAsPipeline", this._getPatchMultiCommandsExec(true));
			if ((0, _opentelemetry_instrumentation.isWrapped)(redisClientMultiCommandPrototype?.addCommand)) this._unwrap(redisClientMultiCommandPrototype, "addCommand");
			this._wrap(redisClientMultiCommandPrototype, "addCommand", this._getPatchMultiCommandsAddCommand());
			return moduleExports;
		}, (moduleExports) => {
			const redisClientMultiCommandPrototype = moduleExports?.default?.prototype;
			if ((0, _opentelemetry_instrumentation.isWrapped)(redisClientMultiCommandPrototype?.exec)) this._unwrap(redisClientMultiCommandPrototype, "exec");
			if ((0, _opentelemetry_instrumentation.isWrapped)(redisClientMultiCommandPrototype?.addCommand)) this._unwrap(redisClientMultiCommandPrototype, "addCommand");
		});
		const clientIndexModule = new _opentelemetry_instrumentation.InstrumentationNodeModuleFile(`${basePackageName}/dist/lib/client/index.js`, [
			"^1.0.0",
			"^5.0.0",
			"^6.0.0"
		], (moduleExports) => {
			const redisClientPrototype = moduleExports?.default?.prototype;
			if (redisClientPrototype?.multi) {
				if ((0, _opentelemetry_instrumentation.isWrapped)(redisClientPrototype?.multi)) this._unwrap(redisClientPrototype, "multi");
				this._wrap(redisClientPrototype, "multi", this._getPatchRedisClientMulti());
			}
			if (redisClientPrototype?.MULTI) {
				if ((0, _opentelemetry_instrumentation.isWrapped)(redisClientPrototype?.MULTI)) this._unwrap(redisClientPrototype, "MULTI");
				this._wrap(redisClientPrototype, "MULTI", this._getPatchRedisClientMulti());
			}
			if ((0, _opentelemetry_instrumentation.isWrapped)(redisClientPrototype?.sendCommand)) this._unwrap(redisClientPrototype, "sendCommand");
			this._wrap(redisClientPrototype, "sendCommand", this._getPatchRedisClientSendCommand());
			this._wrap(redisClientPrototype, "connect", this._getPatchedClientConnect());
			return moduleExports;
		}, (moduleExports) => {
			const redisClientPrototype = moduleExports?.default?.prototype;
			if ((0, _opentelemetry_instrumentation.isWrapped)(redisClientPrototype?.multi)) this._unwrap(redisClientPrototype, "multi");
			if ((0, _opentelemetry_instrumentation.isWrapped)(redisClientPrototype?.MULTI)) this._unwrap(redisClientPrototype, "MULTI");
			if ((0, _opentelemetry_instrumentation.isWrapped)(redisClientPrototype?.sendCommand)) this._unwrap(redisClientPrototype, "sendCommand");
		});
		const clusterIndexModule = new _opentelemetry_instrumentation.InstrumentationNodeModuleFile(`${basePackageName}/dist/lib/cluster/index.js`, [
			"^1.0.0",
			"^5.0.0",
			"^6.0.0"
		], (moduleExports) => {
			const redisClusterPrototype = moduleExports?.default?.prototype;
			if (redisClusterPrototype?.MULTI) {
				if ((0, _opentelemetry_instrumentation.isWrapped)(redisClusterPrototype?.MULTI)) this._unwrap(redisClusterPrototype, "MULTI");
				this._wrap(redisClusterPrototype, "MULTI", this._getPatchRedisClusterMulti());
			}
			return moduleExports;
		}, (moduleExports) => {
			const redisClusterPrototype = moduleExports?.default?.prototype;
			if ((0, _opentelemetry_instrumentation.isWrapped)(redisClusterPrototype?.MULTI)) this._unwrap(redisClusterPrototype, "MULTI");
		});
		const clusterMultiCommanderModule = new _opentelemetry_instrumentation.InstrumentationNodeModuleFile(`${basePackageName}/dist/lib/cluster/multi-command.js`, [
			"^1.0.0",
			"^5.0.0",
			"^6.0.0"
		], (moduleExports) => {
			const redisClusterMultiCommandPrototype = moduleExports?.default?.prototype;
			if ((0, _opentelemetry_instrumentation.isWrapped)(redisClusterMultiCommandPrototype?.exec)) this._unwrap(redisClusterMultiCommandPrototype, "exec");
			this._wrap(redisClusterMultiCommandPrototype, "exec", this._getPatchMultiCommandsExec(false));
			if ((0, _opentelemetry_instrumentation.isWrapped)(redisClusterMultiCommandPrototype?.addCommand)) this._unwrap(redisClusterMultiCommandPrototype, "addCommand");
			this._wrap(redisClusterMultiCommandPrototype, "addCommand", this._getPatchClusterMultiCommandsAddCommand());
			return moduleExports;
		}, (moduleExports) => {
			const redisClusterMultiCommandPrototype = moduleExports?.default?.prototype;
			if ((0, _opentelemetry_instrumentation.isWrapped)(redisClusterMultiCommandPrototype?.exec)) this._unwrap(redisClusterMultiCommandPrototype, "exec");
			if ((0, _opentelemetry_instrumentation.isWrapped)(redisClusterMultiCommandPrototype?.addCommand)) this._unwrap(redisClusterMultiCommandPrototype, "addCommand");
		});
		return new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition(basePackageName, [
			"^1.0.0",
			"^5.0.0",
			"^6.0.0"
		], (moduleExports) => {
			return moduleExports;
		}, () => {}, [
			commanderModuleFile,
			multiCommanderModule,
			clientIndexModule,
			clusterIndexModule,
			clusterMultiCommanderModule
		]);
	}
	_getPatchExtendWithCommands(transformCommandArguments) {
		const plugin = this;
		return function extendWithCommandsPatchWrapper(original) {
			return function extendWithCommandsPatch(config) {
				if (config?.BaseClass?.name !== "RedisClient") return original.apply(this, arguments);
				const origExecutor = config.executor;
				config.executor = function(command, args) {
					const redisCommandArguments = transformCommandArguments(command, args).args;
					return plugin._traceClientCommand(origExecutor, this, arguments, redisCommandArguments);
				};
				return original.apply(this, arguments);
			};
		};
	}
	_getPatchMultiCommandsExec(isPipeline) {
		const plugin = this;
		return function execPatchWrapper(original) {
			return function execPatch() {
				const execRes = original.apply(this, arguments);
				if (typeof execRes?.then !== "function") {
					plugin._diag.error("non-promise result when patching exec/execAsPipeline");
					return execRes;
				}
				return execRes.then((redisRes) => {
					const openSpans = this[OTEL_OPEN_SPANS];
					plugin._endSpansWithRedisReplies(openSpans, redisRes, isPipeline);
					return redisRes;
				}).catch((err) => {
					const openSpans = this[OTEL_OPEN_SPANS];
					if (!openSpans) plugin._diag.error("cannot find open spans to end for multi/pipeline");
					else {
						const replies = err.constructor.name === "MultiErrorReply" ? err.replies : new Array(openSpans.length).fill(err);
						plugin._endSpansWithRedisReplies(openSpans, replies, isPipeline);
					}
					return Promise.reject(err);
				});
			};
		};
	}
	_getPatchMultiCommandsAddCommand() {
		const plugin = this;
		return function addCommandWrapper(original) {
			return function addCommandPatch(args) {
				return plugin._traceClientCommand(original, this, arguments, args);
			};
		};
	}
	_getPatchClusterMultiCommandsAddCommand() {
		const plugin = this;
		return function addCommandWrapper(original) {
			return function addCommandPatch(firstKeyOrArgs, isReadonly, args) {
				const redisArgs = Array.isArray(firstKeyOrArgs) ? firstKeyOrArgs : args;
				return plugin._traceClientCommand(original, this, arguments, redisArgs);
			};
		};
	}
	_getPatchRedisClusterMulti() {
		return function multiPatchWrapper(original) {
			return function multiPatch() {
				const multiRes = original.apply(this, arguments);
				multiRes[MULTI_COMMAND_OPTIONS] = this._options;
				return multiRes;
			};
		};
	}
	_getPatchRedisClientMulti() {
		return function multiPatchWrapper(original) {
			return function multiPatch() {
				const multiRes = original.apply(this, arguments);
				multiRes[MULTI_COMMAND_OPTIONS] = this.options;
				return multiRes;
			};
		};
	}
	_getPatchRedisClientSendCommand() {
		const plugin = this;
		return function sendCommandWrapper(original) {
			return function sendCommandPatch(args) {
				return plugin._traceClientCommand(original, this, arguments, args);
			};
		};
	}
	_getPatchedClientConnect() {
		const plugin = this;
		return function connectWrapper(original) {
			return function patchedConnect() {
				const options = this.options;
				const attributes = require_utils.getClientAttributes(options);
				const span = plugin.tracer.startSpan(`${RedisInstrumentationV4_V5.COMPONENT}-connect`, {
					kind: _opentelemetry_api.SpanKind.CLIENT,
					attributes
				});
				return _opentelemetry_api.context.with(_opentelemetry_api.trace.setSpan(_opentelemetry_api.context.active(), span), () => {
					return original.apply(this);
				}).then((result) => {
					span.end();
					return result;
				}).catch((error) => {
					span.recordException(error);
					span.setStatus({
						code: _opentelemetry_api.SpanStatusCode.ERROR,
						message: error.message
					});
					span.end();
					return Promise.reject(error);
				});
			};
		};
	}
	_traceClientCommand(origFunction, origThis, origArguments, redisCommandArguments) {
		if (_opentelemetry_api.trace.getSpan(_opentelemetry_api.context.active()) === void 0 && this.getConfig().requireParentSpan) return origFunction.apply(origThis, origArguments);
		const clientOptions = origThis.options || origThis[MULTI_COMMAND_OPTIONS];
		const commandName = redisCommandArguments[0];
		const commandArgs = redisCommandArguments.slice(1);
		const dbStatementSerializer = this.getConfig().dbStatementSerializer || _opentelemetry_redis_common.defaultDbStatementSerializer;
		const attributes = require_utils.getClientAttributes(clientOptions);
		attributes[_opentelemetry_semantic_conventions.ATTR_DB_OPERATION_NAME] = commandName;
		try {
			const dbStatement = dbStatementSerializer(commandName, commandArgs);
			if (dbStatement != null) attributes[_opentelemetry_semantic_conventions.ATTR_DB_QUERY_TEXT] = dbStatement;
		} catch (e) {
			this._diag.error("dbStatementSerializer throw an exception", e, { commandName });
		}
		const span = this.tracer.startSpan(`${RedisInstrumentationV4_V5.COMPONENT}-${commandName}`, {
			kind: _opentelemetry_api.SpanKind.CLIENT,
			attributes
		});
		const res = _opentelemetry_api.context.with(_opentelemetry_api.trace.setSpan(_opentelemetry_api.context.active(), span), () => {
			return origFunction.apply(origThis, origArguments);
		});
		if (typeof res?.then === "function") res.then((redisRes) => {
			this._endSpanWithResponse(span, commandName, commandArgs, redisRes, void 0);
		}, (err) => {
			this._endSpanWithResponse(span, commandName, commandArgs, null, err);
		});
		else {
			const redisClientMultiCommand = res;
			redisClientMultiCommand[OTEL_OPEN_SPANS] = redisClientMultiCommand[OTEL_OPEN_SPANS] || [];
			redisClientMultiCommand[OTEL_OPEN_SPANS].push({
				span,
				commandName,
				commandArgs
			});
		}
		return res;
	}
	_endSpansWithRedisReplies(openSpans, replies, isPipeline = false) {
		if (!openSpans) return this._diag.error("cannot find open spans to end for redis multi/pipeline");
		if (replies.length !== openSpans.length) return this._diag.error("number of multi command spans does not match response from redis");
		const allCommands = openSpans.map((s) => s.commandName);
		const operationName = allCommands.every((cmd) => cmd === allCommands[0]) ? (isPipeline ? "PIPELINE " : "MULTI ") + allCommands[0] : isPipeline ? "PIPELINE" : "MULTI";
		for (let i = 0; i < openSpans.length; i++) {
			const { span, commandArgs } = openSpans[i];
			const currCommandRes = replies[i];
			const [res, err] = currCommandRes instanceof Error ? [null, currCommandRes] : [currCommandRes, void 0];
			span.setAttribute(_opentelemetry_semantic_conventions.ATTR_DB_OPERATION_NAME, operationName);
			this._endSpanWithResponse(span, allCommands[i], commandArgs, res, err);
		}
	}
	_endSpanWithResponse(span, commandName, commandArgs, response, error) {
		const { responseHook } = this.getConfig();
		if (!error && responseHook) try {
			responseHook(span, commandName, commandArgs, response);
		} catch (err) {
			this._diag.error("responseHook throw an exception", err);
		}
		if (error) {
			span.recordException(error);
			span.setStatus({
				code: _opentelemetry_api.SpanStatusCode.ERROR,
				message: error?.message
			});
		}
		span.end();
	}
};
exports.RedisInstrumentationV4_V5 = RedisInstrumentationV4_V5;

//# sourceMappingURL=instrumentation.cjs.map