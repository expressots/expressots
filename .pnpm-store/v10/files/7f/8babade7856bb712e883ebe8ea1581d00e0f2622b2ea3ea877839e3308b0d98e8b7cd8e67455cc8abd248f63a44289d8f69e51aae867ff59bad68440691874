"use strict";
const require_symbols = require("./symbols.cjs");
const require_internal_types = require("./internal-types.cjs");
const require_utils = require("./utils.cjs");
const require_version = require("./version.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
// src/instrumentation.ts
/** @knipignore */
const DEFAULT_CONFIG = {
	mergeItems: false,
	depth: -1,
	allowValues: false,
	ignoreResolveSpans: false
};
const supportedVersions = [">=14.0.0 <17"];
var GraphQLInstrumentation = class extends _opentelemetry_instrumentation.InstrumentationBase {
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
		const module = new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition("graphql", supportedVersions);
		module.files.push(this._addPatchingExecute());
		module.files.push(this._addPatchingParser());
		module.files.push(this._addPatchingValidate());
		return module;
	}
	_addPatchingExecute() {
		return new _opentelemetry_instrumentation.InstrumentationNodeModuleFile("graphql/execution/execute.js", supportedVersions, (moduleExports) => {
			if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports.execute)) this._unwrap(moduleExports, "execute");
			this._wrap(moduleExports, "execute", this._patchExecute(moduleExports.defaultFieldResolver));
			return moduleExports;
		}, (moduleExports) => {
			if (moduleExports) this._unwrap(moduleExports, "execute");
		});
	}
	_addPatchingParser() {
		return new _opentelemetry_instrumentation.InstrumentationNodeModuleFile("graphql/language/parser.js", supportedVersions, (moduleExports) => {
			if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports.parse)) this._unwrap(moduleExports, "parse");
			this._wrap(moduleExports, "parse", this._patchParse());
			return moduleExports;
		}, (moduleExports) => {
			if (moduleExports) this._unwrap(moduleExports, "parse");
		});
	}
	_addPatchingValidate() {
		return new _opentelemetry_instrumentation.InstrumentationNodeModuleFile("graphql/validation/validate.js", supportedVersions, (moduleExports) => {
			if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports.validate)) this._unwrap(moduleExports, "validate");
			this._wrap(moduleExports, "validate", this._patchValidate());
			return moduleExports;
		}, (moduleExports) => {
			if (moduleExports) this._unwrap(moduleExports, "validate");
		});
	}
	_patchExecute(defaultFieldResolved) {
		const instrumentation = this;
		return function execute(original) {
			return function patchExecute() {
				let processedArgs;
				if (arguments.length >= 2) {
					const args = arguments;
					processedArgs = instrumentation._wrapExecuteArgs(args[0], args[1], args[2], args[3], args[4], args[5], args[6], args[7], defaultFieldResolved);
				} else {
					const args = arguments[0];
					processedArgs = instrumentation._wrapExecuteArgs(args.schema, args.document, args.rootValue, args.contextValue, args.variableValues, args.operationName, args.fieldResolver, args.typeResolver, defaultFieldResolved);
				}
				const operation = require_utils.getOperation(processedArgs.document, processedArgs.operationName);
				const span = instrumentation._createExecuteSpan(operation, processedArgs);
				processedArgs.contextValue[require_symbols.OTEL_GRAPHQL_DATA_SYMBOL] = {
					source: processedArgs.document ? processedArgs.document || processedArgs.document[require_symbols.OTEL_GRAPHQL_DATA_SYMBOL] : void 0,
					span,
					fields: {}
				};
				return _opentelemetry_api.context.with(_opentelemetry_api.trace.setSpan(_opentelemetry_api.context.active(), span), () => {
					return (0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => {
						return original.apply(this, [processedArgs]);
					}, (err, result) => {
						instrumentation._handleExecutionResult(span, err, result);
					});
				});
			};
		};
	}
	_handleExecutionResult(span, err, result) {
		const config = this.getConfig();
		if (result === void 0 || err) {
			require_utils.endSpan(span, err);
			return;
		}
		if (require_utils.isPromise(result)) result.then((resultData) => {
			if (typeof config.responseHook !== "function") {
				require_utils.endSpan(span);
				return;
			}
			this._executeResponseHook(span, resultData);
		}, (error) => {
			require_utils.endSpan(span, error);
		});
		else {
			if (typeof config.responseHook !== "function") {
				require_utils.endSpan(span);
				return;
			}
			this._executeResponseHook(span, result);
		}
	}
	_executeResponseHook(span, result) {
		const { responseHook } = this.getConfig();
		if (!responseHook) return;
		(0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => {
			responseHook(span, result);
		}, (err) => {
			if (err) this._diag.error("Error running response hook", err);
			require_utils.endSpan(span, void 0);
		}, true);
	}
	_patchParse() {
		const instrumentation = this;
		return function parse(original) {
			return function patchParse(source, options) {
				return instrumentation._parse(this, original, source, options);
			};
		};
	}
	_patchValidate() {
		const instrumentation = this;
		return function validate(original) {
			return function patchValidate(schema, documentAST, rules, options, typeInfo) {
				return instrumentation._validate(this, original, schema, documentAST, rules, typeInfo, options);
			};
		};
	}
	_parse(obj, original, source, options) {
		const config = this.getConfig();
		const span = this.tracer.startSpan("graphql.parse");
		return _opentelemetry_api.context.with(_opentelemetry_api.trace.setSpan(_opentelemetry_api.context.active(), span), () => {
			return (0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => {
				return original.call(obj, source, options);
			}, (err, result) => {
				if (result) {
					if (!require_utils.getOperation(result)) span.updateName("graphql.parseSchema");
					else if (result.loc) require_utils.addSpanSource(span, result.loc, config.allowValues);
				}
				require_utils.endSpan(span, err);
			});
		});
	}
	_validate(obj, original, schema, documentAST, rules, typeInfo, options) {
		const span = this.tracer.startSpan("graphql.validate", {});
		return _opentelemetry_api.context.with(_opentelemetry_api.trace.setSpan(_opentelemetry_api.context.active(), span), () => {
			return (0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => {
				return original.call(obj, schema, documentAST, rules, options, typeInfo);
			}, (err, errors) => {
				if (!documentAST.loc) span.updateName("graphql.validateSchema");
				if (errors && errors.length) span.recordException({
					name: "graphql.validation.error",
					message: JSON.stringify(errors)
				});
				require_utils.endSpan(span, err);
			});
		});
	}
	_createExecuteSpan(operation, processedArgs) {
		const config = this.getConfig();
		const span = this.tracer.startSpan("graphql.execute", {});
		if (operation) {
			const { operation: operationType, name: nameNode } = operation;
			span.setAttribute("graphql.operation.type", operationType);
			const operationName = nameNode?.value;
			if (operationName) {
				span.setAttribute("graphql.operation.name", operationName);
				span.updateName(`${operationType} ${operationName}`);
			} else span.updateName(operationType);
		} else {
			let operationName = " ";
			if (processedArgs.operationName) operationName = ` "${processedArgs.operationName}" `;
			operationName = require_internal_types.OPERATION_NOT_SUPPORTED.replace("$operationName$", operationName);
			span.setAttribute("graphql.operation.name", operationName);
		}
		if (processedArgs.document?.loc) require_utils.addSpanSource(span, processedArgs.document.loc, config.allowValues);
		if (processedArgs.variableValues && config.allowValues) require_utils.addInputVariableAttributes(span, processedArgs.variableValues);
		return span;
	}
	_wrapExecuteArgs(schema, document, rootValue, contextValue, variableValues, operationName, fieldResolver, typeResolver, defaultFieldResolved) {
		if (!contextValue) contextValue = {};
		if (contextValue[require_symbols.OTEL_GRAPHQL_DATA_SYMBOL] || this.getConfig().ignoreResolveSpans) return {
			schema,
			document,
			rootValue,
			contextValue,
			variableValues,
			operationName,
			fieldResolver,
			typeResolver
		};
		const isUsingDefaultResolver = fieldResolver == null;
		const fieldResolverForExecute = fieldResolver ?? defaultFieldResolved;
		fieldResolver = require_utils.wrapFieldResolver(this.tracer, () => this.getConfig(), fieldResolverForExecute, isUsingDefaultResolver);
		if (schema) {
			require_utils.wrapFields(schema.getQueryType(), this.tracer, () => this.getConfig());
			require_utils.wrapFields(schema.getMutationType(), this.tracer, () => this.getConfig());
		}
		return {
			schema,
			document,
			rootValue,
			contextValue,
			variableValues,
			operationName,
			fieldResolver,
			typeResolver
		};
	}
};
exports.GraphQLInstrumentation = GraphQLInstrumentation;

//# sourceMappingURL=instrumentation.cjs.map