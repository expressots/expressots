"use strict";
const require_runtime = require("./_virtual/_rolldown/runtime.cjs");
const require_semconv = require("./semconv.cjs");
const require_version = require("./version.cjs");
const require_redact_url = require("./redact-url.cjs");
let path = require("path");
path = require_runtime.__toESM(path);
let fs = require("fs");
fs = require_runtime.__toESM(fs);
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_propagator_aws_xray = require("@opentelemetry/propagator-aws-xray");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
// src/instrumentation.ts
/** @knipignore */
const headerGetter = {
	keys(carrier) {
		return Object.keys(carrier);
	},
	get(carrier, key) {
		return carrier[key];
	}
};
const sqsContextGetter = {
	keys(carrier) {
		if (carrier == null) return [];
		return Object.keys(carrier);
	},
	get(carrier, key) {
		return carrier?.[key]?.stringValue || carrier?.[key]?.value;
	}
};
const lambdaMaxInitInMilliseconds = 1e4;
const AWS_HANDLER_STREAMING_SYMBOL = Symbol.for("aws.lambda.runtime.handler.streaming");
const AWS_HANDLER_STREAMING_RESPONSE = "response";
/**
* Determines if callback-based handlers are supported based on the Node.js runtime version.
* Returns true if callbacks are supported (Node.js < 24).
* Returns false if AWS_EXECUTION_ENV is not set or doesn't match the expected format.
*/
function isSupportingCallbacks() {
	const executionEnv = process.env.AWS_EXECUTION_ENV;
	if (!executionEnv) return false;
	const match = executionEnv.match(/AWS_Lambda_nodejs(\d+)\./);
	if (match && match[1]) return parseInt(match[1], 10) < 24;
	return false;
}
var AwsLambdaInstrumentation = class AwsLambdaInstrumentation extends _opentelemetry_instrumentation.InstrumentationBase {
	_xrayPropagator = new _opentelemetry_propagator_aws_xray.AWSXRayPropagator();
	constructor(config = {}) {
		super(require_version.PACKAGE_NAME, require_version.PACKAGE_VERSION, config);
	}
	init() {
		const taskRoot = process.env.LAMBDA_TASK_ROOT;
		const handlerDef = this.getConfig().lambdaHandler ?? process.env._HANDLER;
		if (!taskRoot || !handlerDef) {
			this._diag.debug("Skipping lambda instrumentation: no _HANDLER/lambdaHandler or LAMBDA_TASK_ROOT.", {
				taskRoot,
				handlerDef
			});
			return [];
		}
		const handler = path.basename(handlerDef);
		const moduleRoot = handlerDef.substring(0, handlerDef.length - handler.length);
		const [module, functionName] = handler.split(".", 2);
		let filename = path.resolve(taskRoot, moduleRoot, module);
		if (!filename.endsWith(".js")) try {
			fs.statSync(`${filename}.js`);
			filename += ".js";
		} catch (e) {
			try {
				fs.statSync(`${filename}.mjs`);
				filename += ".mjs";
			} catch (e2) {
				try {
					fs.statSync(`${filename}.cjs`);
					filename += ".cjs";
				} catch (e3) {
					this._diag.warn("No handler file was able to resolved with one of the known extensions for the file", filename);
				}
			}
		}
		_opentelemetry_api.diag.debug("Instrumenting lambda handler", {
			taskRoot,
			handlerDef,
			handler,
			moduleRoot,
			module,
			filename,
			functionName
		});
		const lambdaStartTime = this.getConfig().lambdaStartTime || Date.now() - Math.floor(1e3 * process.uptime());
		return [new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition(filename, ["*"], void 0, void 0, [new _opentelemetry_instrumentation.InstrumentationNodeModuleFile(module, ["*"], (moduleExports) => {
			if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports[functionName])) this._unwrap(moduleExports, functionName);
			this._wrap(moduleExports, functionName, this._getHandler(lambdaStartTime));
			return moduleExports;
		}, (moduleExports) => {
			if (moduleExports == null) return;
			this._unwrap(moduleExports, functionName);
		})])];
	}
	_getHandler(handlerLoadStartTime) {
		return (original) => {
			const patchedHandler = this._getPatchHandler(original, handlerLoadStartTime);
			if (this._isStreamingHandler(original)) for (const symbol of Object.getOwnPropertySymbols(original)) patchedHandler[symbol] = original[symbol];
			return patchedHandler;
		};
	}
	_getPatchHandler(original, lambdaStartTime) {
		_opentelemetry_api.diag.debug("patch handler function");
		const plugin = this;
		let requestHandledBefore = false;
		let requestIsColdStart = true;
		function _onRequest() {
			if (requestHandledBefore) requestIsColdStart = false;
			else {
				if (process.env.AWS_LAMBDA_INITIALIZATION_TYPE === "provisioned-concurrency") requestIsColdStart = false;
				else requestIsColdStart = !(Date.now() - lambdaStartTime > lambdaMaxInitInMilliseconds);
				requestHandledBefore = true;
			}
		}
		if (this._isStreamingHandler(original)) return function patchedStreamingHandler(event, responseStream, context) {
			_onRequest();
			const parent = plugin._determineParent(event, context);
			const span = plugin._createSpanForRequest(event, context, requestIsColdStart, parent);
			plugin._applyRequestHook(span, event, context);
			return _opentelemetry_api.context.with(_opentelemetry_api.trace.setSpan(parent, span), () => {
				const maybePromise = (0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => original.apply(this, [
					event,
					responseStream,
					context
				]), (error) => {
					if (error != null) {
						plugin._applyResponseHook(span, error);
						plugin._endInvocationSpanAndFlush(span, error, () => {});
					}
				});
				return plugin._handlePromiseResult(span, maybePromise);
			});
		};
		if (isSupportingCallbacks()) return function patchedHandlerWithCallback(event, context, callback) {
			_onRequest();
			const parent = plugin._determineParent(event, context);
			const span = plugin._createSpanForRequest(event, context, requestIsColdStart, parent);
			plugin._applyRequestHook(span, event, context);
			return _opentelemetry_api.context.with(_opentelemetry_api.trace.setSpan(parent, span), () => {
				const additionalSpans = plugin._startEventSourceSpans(event, span);
				if (callback) {
					const wrappedCallback = plugin._wrapCallback(callback, span, additionalSpans);
					const maybePromise = (0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => original.apply(this, [
						event,
						context,
						wrappedCallback
					]), (error) => {
						if (error != null) {
							plugin._applyResponseHook(span, error);
							plugin._endInvocationSpanAndFlush(span, error, () => {}, additionalSpans);
						}
					});
					return plugin._handlePromiseResult(span, maybePromise, additionalSpans);
				} else {
					const maybePromise = (0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => original.apply(this, [event, context]), (error) => {
						if (error != null) {
							plugin._applyResponseHook(span, error);
							plugin._endInvocationSpanAndFlush(span, error, () => {}, additionalSpans);
						}
					});
					return plugin._handlePromiseResult(span, maybePromise, additionalSpans);
				}
			});
		};
		else return function patchedHandler(event, context) {
			_onRequest();
			const parent = plugin._determineParent(event, context);
			const span = plugin._createSpanForRequest(event, context, requestIsColdStart, parent);
			plugin._applyRequestHook(span, event, context);
			return _opentelemetry_api.context.with(_opentelemetry_api.trace.setSpan(parent, span), () => {
				const additionalSpans = plugin._startEventSourceSpans(event, span);
				const maybePromise = (0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => original.apply(this, [event, context]), (error) => {
					if (error != null) {
						plugin._applyResponseHook(span, error);
						plugin._endInvocationSpanAndFlush(span, error, () => {}, additionalSpans);
					}
				});
				return plugin._handlePromiseResult(span, maybePromise, additionalSpans);
			});
		};
	}
	_createSpanForRequest(event, context, requestIsColdStart, parent) {
		const name = context.functionName;
		return this.tracer.startSpan(name, {
			kind: _opentelemetry_api.SpanKind.SERVER,
			attributes: {
				[require_semconv.ATTR_FAAS_INVOCATION_ID]: context.awsRequestId,
				[require_semconv.ATTR_CLOUD_RESOURCE_ID]: context.invokedFunctionArn,
				[require_semconv.ATTR_CLOUD_ACCOUNT_ID]: AwsLambdaInstrumentation._extractAccountId(context.invokedFunctionArn),
				[require_semconv.ATTR_FAAS_COLDSTART]: requestIsColdStart,
				...AwsLambdaInstrumentation._extractOtherEventFields(event)
			}
		}, parent);
	}
	_applyRequestHook(span, event, context) {
		const { requestHook } = this.getConfig();
		if (requestHook) (0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => requestHook(span, {
			event,
			context
		}), (e) => {
			if (e) _opentelemetry_api.diag.error("aws-lambda instrumentation: requestHook error", e);
		}, true);
	}
	_handlePromiseResult(span, maybePromise, additionalSpans) {
		if (typeof maybePromise?.then === "function") return maybePromise.then((value) => {
			this._applyResponseHook(span, null, value);
			return new Promise((resolve) => this._endInvocationSpanAndFlush(span, void 0, () => resolve(value), additionalSpans));
		}, (err) => {
			this._applyResponseHook(span, err);
			return new Promise((resolve, reject) => this._endInvocationSpanAndFlush(span, err, () => reject(err), additionalSpans));
		});
		this._applyResponseHook(span, null, maybePromise);
		this._endInvocationSpanAndFlush(span, void 0, () => {}, additionalSpans);
		return maybePromise;
	}
	_startEventSourceSpans(event, invocationSpan) {
		const spans = [];
		switch (this._determineEventSource(event)) {
			case "sqs":
				invocationSpan.setAttribute(require_semconv.ATTR_FAAS_TRIGGER, require_semconv.FAAS_TRIGGER_VALUE_PUBSUB);
				spans.push(this._startSqsProcessSpan(event));
		}
		return spans;
	}
	_isSqsEvent(event) {
		return Boolean(event?.Records && event.Records[0]?.eventSource === "aws:sqs");
	}
	_determineEventSource(event) {
		if (this._isSqsEvent(event)) return "sqs";
		return "unknown";
	}
	_startSqsProcessSpan(event) {
		const messages = event.Records;
		const queueArnParts = AwsLambdaInstrumentation._parseSqsQueueArn(messages[0]?.eventSourceARN);
		const queueName = queueArnParts?.queueName ?? "unknown";
		const links = this._extractSqsSpanLinks(messages);
		return this.tracer.startSpan(`process ${queueName}`, {
			kind: _opentelemetry_api.SpanKind.CONSUMER,
			attributes: {
				[require_semconv.ATTR_FAAS_TRIGGER]: require_semconv.FAAS_TRIGGER_VALUE_PUBSUB,
				[require_semconv.ATTR_MESSAGING_OPERATION_NAME]: "process",
				[require_semconv.ATTR_MESSAGING_OPERATION_TYPE]: require_semconv.MESSAGING_OPERATION_TYPE_VALUE_PROCESS,
				[require_semconv.ATTR_MESSAGING_SYSTEM]: require_semconv.MESSAGING_SYSTEM_VALUE_AWS_SQS,
				[require_semconv.ATTR_MESSAGING_DESTINATION_NAME]: queueName,
				...event.Records.length > 1 && { ["messaging.batch.message_count"]: event.Records.length },
				...queueArnParts && {
					[_opentelemetry_semantic_conventions.ATTR_SERVER_ADDRESS]: `sqs.${queueArnParts.region}.amazonaws.com`,
					["aws.sqs.queue.url"]: AwsLambdaInstrumentation._extractSqsQueueUrl(queueArnParts)
				}
			},
			links
		});
	}
	static _parseSqsQueueArn(queueArn) {
		if (!queueArn) return void 0;
		const parts = queueArn.split(":");
		const region = parts[3];
		const accountId = parts[4];
		const queueName = parts[5];
		if (!region || !accountId || !queueName) return void 0;
		return {
			region,
			accountId,
			queueName
		};
	}
	static _extractSqsQueueUrl(queueArnParts) {
		const { region, accountId, queueName } = queueArnParts;
		return `https://sqs.${region}.amazonaws.com/${accountId}/${queueName}`;
	}
	_extractSqsSpanLinks(messages) {
		return this.getConfig().useGlobalPropagatorForSqsExtraction === true ? AwsLambdaInstrumentation._extractLinksFromMessageAttributes(messages) : this._extractLinksFromAWSTraceHeader(messages);
	}
	_extractLinksFromAWSTraceHeader(messages) {
		const links = [];
		for (const message of messages) {
			const awsTraceHeader = message.attributes?.AWSTraceHeader;
			if (!awsTraceHeader) continue;
			const carrier = { [_opentelemetry_propagator_aws_xray.AWSXRAY_TRACE_ID_HEADER]: awsTraceHeader };
			const propagatedContext = this._xrayPropagator.extract(_opentelemetry_api.ROOT_CONTEXT, carrier, _opentelemetry_api.defaultTextMapGetter);
			const spanContext = _opentelemetry_api.trace.getSpanContext(propagatedContext);
			if (spanContext) links.push({
				context: spanContext,
				attributes: { [require_semconv.ATTR_MESSAGING_MESSAGE_ID]: message.messageId }
			});
		}
		return links;
	}
	static _extractLinksFromMessageAttributes(messages) {
		const propagationFields = _opentelemetry_api.propagation.fields();
		const links = [];
		for (const message of messages) {
			if (!Object.keys(message.messageAttributes || {}).some((attr) => propagationFields.includes(attr))) continue;
			const propagatedContext = _opentelemetry_api.propagation.extract(_opentelemetry_api.ROOT_CONTEXT, message.messageAttributes, sqsContextGetter);
			const spanContext = _opentelemetry_api.trace.getSpanContext(propagatedContext);
			if (spanContext) links.push({
				context: spanContext,
				attributes: { [require_semconv.ATTR_MESSAGING_MESSAGE_ID]: message.messageId }
			});
		}
		return links;
	}
	_determineParent(event, context) {
		const config = this.getConfig();
		return AwsLambdaInstrumentation._determineParent(event, context, config.eventContextExtractor || AwsLambdaInstrumentation._defaultEventContextExtractor);
	}
	_isStreamingHandler(handler) {
		return handler[AWS_HANDLER_STREAMING_SYMBOL] === AWS_HANDLER_STREAMING_RESPONSE;
	}
	setTracerProvider(tracerProvider) {
		super.setTracerProvider(tracerProvider);
		this._traceForceFlusher = this._traceForceFlush(tracerProvider);
	}
	_traceForceFlush(tracerProvider) {
		if (!tracerProvider) return void 0;
		let currentProvider = tracerProvider;
		if (typeof currentProvider.getDelegate === "function") currentProvider = currentProvider.getDelegate();
		if (typeof currentProvider.forceFlush === "function") return currentProvider.forceFlush.bind(currentProvider);
	}
	setMeterProvider(meterProvider) {
		super.setMeterProvider(meterProvider);
		this._metricForceFlusher = this._metricForceFlush(meterProvider);
	}
	_metricForceFlush(meterProvider) {
		if (!meterProvider) return void 0;
		const currentProvider = meterProvider;
		if (typeof currentProvider.forceFlush === "function") return currentProvider.forceFlush.bind(currentProvider);
	}
	setLoggerProvider(loggerProvider) {
		super.setLoggerProvider(loggerProvider);
		this._logForceFlusher = this._logForceFlush(loggerProvider);
	}
	_logForceFlush(loggerProvider) {
		if (!loggerProvider) return void 0;
		let currentProvider = loggerProvider;
		if (typeof currentProvider._getDelegate === "function") currentProvider = currentProvider._getDelegate();
		else if (typeof currentProvider.getDelegate === "function") currentProvider = currentProvider.getDelegate();
		if (typeof currentProvider.forceFlush === "function") return currentProvider.forceFlush.bind(currentProvider);
	}
	_wrapCallback(original, span, additionalSpans) {
		const plugin = this;
		return function wrappedCallback(err, res) {
			plugin._diag.debug("executing wrapped callback function");
			plugin._applyResponseHook(span, err, res);
			plugin._endInvocationSpanAndFlush(span, err, () => {
				plugin._diag.debug("executing original callback function");
				return original.apply(this, [err, res]);
			}, additionalSpans);
		};
	}
	_endSpan(span, err) {
		if (err) span.recordException(err);
		let errMessage;
		if (typeof err === "string") errMessage = err;
		else if (err) errMessage = err.message;
		if (errMessage) span.setStatus({
			code: _opentelemetry_api.SpanStatusCode.ERROR,
			message: errMessage
		});
		span.end();
	}
	_endInvocationSpanAndFlush(invocationSpan, err, callback, additionalSpans) {
		if (additionalSpans) for (const s of additionalSpans) this._endSpan(s, err);
		this._endSpan(invocationSpan, err);
		const flushers = [];
		if (this._traceForceFlusher) flushers.push(this._traceForceFlusher());
		else _opentelemetry_api.diag.debug("Spans may not be exported for the lambda function because we are not force flushing before handler completion.");
		if (this._metricForceFlusher) flushers.push(this._metricForceFlusher());
		else _opentelemetry_api.diag.debug("Metrics may not be exported for the lambda function because we are not force flushing before handler completion.");
		if (this._logForceFlusher) flushers.push(this._logForceFlusher());
		else _opentelemetry_api.diag.debug("Logs may not be exported for the lambda function because we are not force flushing before handler completion.");
		Promise.all(flushers).then(callback, callback);
	}
	_applyResponseHook(span, err, res) {
		const { responseHook } = this.getConfig();
		if (responseHook) (0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => responseHook(span, {
			err,
			res
		}), (e) => {
			if (e) _opentelemetry_api.diag.error("aws-lambda instrumentation: responseHook error", e);
		}, true);
	}
	static _extractAccountId(arn) {
		const parts = arn.split(":");
		if (parts.length >= 5) return parts[4];
	}
	static _defaultEventContextExtractor(event) {
		const httpHeaders = event.headers || {};
		return _opentelemetry_api.propagation.extract(_opentelemetry_api.context.active(), httpHeaders, headerGetter);
	}
	static _extractOtherEventFields(event) {
		const answer = {};
		const fullUrl = this._extractFullUrl(event);
		if (fullUrl) answer[_opentelemetry_semantic_conventions.ATTR_URL_FULL] = require_redact_url.redactUrl(fullUrl);
		return answer;
	}
	static _extractFullUrl(event) {
		if (!event.headers) return;
		function findAny(event, key1, key2) {
			return event.headers[key1] ?? event.headers[key2];
		}
		const host = findAny(event, "host", "Host");
		const proto = findAny(event, "x-forwarded-proto", "X-Forwarded-Proto");
		const port = findAny(event, "x-forwarded-port", "X-Forwarded-Port");
		if (!(proto && host && (event.path || event.rawPath))) return;
		let answer = proto + "://" + host;
		if (port) answer += ":" + port;
		answer += event.path ?? event.rawPath;
		if (event.queryStringParameters) {
			let first = true;
			for (const key in event.queryStringParameters) {
				answer += first ? "?" : "&";
				answer += encodeURIComponent(key);
				answer += "=";
				answer += encodeURIComponent(event.queryStringParameters[key]);
				first = false;
			}
		}
		return answer;
	}
	static _determineParent(event, context, eventContextExtractor) {
		const extractedContext = (0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => eventContextExtractor(event, context), (e) => {
			if (e) _opentelemetry_api.diag.error("aws-lambda instrumentation: eventContextExtractor error", e);
		}, true);
		if (_opentelemetry_api.trace.getSpan(extractedContext)?.spanContext()) return extractedContext;
		return _opentelemetry_api.ROOT_CONTEXT;
	}
};
exports.AWS_HANDLER_STREAMING_RESPONSE = AWS_HANDLER_STREAMING_RESPONSE;
exports.AWS_HANDLER_STREAMING_SYMBOL = AWS_HANDLER_STREAMING_SYMBOL;
exports.AwsLambdaInstrumentation = AwsLambdaInstrumentation;
exports.lambdaMaxInitInMilliseconds = lambdaMaxInitInMilliseconds;
exports.sqsContextGetter = sqsContextGetter;

//# sourceMappingURL=instrumentation.cjs.map