import "./types.mjs";
import { PACKAGE_NAME, PACKAGE_VERSION } from "./version.mjs";
import { SpanKind, SpanStatusCode } from "@opentelemetry/api";
import { InstrumentationBase, InstrumentationNodeModuleDefinition, InstrumentationNodeModuleFile, isWrapped } from "@opentelemetry/instrumentation";
import { ATTR_CODE_FILE_PATH, ATTR_CODE_FUNCTION_NAME, ATTR_CODE_LINE_NUMBER } from "@opentelemetry/semantic-conventions";
// src/instrumentation.ts
/** @knipignore */
const hooks = [
	"Before",
	"BeforeStep",
	"AfterStep",
	"After"
];
const steps = [
	"Given",
	"When",
	"Then"
];
const supportedVersions = [">=8.0.0 <13"];
var CucumberInstrumentation = class CucumberInstrumentation extends InstrumentationBase {
	module;
	constructor(config = {}) {
		super(PACKAGE_NAME, PACKAGE_VERSION, config);
	}
	init() {
		return [new InstrumentationNodeModuleDefinition("@cucumber/cucumber", supportedVersions, (moduleExports) => {
			this.module = moduleExports;
			steps.forEach((step) => {
				if (isWrapped(moduleExports[step])) this._unwrap(moduleExports, step);
				this._wrap(moduleExports, step, this._getStepPatch(step));
			});
			hooks.forEach((hook) => {
				if (isWrapped(moduleExports[hook])) this._unwrap(moduleExports, hook);
				this._wrap(moduleExports, hook, this._getHookPatch(hook));
			});
			return moduleExports;
		}, (moduleExports) => {
			if (moduleExports === void 0) return;
			[...hooks, ...steps].forEach((method) => {
				this._unwrap(moduleExports, method);
			});
		}, [new InstrumentationNodeModuleFile("@cucumber/cucumber/lib/runtime/test_case_runner.js", supportedVersions, (moduleExports) => {
			if (isWrapped(moduleExports.default.prototype.run)) {
				this._unwrap(moduleExports.default.prototype, "run");
				this._unwrap(moduleExports.default.prototype, "runStep");
				if ("runAttempt" in moduleExports.default.prototype) this._unwrap(moduleExports.default.prototype, "runAttempt");
			}
			this._wrap(moduleExports.default.prototype, "run", this._getTestCaseRunPatch());
			this._wrap(moduleExports.default.prototype, "runStep", this._getTestCaseRunStepPatch());
			if ("runAttempt" in moduleExports.default.prototype) this._wrap(moduleExports.default.prototype, "runAttempt", this._getTestCaseRunAttemptPatch());
			return moduleExports;
		}, (moduleExports) => {
			if (moduleExports === void 0) return;
			this._unwrap(moduleExports.default.prototype, "run");
			this._unwrap(moduleExports.default.prototype, "runStep");
			if ("runAttempt" in moduleExports.default.prototype) this._unwrap(moduleExports.default.prototype, "runAttempt");
		})])];
	}
	static mapTags(tags) {
		return tags.map((tag) => tag.name);
	}
	static setSpanToError(span, error) {
		span.recordException(error);
		span.setStatus({
			code: SpanStatusCode.ERROR,
			message: error?.message ?? error
		});
	}
	setSpanToStepStatus(span, status, context) {
		if (!this.module) return;
		span.setAttribute("cucumber.step.status", status);
		if ([
			this.module.Status.UNDEFINED,
			this.module.Status.AMBIGUOUS,
			this.module.Status.FAILED
		].includes(status)) {
			span.recordException(status);
			span.setStatus({
				code: SpanStatusCode.ERROR,
				message: context || status
			});
		}
	}
	_getTestCaseRunPatch() {
		const instrumentation = this;
		return function(original) {
			return async function(...args) {
				const gherkinDocument = this["gherkinDocument"];
				const { feature } = gherkinDocument;
				const pickle = this["pickle"];
				const scenario = feature.children.find((node) => node?.scenario?.id === pickle.astNodeIds[0])?.scenario;
				return instrumentation.tracer.startActiveSpan(`Feature: ${feature.name}. Scenario: ${pickle.name}`, {
					kind: SpanKind.CLIENT,
					attributes: {
						[ATTR_CODE_FILE_PATH]: gherkinDocument.uri,
						[ATTR_CODE_LINE_NUMBER]: scenario.location.line,
						[ATTR_CODE_FUNCTION_NAME]: `${feature.name} ${scenario.name}`,
						["cucumber.feature.tags"]: CucumberInstrumentation.mapTags(feature.tags),
						["cucumber.feature.language"]: feature.language,
						["cucumber.feature.description"]: feature.description,
						["cucumber.scenario.tags"]: CucumberInstrumentation.mapTags(scenario.tags),
						["cucumber.scenario.description"]: scenario.description
					}
				}, async (span) => {
					try {
						const status = await original.apply(this, args);
						instrumentation.setSpanToStepStatus(span, status);
						return status;
					} catch (error) {
						CucumberInstrumentation.setSpanToError(span, error);
						throw error;
					} finally {
						span.end();
					}
				});
			};
		};
	}
	_getTestCaseRunStepPatch() {
		const instrumentation = this;
		return function(original) {
			return async function(...args) {
				const [pickleStep] = args;
				return instrumentation.tracer.startActiveSpan(pickleStep.text, {
					kind: SpanKind.CLIENT,
					attributes: { ["cucumber.step.type"]: pickleStep.type }
				}, async (span) => {
					try {
						const runStepResult = await original.apply(this, args);
						const { result, error } = (() => {
							if ("result" in runStepResult) return runStepResult;
							return {
								result: runStepResult,
								error: void 0
							};
						})();
						instrumentation.setSpanToStepStatus(span, result.status, result.message);
						if (error) CucumberInstrumentation.setSpanToError(span, error);
						return runStepResult;
					} catch (error) {
						CucumberInstrumentation.setSpanToError(span, error);
						throw error;
					} finally {
						span.end();
					}
				});
			};
		};
	}
	_getTestCaseRunAttemptPatch() {
		const instrumentation = this;
		return function(original) {
			return async function(...args) {
				const [attempt] = args;
				return instrumentation.tracer.startActiveSpan(`Attempt #${attempt}`, {
					kind: SpanKind.CLIENT,
					attributes: {}
				}, async (span) => {
					try {
						const result = await original.apply(this, args);
						const worstResult = this.getWorstStepResult();
						instrumentation.setSpanToStepStatus(span, worstResult.status, worstResult.message);
						return result;
					} catch (error) {
						CucumberInstrumentation.setSpanToError(span, error);
						throw error;
					} finally {
						span.end();
					}
				});
			};
		};
	}
	_getHookPatch(name) {
		const instrumentation = this;
		return function(original) {
			return function(tagsOrOptions, code) {
				if (typeof tagsOrOptions === "function") {
					code = tagsOrOptions;
					tagsOrOptions = {};
				}
				function traceableCode(arg) {
					if (!instrumentation.isEnabled()) return code?.call(this, arg);
					return instrumentation.tracer.startActiveSpan(name, { kind: SpanKind.CLIENT }, async (span) => {
						try {
							return await code?.call(this, arg);
						} catch (error) {
							this.attach?.(JSON.stringify(span.spanContext()));
							CucumberInstrumentation.setSpanToError(span, error);
							throw error;
						} finally {
							span.end();
						}
					});
				}
				return original.call(this, tagsOrOptions, traceableCode);
			};
		};
	}
	_getStepPatch(name) {
		const instrumentation = this;
		return function(original) {
			return function(pattern, options, code) {
				if (typeof options === "function") {
					code = options;
					options = {};
				}
				function traceableCode(...args) {
					if (!instrumentation.isEnabled()) return code?.apply(this, args);
					return instrumentation.tracer.startActiveSpan(`${name}(${pattern.toString()})`, {
						kind: SpanKind.CLIENT,
						attributes: args.slice(0, -1).reduce((attrs, arg, index) => ({
							...attrs,
							[`cucumber.step.args[${index}]`]: arg?.raw instanceof Function ? JSON.stringify(arg.raw()) : arg
						}), {})
					}, async (span) => {
						try {
							return await code?.apply(this, args);
						} catch (error) {
							this.attach?.(JSON.stringify(span.spanContext()));
							CucumberInstrumentation.setSpanToError(span, error);
							throw error;
						} finally {
							span.end();
						}
					});
				}
				Object.defineProperty(traceableCode, "length", { value: code?.length });
				return original.call(this, pattern, options, traceableCode);
			};
		};
	}
};
export { CucumberInstrumentation };

//# sourceMappingURL=instrumentation.mjs.map