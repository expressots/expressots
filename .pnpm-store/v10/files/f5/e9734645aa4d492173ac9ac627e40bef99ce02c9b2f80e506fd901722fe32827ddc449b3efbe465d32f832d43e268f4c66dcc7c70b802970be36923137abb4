"use strict";
const require_runtime = require("./_virtual/_rolldown/runtime.cjs");
const require_semconv = require("./semconv.cjs");
const require_utils = require("./utils.cjs");
const require_version = require("./version.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
_opentelemetry_api = require_runtime.__toESM(_opentelemetry_api);
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
// src/instrumentation.ts
/** @knipignore */
var MemcachedInstrumentation = class MemcachedInstrumentation extends _opentelemetry_instrumentation.InstrumentationBase {
	static COMPONENT = "memcached";
	static DEFAULT_CONFIG = { enhancedDatabaseReporting: false };
	constructor(config = {}) {
		super(require_version.PACKAGE_NAME, require_version.PACKAGE_VERSION, {
			...MemcachedInstrumentation.DEFAULT_CONFIG,
			...config
		});
	}
	setConfig(config = {}) {
		super.setConfig({
			...MemcachedInstrumentation.DEFAULT_CONFIG,
			...config
		});
	}
	init() {
		return [new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition("memcached", [">=2.2.0 <3"], (moduleExports, moduleVersion) => {
			this.ensureWrapped(moduleExports.prototype, "command", this.wrapCommand.bind(this, moduleVersion));
			return moduleExports;
		}, (moduleExports) => {
			if (moduleExports === void 0) return;
			this._unwrap(moduleExports.prototype, "command");
		})];
	}
	wrapCommand(moduleVersion, original) {
		const instrumentation = this;
		return function(queryCompiler, server) {
			if (typeof queryCompiler !== "function") return original.apply(this, arguments);
			const attributes = { "memcached.version": moduleVersion };
			attributes[_opentelemetry_semantic_conventions.ATTR_DB_SYSTEM_NAME] = require_semconv.DB_SYSTEM_NAME_VALUE_MEMCACHED;
			const span = instrumentation.tracer.startSpan("unknown memcached command", {
				kind: _opentelemetry_api.SpanKind.CLIENT,
				attributes
			});
			const parentContext = _opentelemetry_api.context.active();
			const context = _opentelemetry_api.trace.setSpan(parentContext, span);
			return _opentelemetry_api.context.with(context, original, this, instrumentation.wrapQueryCompiler.call(instrumentation, queryCompiler, this, server, parentContext, span), server);
		};
	}
	wrapQueryCompiler(original, client, server, callbackContext, span) {
		const instrumentation = this;
		return function() {
			const query = original.apply(this, arguments);
			const callback = query.callback;
			span.updateName(`memcached ${query.type}`);
			const attributes = {
				"db.memcached.key": query.key,
				"db.memcached.lifetime": query.lifetime,
				...require_utils.getPeerAttributes(client, server, query)
			};
			attributes[_opentelemetry_semantic_conventions.ATTR_DB_OPERATION_NAME] = query.type;
			if (instrumentation.getConfig().enhancedDatabaseReporting) attributes[_opentelemetry_semantic_conventions.ATTR_DB_QUERY_TEXT] = query.command;
			span.setAttributes(attributes);
			query.callback = _opentelemetry_api.context.bind(callbackContext, function(err) {
				if (err) {
					span.recordException(err);
					span.setStatus({
						code: _opentelemetry_api.SpanStatusCode.ERROR,
						message: err.message
					});
				}
				span.end();
				if (typeof callback === "function") return callback.apply(this, arguments);
			});
			return query;
		};
	}
	ensureWrapped(obj, methodName, wrapper) {
		if ((0, _opentelemetry_instrumentation.isWrapped)(obj[methodName])) this._unwrap(obj, methodName);
		this._wrap(obj, methodName, wrapper);
	}
};
exports.MemcachedInstrumentation = MemcachedInstrumentation;

//# sourceMappingURL=instrumentation.cjs.map