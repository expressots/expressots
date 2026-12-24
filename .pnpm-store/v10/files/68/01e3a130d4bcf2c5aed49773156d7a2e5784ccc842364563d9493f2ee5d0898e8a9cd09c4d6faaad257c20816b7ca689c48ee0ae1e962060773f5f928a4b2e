import { diag } from "@opentelemetry/api";
import { globalErrorHandler } from "@opentelemetry/core";
import { AggregationTemporality, AggregationType, MetricReader } from "@opentelemetry/sdk-metrics";
import { createServer } from "http";
import { isIPv6 } from "net";
import { PrometheusSerializer } from "./PrometheusSerializer.mjs";
import { OTEL_COMPONENT_TYPE_VALUE_PROMETHEUS_HTTP_TEXT_METRIC_EXPORTER } from "./semconv.mjs";
import { URL } from "url";
// src/PrometheusExporter.ts
/** Node.js v8.x compat */
var PrometheusExporter = class PrometheusExporter extends MetricReader {
	static DEFAULT_OPTIONS = {
		host: "localhost",
		port: 9464,
		endpoint: "/metrics",
		prefix: "",
		appendTimestamp: false,
		withResourceConstantLabels: void 0,
		withoutScopeInfo: false,
		withoutTargetInfo: false
	};
	_host;
	_port;
	_baseUrl;
	_endpoint;
	_server;
	_prefix;
	_appendTimestamp;
	_serializer;
	_startServerPromise;
	/**
	* Constructor
	* @param config Exporter configuration
	* @param callback Callback to be called after a server was started
	*/
	constructor(config = {}, callback = () => {}) {
		super({
			aggregationSelector: (_instrumentType) => {
				return { type: AggregationType.DEFAULT };
			},
			aggregationTemporalitySelector: (_instrumentType) => AggregationTemporality.CUMULATIVE,
			otelComponentType: OTEL_COMPONENT_TYPE_VALUE_PROMETHEUS_HTTP_TEXT_METRIC_EXPORTER,
			metricProducers: config.metricProducers
		});
		this._host = config.host || PrometheusExporter.DEFAULT_OPTIONS.host;
		this._port = config.port || PrometheusExporter.DEFAULT_OPTIONS.port;
		this._prefix = config.prefix || PrometheusExporter.DEFAULT_OPTIONS.prefix;
		this._appendTimestamp = typeof config.appendTimestamp === "boolean" ? config.appendTimestamp : PrometheusExporter.DEFAULT_OPTIONS.appendTimestamp;
		const _withResourceConstantLabels = config.withResourceConstantLabels || PrometheusExporter.DEFAULT_OPTIONS.withResourceConstantLabels;
		const _withoutScopeInfo = config.withoutScopeInfo || PrometheusExporter.DEFAULT_OPTIONS.withoutScopeInfo;
		const _withoutTargetInfo = config.withoutTargetInfo || PrometheusExporter.DEFAULT_OPTIONS.withoutTargetInfo;
		this._server = createServer(this._requestHandler).unref();
		this._serializer = new PrometheusSerializer(this._prefix, this._appendTimestamp, _withResourceConstantLabels, _withoutTargetInfo, _withoutScopeInfo);
		const urlHost = isIPv6(this._host) ? `[${this._host}]` : this._host;
		this._baseUrl = `http://${urlHost}:${this._port}/`;
		this._endpoint = (config.endpoint || PrometheusExporter.DEFAULT_OPTIONS.endpoint).replace(/^([^/])/, "/$1");
		if (config.preventServerStart !== true) this.startServer().then(callback, (err) => {
			diag.error(err);
			callback(err);
		});
		else if (callback) queueMicrotask(callback);
	}
	async onForceFlush() {
		/** do nothing */
	}
	/**
	* Shuts down the export server and clears the registry
	*/
	onShutdown() {
		return this.stopServer();
	}
	/**
	* Stops the Prometheus export server
	*/
	stopServer() {
		if (!this._server) {
			diag.debug("Prometheus stopServer() was called but server was never started.");
			return Promise.resolve();
		} else return new Promise((resolve) => {
			this._server.close((err) => {
				if (!err) diag.debug("Prometheus exporter was stopped");
				else if (err.code !== "ERR_SERVER_NOT_RUNNING") globalErrorHandler(err);
				resolve();
			});
		});
	}
	/**
	* Starts the Prometheus export server
	*/
	startServer() {
		this._startServerPromise ??= new Promise((resolve, reject) => {
			this._server.once("error", reject);
			this._server.listen({
				port: this._port,
				host: this._host
			}, () => {
				diag.debug(`Prometheus exporter server started: ${this._host}:${this._port}/${this._endpoint}`);
				resolve();
			});
		});
		return this._startServerPromise;
	}
	/**
	* Request handler that responds with the current state of metrics
	* @param _request Incoming HTTP request of server instance
	* @param response HTTP response object used to response to request
	*/
	getMetricsRequestHandler(_request, response) {
		this._exportMetrics(response);
	}
	/**
	* Request handler used by http library to respond to incoming requests
	* for the current state of metrics by the Prometheus backend.
	*
	* @param request Incoming HTTP request to export server
	* @param response HTTP response object used to respond to request
	*/
	_requestHandler = (request, response) => {
		let pathname;
		try {
			if (request.url != null) pathname = new URL(request.url, this._baseUrl).pathname;
		} catch {
			response.statusCode = 400;
			response.end("Bad Request");
			return;
		}
		if (pathname === this._endpoint) this._exportMetrics(response);
		else this._notFound(response);
	};
	/**
	* Responds to incoming message with current state of all metrics.
	*/
	_exportMetrics = (response) => {
		response.statusCode = 200;
		response.setHeader("content-type", "text/plain");
		this.collect().then((collectionResult) => {
			const { resourceMetrics, errors } = collectionResult;
			if (errors.length) diag.error("PrometheusExporter: metrics collection errors", ...errors);
			let serialized;
			try {
				serialized = this._serializer.serialize(resourceMetrics);
			} catch (err) {
				diag.error("PrometheusExporter: failed to serialize metrics", err);
				response.statusCode = 500;
				response.end(`# failed to serialize metrics: ${err}`);
				return;
			}
			response.end(serialized);
		}, (err) => {
			response.end(`# failed to export metrics: ${err}`);
		});
	};
	/**
	* Responds with 404 status code to all requests that do not match the configured endpoint.
	*/
	_notFound = (response) => {
		response.statusCode = 404;
		response.end();
	};
};
export { PrometheusExporter };

//# sourceMappingURL=PrometheusExporter.mjs.map