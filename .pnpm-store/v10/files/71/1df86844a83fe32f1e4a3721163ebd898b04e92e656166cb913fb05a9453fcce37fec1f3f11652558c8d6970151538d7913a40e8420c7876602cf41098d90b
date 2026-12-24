import { PACKAGE_NAME, PACKAGE_VERSION } from "./version.mjs";
import { MODULE_NAME, SUPPORTED_VERSIONS } from "./constants.mjs";
import { extractDatabaseFromConnectionString, extractHostFromConnectionString, extractPortFromConnectionString, extractTableName, getFormatter, getName, limitLength, mapSystem, otelExceptionFromKnexError } from "./utils.mjs";
import * as api from "@opentelemetry/api";
import { InstrumentationBase, InstrumentationNodeModuleDefinition, InstrumentationNodeModuleFile, isWrapped } from "@opentelemetry/instrumentation";
import { ATTR_DB_COLLECTION_NAME, ATTR_DB_NAMESPACE, ATTR_DB_OPERATION_NAME, ATTR_DB_QUERY_TEXT, ATTR_DB_SYSTEM_NAME, ATTR_SERVER_ADDRESS, ATTR_SERVER_PORT } from "@opentelemetry/semantic-conventions";
// src/instrumentation.ts
/** @knipignore */
const contextSymbol = Symbol("opentelemetry.instrumentation-knex.context");
const DEFAULT_CONFIG = {
	maxQueryLength: 1022,
	requireParentSpan: false
};
var KnexInstrumentation = class extends InstrumentationBase {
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
		const module = new InstrumentationNodeModuleDefinition(MODULE_NAME, SUPPORTED_VERSIONS);
		module.files.push(this.getClientNodeModuleFileInstrumentation("src"), this.getClientNodeModuleFileInstrumentation("lib"), this.getRunnerNodeModuleFileInstrumentation("src"), this.getRunnerNodeModuleFileInstrumentation("lib"), this.getRunnerNodeModuleFileInstrumentation("lib/execution"));
		return module;
	}
	getRunnerNodeModuleFileInstrumentation(basePath) {
		return new InstrumentationNodeModuleFile(`knex/${basePath}/runner.js`, SUPPORTED_VERSIONS, (Runner, moduleVersion) => {
			this.ensureWrapped(Runner.prototype, "query", this.createQueryWrapper(moduleVersion));
			return Runner;
		}, (Runner, moduleVersion) => {
			this._unwrap(Runner.prototype, "query");
			return Runner;
		});
	}
	getClientNodeModuleFileInstrumentation(basePath) {
		return new InstrumentationNodeModuleFile(`knex/${basePath}/client.js`, SUPPORTED_VERSIONS, (Client) => {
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
				const table = extractTableName(this.builder);
				const operation = query?.method;
				const connectionSettings = this.client.connectionSettings;
				const connectionString = connectionSettings?.connectionString;
				const name = connectionSettings?.filename || connectionSettings?.database || extractDatabaseFromConnectionString(connectionString);
				const system = mapSystem(this.client.driverName);
				const host = connectionSettings?.host ?? extractHostFromConnectionString(connectionString);
				const port = connectionSettings?.port ?? extractPortFromConnectionString(connectionString);
				const server = host ? port ? `${host}:${port}` : String(host) : void 0;
				const { maxQueryLength } = instrumentation.getConfig();
				const attributes = { "knex.version": moduleVersion };
				Object.assign(attributes, {
					[ATTR_DB_SYSTEM_NAME]: system,
					[ATTR_DB_COLLECTION_NAME]: table,
					[ATTR_DB_OPERATION_NAME]: operation,
					[ATTR_DB_NAMESPACE]: name,
					[ATTR_SERVER_ADDRESS]: host,
					[ATTR_SERVER_PORT]: port
				});
				if (maxQueryLength) {
					const queryText = limitLength(query?.sql, maxQueryLength);
					attributes[ATTR_DB_QUERY_TEXT] = queryText;
				}
				const parentContext = this.builder[contextSymbol] || api.context.active();
				const parentSpan = api.trace.getSpan(parentContext);
				const hasActiveParent = parentSpan && api.trace.isSpanContextValid(parentSpan.spanContext());
				if (instrumentation._config.requireParentSpan && !hasActiveParent) return original.bind(this)(...arguments);
				const span = instrumentation.tracer.startSpan(getName(name, operation, table, system, server), {
					kind: api.SpanKind.CLIENT,
					attributes
				}, parentContext);
				const spanContext = api.trace.setSpan(api.context.active(), span);
				return api.context.with(spanContext, original, this, ...arguments).then((result) => {
					span.end();
					return result;
				}).catch((err) => {
					const fullQuery = getFormatter(this)(query.sql, query.bindings || []);
					const message = err.message.replace(fullQuery + " - ", "");
					const exc = otelExceptionFromKnexError(err, message);
					span.recordException(exc);
					span.setStatus({
						code: api.SpanStatusCode.ERROR,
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
			Object.defineProperty(builder, contextSymbol, { value: api.context.active() });
			return builder;
		};
	}
	ensureWrapped(obj, methodName, wrapper) {
		if (isWrapped(obj[methodName])) this._unwrap(obj, methodName);
		this._wrap(obj, methodName, wrapper);
	}
};
export { KnexInstrumentation };

//# sourceMappingURL=instrumentation.mjs.map