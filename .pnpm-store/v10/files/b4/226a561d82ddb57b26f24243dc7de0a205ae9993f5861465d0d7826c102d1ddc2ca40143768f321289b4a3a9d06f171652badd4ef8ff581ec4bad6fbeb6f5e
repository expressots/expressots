"use strict";
const require_utils = require("./utils.cjs");
const require_version = require("./version.cjs");
const require_semconv = require("./semconv.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_core = require("@opentelemetry/core");
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
// src/mongoose.ts
/** @knipignore */
const contextCaptureFunctionsCommon = [
	"deleteOne",
	"deleteMany",
	"find",
	"findOne",
	"estimatedDocumentCount",
	"countDocuments",
	"distinct",
	"where",
	"$where",
	"findOneAndUpdate",
	"findOneAndDelete",
	"findOneAndReplace"
];
const contextCaptureFunctions6 = [
	"remove",
	"count",
	"findOneAndRemove",
	...contextCaptureFunctionsCommon
];
const contextCaptureFunctions7 = [
	"count",
	"findOneAndRemove",
	...contextCaptureFunctionsCommon
];
const contextCaptureFunctions8 = [...contextCaptureFunctionsCommon];
function getContextCaptureFunctions(moduleVersion) {
	/* istanbul ignore next */
	if (!moduleVersion) return contextCaptureFunctionsCommon;
	else if (moduleVersion.startsWith("6.") || moduleVersion.startsWith("5.")) return contextCaptureFunctions6;
	else if (moduleVersion.startsWith("7.")) return contextCaptureFunctions7;
	else return contextCaptureFunctions8;
}
function instrumentRemove(moduleVersion) {
	return moduleVersion && (moduleVersion.startsWith("5.") || moduleVersion.startsWith("6.")) || false;
}
/**
* 8.21.0 changed Document.updateOne/deleteOne so that the Query is not fully built when Query.exec() is called.
* @param moduleVersion
*/
function needsDocumentMethodPatch(moduleVersion) {
	if (!moduleVersion || !moduleVersion.startsWith("8.")) return false;
	return parseInt(moduleVersion.split(".")[1], 10) >= 21;
}
const _STORED_PARENT_SPAN = Symbol("stored-parent-span");
const _ALREADY_INSTRUMENTED = Symbol("already-instrumented");
var MongooseInstrumentation = class extends _opentelemetry_instrumentation.InstrumentationBase {
	constructor(config = {}) {
		super(require_version.PACKAGE_NAME, require_version.PACKAGE_VERSION, config);
	}
	init() {
		return new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition("mongoose", [">=5.9.7 <10"], this.patch.bind(this), this.unpatch.bind(this));
	}
	patch(module, moduleVersion) {
		const moduleExports = module[Symbol.toStringTag] === "Module" ? module.default : module;
		this._wrap(moduleExports.Model.prototype, "save", this.patchOnModelMethods("save", moduleVersion));
		moduleExports.Model.prototype.$save = moduleExports.Model.prototype.save;
		if (instrumentRemove(moduleVersion)) this._wrap(moduleExports.Model.prototype, "remove", this.patchOnModelMethods("remove", moduleVersion));
		if (needsDocumentMethodPatch(moduleVersion)) {
			this._wrap(moduleExports.Model.prototype, "updateOne", this._patchDocumentUpdateMethods("updateOne", moduleVersion));
			this._wrap(moduleExports.Model.prototype, "deleteOne", this._patchDocumentUpdateMethods("deleteOne", moduleVersion));
		}
		this._wrap(moduleExports.Query.prototype, "exec", this.patchQueryExec(moduleVersion));
		this._wrap(moduleExports.Aggregate.prototype, "exec", this.patchAggregateExec(moduleVersion));
		getContextCaptureFunctions(moduleVersion).forEach((funcName) => {
			this._wrap(moduleExports.Query.prototype, funcName, this.patchAndCaptureSpanContext(funcName));
		});
		this._wrap(moduleExports.Model, "aggregate", this.patchModelAggregate());
		this._wrap(moduleExports.Model, "insertMany", this.patchModelStatic("insertMany", moduleVersion));
		this._wrap(moduleExports.Model, "bulkWrite", this.patchModelStatic("bulkWrite", moduleVersion));
		return moduleExports;
	}
	unpatch(module, moduleVersion) {
		const moduleExports = module[Symbol.toStringTag] === "Module" ? module.default : module;
		const contextCaptureFunctions = getContextCaptureFunctions(moduleVersion);
		this._unwrap(moduleExports.Model.prototype, "save");
		moduleExports.Model.prototype.$save = moduleExports.Model.prototype.save;
		if (instrumentRemove(moduleVersion)) this._unwrap(moduleExports.Model.prototype, "remove");
		if (needsDocumentMethodPatch(moduleVersion)) {
			this._unwrap(moduleExports.Model.prototype, "updateOne");
			this._unwrap(moduleExports.Model.prototype, "deleteOne");
		}
		this._unwrap(moduleExports.Query.prototype, "exec");
		this._unwrap(moduleExports.Aggregate.prototype, "exec");
		contextCaptureFunctions.forEach((funcName) => {
			this._unwrap(moduleExports.Query.prototype, funcName);
		});
		this._unwrap(moduleExports.Model, "aggregate");
		this._unwrap(moduleExports.Model, "insertMany");
		this._unwrap(moduleExports.Model, "bulkWrite");
	}
	patchAggregateExec(moduleVersion) {
		const self = this;
		return (originalAggregate) => {
			return function exec(callback) {
				if (self.getConfig().requireParentSpan && _opentelemetry_api.trace.getSpan(_opentelemetry_api.context.active()) === void 0) return originalAggregate.apply(this, arguments);
				const parentSpan = this[_STORED_PARENT_SPAN];
				const attributes = {};
				const { dbStatementSerializer } = self.getConfig();
				if (dbStatementSerializer) {
					const statement = dbStatementSerializer("aggregate", {
						options: this.options,
						aggregatePipeline: this._pipeline
					});
					attributes[_opentelemetry_semantic_conventions.ATTR_DB_QUERY_TEXT] = statement;
				}
				const span = self._startSpan(this._model.collection, this._model?.modelName, "aggregate", attributes, parentSpan);
				return self._handleResponse(span, originalAggregate, this, arguments, callback, moduleVersion);
			};
		};
	}
	patchQueryExec(moduleVersion) {
		const self = this;
		return (originalExec) => {
			return function exec(callback) {
				if (this[_ALREADY_INSTRUMENTED]) return originalExec.apply(this, arguments);
				if (self.getConfig().requireParentSpan && _opentelemetry_api.trace.getSpan(_opentelemetry_api.context.active()) === void 0) return originalExec.apply(this, arguments);
				const parentSpan = this[_STORED_PARENT_SPAN];
				const attributes = {};
				const { dbStatementSerializer } = self.getConfig();
				if (dbStatementSerializer) {
					const statement = dbStatementSerializer(this.op, {
						condition: this.getFilter?.() ?? this._conditions,
						updates: this._update,
						options: this.getOptions?.() ?? this.options,
						fields: this._fields
					});
					attributes[_opentelemetry_semantic_conventions.ATTR_DB_QUERY_TEXT] = statement;
				}
				const span = self._startSpan(this.mongooseCollection, this.model.modelName, this.op, attributes, parentSpan);
				return self._handleResponse(span, originalExec, this, arguments, callback, moduleVersion);
			};
		};
	}
	patchOnModelMethods(op, moduleVersion) {
		const self = this;
		return (originalOnModelFunction) => {
			return function method(options, callback) {
				if (self.getConfig().requireParentSpan && _opentelemetry_api.trace.getSpan(_opentelemetry_api.context.active()) === void 0) return originalOnModelFunction.apply(this, arguments);
				const serializePayload = { document: this };
				if (options && !(options instanceof Function)) serializePayload.options = options;
				const attributes = {};
				const { dbStatementSerializer } = self.getConfig();
				if (dbStatementSerializer) {
					const statement = dbStatementSerializer(op, serializePayload);
					attributes[_opentelemetry_semantic_conventions.ATTR_DB_QUERY_TEXT] = statement;
				}
				const span = self._startSpan(this.constructor.collection, this.constructor.modelName, op, attributes);
				if (options instanceof Function) {
					callback = options;
					options = void 0;
				}
				return self._handleResponse(span, originalOnModelFunction, this, arguments, callback, moduleVersion);
			};
		};
	}
	_patchDocumentUpdateMethods(op, moduleVersion) {
		const self = this;
		return (originalMethod) => {
			return function method(update, options, callback) {
				if (self.getConfig().requireParentSpan && _opentelemetry_api.trace.getSpan(_opentelemetry_api.context.active()) === void 0) return originalMethod.apply(this, arguments);
				let actualCallback = callback;
				let actualUpdate = update;
				let actualOptions = options;
				if (typeof update === "function") {
					actualCallback = update;
					actualUpdate = void 0;
					actualOptions = void 0;
				} else if (typeof options === "function") {
					actualCallback = options;
					actualOptions = void 0;
				}
				const attributes = {};
				const dbStatementSerializer = self.getConfig().dbStatementSerializer;
				if (dbStatementSerializer) {
					const statement = dbStatementSerializer(op, {
						condition: { _id: this._id },
						updates: actualUpdate,
						options: actualOptions
					});
					attributes[_opentelemetry_semantic_conventions.ATTR_DB_QUERY_TEXT] = statement;
				}
				const span = self._startSpan(this.constructor.collection, this.constructor.modelName, op, attributes);
				const result = self._handleResponse(span, originalMethod, this, arguments, actualCallback, moduleVersion);
				if (result && typeof result === "object") result[_ALREADY_INSTRUMENTED] = true;
				return result;
			};
		};
	}
	patchModelStatic(op, moduleVersion) {
		const self = this;
		return (original) => {
			return function patchedStatic(docsOrOps, options, callback) {
				if (self.getConfig().requireParentSpan && _opentelemetry_api.trace.getSpan(_opentelemetry_api.context.active()) === void 0) return original.apply(this, arguments);
				if (typeof options === "function") {
					callback = options;
					options = void 0;
				}
				const serializePayload = {};
				switch (op) {
					case "insertMany":
						serializePayload.documents = docsOrOps;
						break;
					case "bulkWrite":
						serializePayload.operations = docsOrOps;
						break;
					default: serializePayload.document = docsOrOps;
				}
				if (options !== void 0) serializePayload.options = options;
				const attributes = {};
				const { dbStatementSerializer } = self.getConfig();
				if (dbStatementSerializer) {
					const statement = dbStatementSerializer(op, serializePayload);
					attributes[_opentelemetry_semantic_conventions.ATTR_DB_QUERY_TEXT] = statement;
				}
				const span = self._startSpan(this.collection, this.modelName, op, attributes);
				return self._handleResponse(span, original, this, arguments, callback, moduleVersion);
			};
		};
	}
	patchModelAggregate() {
		const self = this;
		return (original) => {
			return function captureSpanContext() {
				const currentSpan = _opentelemetry_api.trace.getSpan(_opentelemetry_api.context.active());
				const aggregate = self._callOriginalFunction(() => original.apply(this, arguments));
				if (aggregate) aggregate[_STORED_PARENT_SPAN] = currentSpan;
				return aggregate;
			};
		};
	}
	patchAndCaptureSpanContext(funcName) {
		const self = this;
		return (original) => {
			return function captureSpanContext() {
				this[_STORED_PARENT_SPAN] = _opentelemetry_api.trace.getSpan(_opentelemetry_api.context.active());
				return self._callOriginalFunction(() => original.apply(this, arguments));
			};
		};
	}
	_startSpan(collection, modelName, operation, attributes, parentSpan) {
		const finalAttributes = {
			...attributes,
			...require_utils.getAttributesFromCollection(collection)
		};
		finalAttributes[_opentelemetry_semantic_conventions.ATTR_DB_OPERATION_NAME] = operation;
		finalAttributes[_opentelemetry_semantic_conventions.ATTR_DB_SYSTEM_NAME] = require_semconv.DB_SYSTEM_NAME_VALUE_MONGODB;
		const spanName = `${operation} ${collection.name}`;
		return this.tracer.startSpan(spanName, {
			kind: _opentelemetry_api.SpanKind.CLIENT,
			attributes: finalAttributes
		}, parentSpan ? _opentelemetry_api.trace.setSpan(_opentelemetry_api.context.active(), parentSpan) : void 0);
	}
	_handleResponse(span, exec, originalThis, args, callback, moduleVersion = void 0) {
		const self = this;
		if (callback instanceof Function) return self._callOriginalFunction(() => require_utils.handleCallbackResponse(callback, exec, originalThis, span, args, self.getConfig().responseHook, moduleVersion));
		else {
			const response = self._callOriginalFunction(() => exec.apply(originalThis, args));
			return require_utils.handlePromiseResponse(response, span, self.getConfig().responseHook, moduleVersion);
		}
	}
	_callOriginalFunction(originalFunction) {
		if (this.getConfig().suppressInternalInstrumentation) return _opentelemetry_api.context.with((0, _opentelemetry_core.suppressTracing)(_opentelemetry_api.context.active()), originalFunction);
		else return originalFunction();
	}
};
exports.MongooseInstrumentation = MongooseInstrumentation;
exports._ALREADY_INSTRUMENTED = _ALREADY_INSTRUMENTED;
exports._STORED_PARENT_SPAN = _STORED_PARENT_SPAN;

//# sourceMappingURL=mongoose.cjs.map