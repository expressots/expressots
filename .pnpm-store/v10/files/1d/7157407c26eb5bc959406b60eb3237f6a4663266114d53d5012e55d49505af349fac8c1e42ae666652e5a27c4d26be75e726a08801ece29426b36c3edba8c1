let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_core = require("@opentelemetry/core");
let _platform = require("#platform");
const require_transform = require("./transform.cjs");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
const require_utils = require("./utils.cjs");
// src/zipkin.ts
/**
* Zipkin Exporter
*/
var ZipkinExporter = class {
	DEFAULT_SERVICE_NAME = "OpenTelemetry Service";
	_statusCodeTagName;
	_statusDescriptionTagName;
	_urlStr;
	_send;
	_getHeaders;
	_serviceName;
	_isShutdown;
	_sendingPromises = [];
	constructor(config = {}) {
		this._urlStr = config.url || ((0, _opentelemetry_core.getStringFromEnv)("OTEL_EXPORTER_ZIPKIN_ENDPOINT") ?? "http://localhost:9411/api/v2/spans");
		this._send = (0, _platform.prepareSend)(this._urlStr, config.headers);
		this._serviceName = config.serviceName;
		this._statusCodeTagName = config.statusCodeTagName || "otel.status_code";
		this._statusDescriptionTagName = config.statusDescriptionTagName || "error";
		this._isShutdown = false;
		if (typeof config.getExportRequestHeaders === "function") this._getHeaders = require_utils.prepareGetHeaders(config.getExportRequestHeaders);
		else this._beforeSend = function() {};
	}
	/**
	* Export spans.
	*/
	export(spans, resultCallback) {
		const serviceName = String(this._serviceName || spans[0].resource.attributes[_opentelemetry_semantic_conventions.ATTR_SERVICE_NAME] || this.DEFAULT_SERVICE_NAME);
		_opentelemetry_api.diag.debug("Zipkin exporter export");
		if (this._isShutdown) {
			setTimeout(() => resultCallback({
				code: _opentelemetry_core.ExportResultCode.FAILED,
				error: /* @__PURE__ */ new Error("Exporter has been shutdown")
			}));
			return;
		}
		const promise = new Promise((resolve) => {
			this._sendSpans(spans, serviceName, (result) => {
				resolve();
				resultCallback(result);
			});
		});
		this._sendingPromises.push(promise);
		const popPromise = () => {
			const index = this._sendingPromises.indexOf(promise);
			this._sendingPromises.splice(index, 1);
		};
		promise.then(popPromise, popPromise);
	}
	/**
	* Shutdown exporter. Noop operation in this exporter.
	*/
	shutdown() {
		_opentelemetry_api.diag.debug("Zipkin exporter shutdown");
		this._isShutdown = true;
		return this.forceFlush();
	}
	/**
	* Exports any pending spans in exporter
	*/
	forceFlush() {
		return new Promise((resolve, reject) => {
			Promise.all(this._sendingPromises).then(() => {
				resolve();
			}, reject);
		});
	}
	/**
	* if user defines getExportRequestHeaders in config then this will be called
	* every time before send, otherwise it will be replaced with noop in
	* constructor
	* @default noop
	*/
	_beforeSend() {
		if (this._getHeaders) this._send = (0, _platform.prepareSend)(this._urlStr, this._getHeaders());
	}
	/**
	* Transform spans and sends to Zipkin service.
	*/
	_sendSpans(spans, serviceName, done) {
		const zipkinSpans = spans.map((span) => require_transform.toZipkinSpan(span, String(span.attributes[_opentelemetry_semantic_conventions.ATTR_SERVICE_NAME] || span.resource.attributes[_opentelemetry_semantic_conventions.ATTR_SERVICE_NAME] || serviceName), this._statusCodeTagName, this._statusDescriptionTagName));
		this._beforeSend();
		return this._send(zipkinSpans, (result) => {
			if (done) return done(result);
		});
	}
};
exports.ZipkinExporter = ZipkinExporter;

//# sourceMappingURL=zipkin.cjs.map