"use strict";
const require_runtime = require("./_virtual/_rolldown/runtime.cjs");
const require_version = require("./version.cjs");
const require_constants = require("./constants.cjs");
const require_utils = require("./utils.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
_opentelemetry_api = require_runtime.__toESM(_opentelemetry_api);
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
// src/instrumentation.ts
/** @knipignore */
const contextSymbol = Symbol("opentelemetry.instrumentation-knex.context");
const DEFAULT_CONFIG = {
	maxQueryLength: 1022,
	requireParentSpan: false
};
var KnexInstrumentation = class extends _opentelemetry_instrumentation.InstrumentationBase {
	constructor(config = {}) {
		super(require_version.PACKAGE_NAME, require_version.PACKAGE_VERSION, {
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
		const module = new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition(require_constants.MODULE_NAME, require_constants.SUPPORTED_VERSIONS);
		module.files.push(this.getClientNodeModuleFileInstrumentation("src"), this.getClientNodeModuleFileInstrumentation("lib"), this.getRunnerNodeModuleFileInstrumentation("src"), this.getRunnerNodeModuleFileInstrumentation("lib"), this.getRunnerNodeModuleFileInstrumentation("lib/execution"));
		return module;
	}
	getRunnerNodeModuleFileInstrumentation(basePath) {
		return new _opentelemetry_instrumentation.InstrumentationNodeModuleFile(`knex/${basePath}/runner.js`, require_constants.SUPPORTED_VERSIONS, (Runner, moduleVersion) => {
			this.ensureWrapped(Runner.prototype, "query", this.createQueryWrapper(moduleVersion));
			return Runner;
		}, (Runner, moduleVersion) => {
			this._unwrap(Runner.prototype, "query");
			return Runner;
		});
	}
	getClientNodeModuleFileInstrumentation(basePath) {
		return new _opentelemetry_instrumentation.InstrumentationNodeModuleFile(`knex/${basePath}/client.js`, require_constants.SUPPORTED_VERSIONS, (Client) => {
			this.ensureWrapped(Client.prototype, "queryBuilder", this.storeContext.bind(this));
			this.ensureWrapped(Client.prototype, "schemaBuilder", this.storeContext.bind(this));
			this.ensureWrapped(Client.prototype, "raw", this.storeContext.bind(this));
			return Client;
		}, (Client) => {
			this._unwrap(Client.prototype, "queryBuilder");
			this._unwrap(Client.prototype, "schemaBuilder");
			this._unwrap(Client.prototype, "raw");
			return Client;
		});
	}
	createQueryWrapper(moduleVersion) {
		const instrumentation = this;
		return function wrapQuery(original) {
			return function wrapped_logging_method(query) {
				const table = require_utils.extractTableName(this.builder);
				const operation = query?.method;
				const connectionSettings = this.client.connectionSettings;
				const connectionString = connectionSettings?.connectionString;
				const name = connectionSettings?.filename || connectionSettings?.database || require_utils.extractDatabaseFromConnectionString(connectionString);
				const system = require_utils.mapSystem(this.client.driverName);
				const host = connectionSettings?.host ?? require_utils.extractHostFromConnectionString(connectionString);
				const port = connectionSettings?.port ?? require_utils.extractPortFromConnectionString(connectionString);
				const server = host ? port ? `${host}:${port}` : String(host) : void 0;
				const { maxQueryLength } = instrumentation.getConfig();
				const attributes = { "knex.version": moduleVersion };
				Object.assign(attributes, {
					[_opentelemetry_semantic_conventions.ATTR_DB_SYSTEM_NAME]: system,
					[_opentelemetry_semantic_conventions.ATTR_DB_COLLECTION_NAME]: table,
					[_opentelemetry_semantic_conventions.ATTR_DB_OPERATION_NAME]: operation,
					[_opentelemetry_semantic_conventions.ATTR_DB_NAMESPACE]: name,
					[_opentelemetry_semantic_conventions.ATTR_SERVER_ADDRESS]: host,
					[_opentelemetry_semantic_conventions.ATTR_SERVER_PORT]: port
				});
				if (maxQueryLength) {
					const queryText = require_utils.limitLength(query?.sql, maxQueryLength);
					attributes[_opentelemetry_semantic_conventions.ATTR_DB_QUERY_TEXT] = queryText;
				}
				const parentContext = this.builder[contextSymbol] || _opentelemetry_api.context.active();
				const parentSpan = _opentelemetry_api.trace.getSpan(parentContext);
				const hasActiveParent = parentSpan && _opentelemetry_api.trace.isSpanContextValid(parentSpan.spanContext());
				if (instrumentation._config.requireParentSpan && !hasActiveParent) return original.bind(this)(...arguments);
				const span = instrumentation.tracer.startSpan(require_utils.getName(name, operation, table, system, server), {
					kind: _opentelemetry_api.SpanKind.CLIENT,
					attributes
				}, parentContext);
				const spanContext = _opentelemetry_api.trace.setSpan(_opentelemetry_api.context.active(), span);
				return _opentelemetry_api.context.with(spanContext, original, this, ...arguments).then((result) => {
					span.end();
					return result;
				}).catch((err) => {
					const fullQuery = require_utils.getFormatter(this)(query.sql, query.bindings || []);
					const message = err.message.replace(fullQuery + " - ", "");
					const exc = require_utils.otelExceptionFromKnexError(err, message);
					span.recordException(exc);
					span.setStatus({
						code: _opentelemetry_api.SpanStatusCode.ERROR,
						message
					});
					span.end();
					throw err;
				});
			};
		};
	}
	storeContext(original) {
		return function wrapped_logging_method() {
			const builder = original.apply(this, arguments);
			Object.defineProperty(builder, contextSymbol, { value: _opentelemetry_api.context.active() });
			return builder;
		};
	}
	ensureWrapped(obj, methodName, wrapper) {
		if ((0, _opentelemetry_instrumentation.isWrapped)(obj[methodName])) this._unwrap(obj, methodName);
		this._wrap(obj, methodName, wrapper);
	}
};
exports.KnexInstrumentation = KnexInstrumentation;

//# sourceMappingURL=instrumentation.cjs.map