let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_core = require("@opentelemetry/core");
const require_AlwaysOffSampler = require("./AlwaysOffSampler.cjs");
const require_AlwaysOnSampler = require("./AlwaysOnSampler.cjs");
// src/sampler/ParentBasedSampler.ts
/**
* A composite sampler that either respects the parent span's sampling decision
* or delegates to `delegateSampler` for root spans.
*/
var ParentBasedSampler = class {
	_root;
	_remoteParentSampled;
	_remoteParentNotSampled;
	_localParentSampled;
	_localParentNotSampled;
	constructor(config) {
		this._root = config.root;
		if (!this._root) {
			(0, _opentelemetry_core.globalErrorHandler)(/* @__PURE__ */ new Error("ParentBasedSampler must have a root sampler configured"));
			this._root = new require_AlwaysOnSampler.AlwaysOnSampler();
		}
		this._remoteParentSampled = config.remoteParentSampled ?? new require_AlwaysOnSampler.AlwaysOnSampler();
		this._remoteParentNotSampled = config.remoteParentNotSampled ?? new require_AlwaysOffSampler.AlwaysOffSampler();
		this._localParentSampled = config.localParentSampled ?? new require_AlwaysOnSampler.AlwaysOnSampler();
		this._localParentNotSampled = config.localParentNotSampled ?? new require_AlwaysOffSampler.AlwaysOffSampler();
	}
	shouldSample(context, traceId, spanName, spanKind, attributes, links) {
		const parentContext = _opentelemetry_api.trace.getSpanContext(context);
		if (!parentContext || !(0, _opentelemetry_api.isSpanContextValid)(parentContext)) return this._root.shouldSample(context, traceId, spanName, spanKind, attributes, links);
		if (parentContext.isRemote) {
			if (parentContext.traceFlags & _opentelemetry_api.TraceFlags.SAMPLED) return this._remoteParentSampled.shouldSample(context, traceId, spanName, spanKind, attributes, links);
			return this._remoteParentNotSampled.shouldSample(context, traceId, spanName, spanKind, attributes, links);
		}
		if (parentContext.traceFlags & _opentelemetry_api.TraceFlags.SAMPLED) return this._localParentSampled.shouldSample(context, traceId, spanName, spanKind, attributes, links);
		return this._localParentNotSampled.shouldSample(context, traceId, spanName, spanKind, attributes, links);
	}
	toString() {
		return `ParentBased{root=${this._root.toString()}, remoteParentSampled=${this._remoteParentSampled.toString()}, remoteParentNotSampled=${this._remoteParentNotSampled.toString()}, localParentSampled=${this._localParentSampled.toString()}, localParentNotSampled=${this._localParentNotSampled.toString()}}`;
	}
};
exports.ParentBasedSampler = ParentBasedSampler;

//# sourceMappingURL=ParentBasedSampler.cjs.map