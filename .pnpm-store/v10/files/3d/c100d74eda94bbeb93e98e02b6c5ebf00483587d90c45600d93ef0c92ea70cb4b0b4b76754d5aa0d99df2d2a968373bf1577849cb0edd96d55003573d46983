let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_resources = require("@opentelemetry/resources");
const require_Tracer = require("./Tracer.cjs");
const require_MultiSpanProcessor = require("./MultiSpanProcessor.cjs");
const require_ParentBasedSampler = require("./sampler/ParentBasedSampler.cjs");
const require_AlwaysOnSampler = require("./sampler/AlwaysOnSampler.cjs");
let _platform = require("#platform");
const require_inspect = require("./inspect.cjs");
// src/TracerProvider.ts
/**
* This class represents a basic tracer provider which platform libraries can extend
*/
var TracerProvider = class {
	_resource;
	_activeSpanProcessor;
	_tracerOptions;
	_tracers = /* @__PURE__ */ new Map();
	constructor(options = {}) {
		this._resource = options.resource ?? (0, _opentelemetry_resources.defaultResource)();
		const spanProcessors = options.spanProcessors ?? [];
		this._activeSpanProcessor = new require_MultiSpanProcessor.MultiSpanProcessor(spanProcessors);
		this._tracerOptions = {
			tracerConfigurator: options.tracerConfigurator,
			resource: this._resource,
			sampler: options.sampler ?? new require_ParentBasedSampler.ParentBasedSampler({ root: new require_AlwaysOnSampler.AlwaysOnSampler() }),
			spanLimits: {
				attributeCountLimit: options.spanLimits?.attributeCountLimit ?? 128,
				attributeValueLengthLimit: options.spanLimits?.attributeValueLengthLimit ?? 1e400,
				eventCountLimit: options.spanLimits?.eventCountLimit ?? 128,
				linkCountLimit: options.spanLimits?.linkCountLimit ?? 128,
				attributePerEventCountLimit: options.spanLimits?.attributePerEventCountLimit ?? 128,
				attributePerLinkCountLimit: options.spanLimits?.attributePerLinkCountLimit ?? 128
			},
			idGenerator: options.idGenerator || new _platform.RandomIdGenerator(),
			spanProcessor: this._activeSpanProcessor,
			meterProvider: options.meterProvider ?? { getMeter() {
				return (0, _opentelemetry_api.createNoopMeter)();
			} }
		};
	}
	getTracer(name, version, options) {
		const key = `${name}@${version || ""}:${options?.schemaUrl || ""}`;
		if (!this._tracers.has(key)) this._tracers.set(key, new require_Tracer.Tracer({
			name,
			version,
			schemaUrl: options?.schemaUrl
		}, this._tracerOptions));
		return this._tracers.get(key);
	}
	forceFlush(options) {
		const timeout = options?.timeoutMillis ?? 3e4;
		const promises = this._activeSpanProcessor["_spanProcessors"].map((spanProcessor) => {
			return new Promise((resolve) => {
				let state;
				const timeoutInterval = setTimeout(() => {
					resolve(/* @__PURE__ */ new Error(`Span processor did not completed within timeout period of ${timeout} ms`));
					state = 1;
				}, timeout);
				spanProcessor.forceFlush().then(() => {
					clearTimeout(timeoutInterval);
					if (state !== 1) {
						state = 0;
						resolve(state);
					}
				}).catch((error) => {
					clearTimeout(timeoutInterval);
					state = 2;
					resolve(error);
				});
			});
		});
		return new Promise((resolve, reject) => {
			Promise.all(promises).then((results) => {
				const errors = results.filter((result) => result !== 0);
				if (errors.length > 0) reject(errors);
				else resolve();
			}).catch((error) => reject([error]));
		});
	}
	shutdown() {
		return this._activeSpanProcessor.shutdown();
	}
	[require_inspect.inspectCustom](depth, options, inspect) {
		const processors = this._activeSpanProcessor["_spanProcessors"];
		const payload = {
			resource: { attributes: require_inspect.settledResourceAttributes(this._resource) },
			tracers: Array.from(this._tracers.keys()),
			spanProcessors: processors.map((p) => p.constructor?.name ?? "SpanProcessor")
		};
		return require_inspect.formatInspect("TracerProvider", payload, depth, options, inspect);
	}
};
exports.TracerProvider = TracerProvider;

//# sourceMappingURL=TracerProvider.cjs.map