"use strict";
const require_version = require("./version.cjs");
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
let _opentelemetry_api = require("@opentelemetry/api");
// src/instrumentation.ts
/** @knipignore */
const MODULE_NAME = "dataloader";
function extractModuleExports(module) {
	return module[Symbol.toStringTag] === "Module" ? module.default : module;
}
var DataloaderInstrumentation = class extends _opentelemetry_instrumentation.InstrumentationBase {
	constructor(config = {}) {
		super(require_version.PACKAGE_NAME, require_version.PACKAGE_VERSION, config);
	}
	init() {
		return [new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition(MODULE_NAME, [">=2.0.0 <3"], (module) => {
			const dataloader = extractModuleExports(module);
			this._patchLoad(dataloader.prototype);
			this._patchLoadMany(dataloader.prototype);
			this._patchPrime(dataloader.prototype);
			this._patchClear(dataloader.prototype);
			this._patchClearAll(dataloader.prototype);
			return this._getPatchedConstructor(dataloader);
		}, (module) => {
			const dataloader = extractModuleExports(module);
			[
				"load",
				"loadMany",
				"prime",
				"clear",
				"clearAll"
			].forEach((method) => {
				if ((0, _opentelemetry_instrumentation.isWrapped)(dataloader.prototype[method])) this._unwrap(dataloader.prototype, method);
			});
		})];
	}
	shouldCreateSpans() {
		const config = this.getConfig();
		return _opentelemetry_api.trace.getSpan(_opentelemetry_api.context.active()) !== void 0 || !config.requireParentSpan;
	}
	getSpanName(dataloader, operation) {
		const dataloaderName = dataloader.name;
		if (dataloaderName === void 0 || dataloaderName === null) return `${MODULE_NAME}.${operation}`;
		return `${MODULE_NAME}.${operation} ${dataloaderName}`;
	}
	_wrapBatchLoadFn(batchLoadFn) {
		const instrumentation = this;
		return function patchedBatchLoadFn(...args) {
			if (!instrumentation.isEnabled() || !instrumentation.shouldCreateSpans()) return batchLoadFn.call(this, ...args);
			const parent = _opentelemetry_api.context.active();
			const span = instrumentation.tracer.startSpan(instrumentation.getSpanName(this, "batch"), { links: this._batch?.spanLinks }, parent);
			return _opentelemetry_api.context.with(_opentelemetry_api.trace.setSpan(parent, span), () => {
				return batchLoadFn.apply(this, args).then((value) => {
					span.end();
					return value;
				}).catch((err) => {
					span.recordException(err);
					span.setStatus({
						code: _opentelemetry_api.SpanStatusCode.ERROR,
						message: err.message
					});
					span.end();
					throw err;
				});
			});
		};
	}
	_getPatchedConstructor(constructor) {
		const instrumentation = this;
		const prototype = constructor.prototype;
		if (!instrumentation.isEnabled()) return constructor;
		function PatchedDataloader(...args) {
			if (typeof args[0] === "function") {
				if ((0, _opentelemetry_instrumentation.isWrapped)(args[0])) instrumentation._unwrap(args, 0);
				args[0] = instrumentation._wrapBatchLoadFn(args[0]);
			}
			return constructor.apply(this, args);
		}
		PatchedDataloader.prototype = prototype;
		return PatchedDataloader;
	}
	_patchLoad(proto) {
		if ((0, _opentelemetry_instrumentation.isWrapped)(proto.load)) this._unwrap(proto, "load");
		this._wrap(proto, "load", this._getPatchedLoad.bind(this));
	}
	_getPatchedLoad(original) {
		const instrumentation = this;
		return function patchedLoad(...args) {
			if (!instrumentation.shouldCreateSpans()) return original.call(this, ...args);
			const parent = _opentelemetry_api.context.active();
			const span = instrumentation.tracer.startSpan(instrumentation.getSpanName(this, "load"), { kind: _opentelemetry_api.SpanKind.CLIENT }, parent);
			return _opentelemetry_api.context.with(_opentelemetry_api.trace.setSpan(parent, span), () => {
				const result = original.call(this, ...args).then((value) => {
					span.end();
					return value;
				}).catch((err) => {
					span.recordException(err);
					span.setStatus({
						code: _opentelemetry_api.SpanStatusCode.ERROR,
						message: err.message
					});
					span.end();
					throw err;
				});
				const loader = this;
				if (loader._batch) {
					if (!loader._batch.spanLinks) loader._batch.spanLinks = [];
					loader._batch.spanLinks.push({ context: span.spanContext() });
				}
				return result;
			});
		};
	}
	_patchLoadMany(proto) {
		if ((0, _opentelemetry_instrumentation.isWrapped)(proto.loadMany)) this._unwrap(proto, "loadMany");
		this._wrap(proto, "loadMany", this._getPatchedLoadMany.bind(this));
	}
	_getPatchedLoadMany(original) {
		const instrumentation = this;
		return function patchedLoadMany(...args) {
			if (!instrumentation.shouldCreateSpans()) return original.call(this, ...args);
			const parent = _opentelemetry_api.context.active();
			const span = instrumentation.tracer.startSpan(instrumentation.getSpanName(this, "loadMany"), { kind: _opentelemetry_api.SpanKind.CLIENT }, parent);
			return _opentelemetry_api.context.with(_opentelemetry_api.trace.setSpan(parent, span), () => {
				return original.call(this, ...args).then((value) => {
					span.end();
					return value;
				});
			});
		};
	}
	_patchPrime(proto) {
		if ((0, _opentelemetry_instrumentation.isWrapped)(proto.prime)) this._unwrap(proto, "prime");
		this._wrap(proto, "prime", this._getPatchedPrime.bind(this));
	}
	_getPatchedPrime(original) {
		const instrumentation = this;
		return function patchedPrime(...args) {
			if (!instrumentation.shouldCreateSpans()) return original.call(this, ...args);
			const parent = _opentelemetry_api.context.active();
			const span = instrumentation.tracer.startSpan(instrumentation.getSpanName(this, "prime"), { kind: _opentelemetry_api.SpanKind.CLIENT }, parent);
			const ret = _opentelemetry_api.context.with(_opentelemetry_api.trace.setSpan(parent, span), () => {
				return original.call(this, ...args);
			});
			span.end();
			return ret;
		};
	}
	_patchClear(proto) {
		if ((0, _opentelemetry_instrumentation.isWrapped)(proto.clear)) this._unwrap(proto, "clear");
		this._wrap(proto, "clear", this._getPatchedClear.bind(this));
	}
	_getPatchedClear(original) {
		const instrumentation = this;
		return function patchedClear(...args) {
			if (!instrumentation.shouldCreateSpans()) return original.call(this, ...args);
			const parent = _opentelemetry_api.context.active();
			const span = instrumentation.tracer.startSpan(instrumentation.getSpanName(this, "clear"), { kind: _opentelemetry_api.SpanKind.CLIENT }, parent);
			const ret = _opentelemetry_api.context.with(_opentelemetry_api.trace.setSpan(parent, span), () => {
				return original.call(this, ...args);
			});
			span.end();
			return ret;
		};
	}
	_patchClearAll(proto) {
		if ((0, _opentelemetry_instrumentation.isWrapped)(proto.clearAll)) this._unwrap(proto, "clearAll");
		this._wrap(proto, "clearAll", this._getPatchedClearAll.bind(this));
	}
	_getPatchedClearAll(original) {
		const instrumentation = this;
		return function patchedClearAll(...args) {
			if (!instrumentation.shouldCreateSpans()) return original.call(this, ...args);
			const parent = _opentelemetry_api.context.active();
			const span = instrumentation.tracer.startSpan(instrumentation.getSpanName(this, "clearAll"), { kind: _opentelemetry_api.SpanKind.CLIENT }, parent);
			const ret = _opentelemetry_api.context.with(_opentelemetry_api.trace.setSpan(parent, span), () => {
				return original.call(this, ...args);
			});
			span.end();
			return ret;
		};
	}
};
exports.DataloaderInstrumentation = DataloaderInstrumentation;

//# sourceMappingURL=instrumentation.cjs.map