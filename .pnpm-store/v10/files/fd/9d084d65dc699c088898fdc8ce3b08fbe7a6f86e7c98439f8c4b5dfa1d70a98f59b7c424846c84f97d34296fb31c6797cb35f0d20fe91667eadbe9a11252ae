import { DB_SYSTEM_NAME_VALUE_MEMCACHED } from "./semconv.mjs";
import { getPeerAttributes } from "./utils.mjs";
import { PACKAGE_NAME, PACKAGE_VERSION } from "./version.mjs";
import * as api from "@opentelemetry/api";
import { InstrumentationBase, InstrumentationNodeModuleDefinition, isWrapped } from "@opentelemetry/instrumentation";
import { ATTR_DB_OPERATION_NAME, ATTR_DB_QUERY_TEXT, ATTR_DB_SYSTEM_NAME } from "@opentelemetry/semantic-conventions";
// src/instrumentation.ts
/** @knipignore */
var MemcachedInstrumentation = class MemcachedInstrumentation extends InstrumentationBase {
	static COMPONENT = "memcached";
	static DEFAULT_CONFIG = { enhancedDatabaseReporting: false };
	constructor(config = {}) {
		super(PACKAGE_NAME, PACKAGE_VERSION, {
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
		return [new InstrumentationNodeModuleDefinition("memcached", [">=2.2.0 <3"], (moduleExports, moduleVersion) => {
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
			attributes[ATTR_DB_SYSTEM_NAME] = DB_SYSTEM_NAME_VALUE_MEMCACHED;
			const span = instrumentation.tracer.startSpan("unknown memcached command", {
				kind: api.SpanKind.CLIENT,
				attributes
			});
			const parentContext = api.context.active();
			const context = api.trace.setSpan(parentContext, span);
			return api.context.with(context, original, this, instrumentation.wrapQueryCompiler.call(instrumentation, queryCompiler, this, server, parentContext, span), server);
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
				...getPeerAttributes(client, server, query)
			};
			attributes[ATTR_DB_OPERATION_NAME] = query.type;
			if (instrumentation.getConfig().enhancedDatabaseReporting) attributes[ATTR_DB_QUERY_TEXT] = query.command;
			span.setAttributes(attributes);
			query.callback = api.context.bind(callbackContext, function(err) {
				if (err) {
					span.recordException(err);
					span.setStatus({
						code: api.SpanStatusCode.ERROR,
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
		if (isWrapped(obj[methodName])) this._unwrap(obj, methodName);
		this._wrap(obj, methodName, wrapper);
	}
};
export { MemcachedInstrumentation };

//# sourceMappingURL=instrumentation.mjs.map