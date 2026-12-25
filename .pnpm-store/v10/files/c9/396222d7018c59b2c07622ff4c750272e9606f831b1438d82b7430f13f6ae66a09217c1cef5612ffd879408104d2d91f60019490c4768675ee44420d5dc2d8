let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
const require_semconv = require("./semconv.cjs");
const require_serverUtils = require("./serverUtils.cjs");
const require_clientUtils = require("./clientUtils.cjs");
const require_utils = require("./utils.cjs");
const require_AttributeValues = require("./enums/AttributeValues.cjs");
const require_version = require("./version.cjs");
// src/instrumentation.ts
var GrpcInstrumentation = class extends _opentelemetry_instrumentation.InstrumentationBase {
	_metadataCapture;
	constructor(config = {}) {
		super("@opentelemetry/instrumentation-grpc", require_version.VERSION, config);
		this._metadataCapture = this._createMetadataCapture();
	}
	init() {
		return [new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition("@grpc/grpc-js", ["^1.0.0"], (moduleExports) => {
			this._wrap(moduleExports.Server.prototype, "register", this._patchServer());
			this._wrap(moduleExports, "makeGenericClientConstructor", this._patchClient(moduleExports));
			this._wrap(moduleExports, "makeClientConstructor", this._patchClient(moduleExports));
			this._wrap(moduleExports, "loadPackageDefinition", this._patchLoadPackageDefinition(moduleExports));
			this._wrap(moduleExports.Client.prototype, "makeUnaryRequest", this._patchClientRequestMethod(moduleExports, false, "makeUnaryRequest"));
			this._wrap(moduleExports.Client.prototype, "makeClientStreamRequest", this._patchClientRequestMethod(moduleExports, false, "makeClientStreamRequest"));
			this._wrap(moduleExports.Client.prototype, "makeServerStreamRequest", this._patchClientRequestMethod(moduleExports, true, "makeServerStreamRequest"));
			this._wrap(moduleExports.Client.prototype, "makeBidiStreamRequest", this._patchClientRequestMethod(moduleExports, true, "makeBidiStreamRequest"));
			return moduleExports;
		}, (moduleExports) => {
			if (moduleExports === void 0) return;
			this._unwrap(moduleExports.Server.prototype, "register");
			this._unwrap(moduleExports, "makeClientConstructor");
			this._unwrap(moduleExports, "makeGenericClientConstructor");
			this._unwrap(moduleExports, "loadPackageDefinition");
			this._unwrap(moduleExports.Client.prototype, "makeUnaryRequest");
			this._unwrap(moduleExports.Client.prototype, "makeClientStreamRequest");
			this._unwrap(moduleExports.Client.prototype, "makeServerStreamRequest");
			this._unwrap(moduleExports.Client.prototype, "makeBidiStreamRequest");
		})];
	}
	setConfig(config = {}) {
		super.setConfig(config);
		this._metadataCapture = this._createMetadataCapture();
	}
	/**
	* Patch for grpc.Server.prototype.register(...) function. Provides auto-instrumentation for
	* client_stream, server_stream, bidi, unary server handler calls.
	*/
	_patchServer() {
		const instrumentation = this;
		return (originalRegister) => {
			const config = this.getConfig();
			instrumentation._diag.debug("patched gRPC server");
			return function register(name, handler, serialize, deserialize, type) {
				const originalRegisterResult = originalRegister.call(this, name, handler, serialize, deserialize, type);
				const handlerSet = this["handlers"].get(name);
				instrumentation._wrap(handlerSet, "func", (originalFunc) => {
					return function func(call, callback) {
						const self = this;
						if (require_serverUtils.shouldNotTraceServerCall(name, config.ignoreGrpcMethods)) return require_serverUtils.handleUntracedServerFunction(type, originalFunc, call, callback);
						const spanName = `grpc.${name.replace("/", "")}`;
						const spanOptions = { kind: _opentelemetry_api.SpanKind.SERVER };
						instrumentation._diag.debug(`patch func: ${JSON.stringify(spanOptions)}`);
						_opentelemetry_api.context.with(_opentelemetry_api.propagation.extract(_opentelemetry_api.ROOT_CONTEXT, call.metadata, {
							get: (carrier, key) => carrier.get(key).map(String),
							keys: (carrier) => Object.keys(carrier.getMap())
						}), () => {
							const { service, method } = require_utils._extractMethodAndService(name);
							const span = instrumentation.tracer.startSpan(spanName, spanOptions).setAttributes({
								[require_semconv.ATTR_RPC_SYSTEM]: require_AttributeValues.AttributeValues.RPC_SYSTEM,
								[require_semconv.ATTR_RPC_METHOD]: method,
								[require_semconv.ATTR_RPC_SERVICE]: service
							});
							instrumentation._metadataCapture.server.captureRequestMetadata(span, call.metadata);
							instrumentation._wrap(call, "sendMetadata", (originalSendMetadata) => (responseMetadata) => {
								instrumentation._metadataCapture.server.captureResponseMetadata(span, responseMetadata);
								originalSendMetadata.call(call, responseMetadata);
							});
							_opentelemetry_api.context.with(_opentelemetry_api.trace.setSpan(_opentelemetry_api.context.active(), span), () => {
								require_serverUtils.handleServerFunction.call(self, span, type, originalFunc, call, callback);
							});
						});
					};
				});
				return originalRegisterResult;
			};
		};
	}
	/**
	* Patch for grpc.Client.make*Request(...) functions.
	* Provides auto-instrumentation for client requests when using a Client without
	* makeGenericClientConstructor/makeClientConstructor
	*/
	_patchClientRequestMethod(grpcLib, hasResponseStream, name) {
		const instrumentation = this;
		return (original) => {
			instrumentation._diag.debug(`patched ${name} on grpc client`);
			return function makeClientStreamRequest() {
				const method = arguments[0];
				const { name, service, methodAttributeValue } = instrumentation._splitMethodString(method);
				if (method != null && require_utils._methodIsIgnored(methodAttributeValue, instrumentation.getConfig().ignoreGrpcMethods)) return original.apply(this, [...arguments]);
				const modifiedArgs = [...arguments];
				const metadata = require_clientUtils.extractMetadataOrSplice(grpcLib, modifiedArgs, 4);
				const span = instrumentation.createClientSpan(name, methodAttributeValue, service, metadata);
				instrumentation.extractNetMetadata(this, span);
				if (!hasResponseStream) {
					const lastArgIndex = modifiedArgs.length - 1;
					const callback = modifiedArgs[lastArgIndex];
					if (typeof callback === "function") modifiedArgs[lastArgIndex] = require_clientUtils.patchedCallback(span, callback);
				}
				return _opentelemetry_api.context.with(_opentelemetry_api.trace.setSpan(_opentelemetry_api.context.active(), span), () => {
					require_clientUtils.setSpanContext(metadata);
					const call = original.apply(this, [...modifiedArgs]);
					require_clientUtils.patchResponseMetadataEvent(span, call, instrumentation._metadataCapture);
					if (hasResponseStream) require_clientUtils.patchResponseStreamEvents(span, call);
					return call;
				});
			};
		};
	}
	/**
	* Entry point for applying client patches to `grpc.makeClientConstructor(...)` equivalents
	* @param this GrpcJsPlugin
	*/
	_patchClient(grpcClient) {
		const instrumentation = this;
		return (original) => {
			instrumentation._diag.debug("patching client");
			return function makeClientConstructor(methods, serviceName, options) {
				const client = original.call(this, methods, serviceName, options);
				instrumentation._massWrap(client.prototype, require_clientUtils.getMethodsToWrap.call(instrumentation, client, methods), instrumentation._getPatchedClientMethods(grpcClient));
				return client;
			};
		};
	}
	/**
	* Entry point for client patching for grpc.loadPackageDefinition(...)
	* @param this - GrpcJsPlugin
	*/
	_patchLoadPackageDefinition(grpcClient) {
		const instrumentation = this;
		instrumentation._diag.debug("patching loadPackageDefinition");
		return (original) => {
			return function patchedLoadPackageDefinition(packageDef) {
				const result = original.call(this, packageDef);
				instrumentation._patchLoadedPackage(grpcClient, result);
				return result;
			};
		};
	}
	/**
	* Parse initial client call properties and start a span to trace its execution
	*/
	_getPatchedClientMethods(grpcClient) {
		const instrumentation = this;
		return (original) => {
			instrumentation._diag.debug("patch all client methods");
			function clientMethodTrace() {
				const name = `grpc.${original.path.replace("/", "")}`;
				const args = [...arguments];
				const metadata = require_clientUtils.extractMetadataOrSpliceDefault.call(instrumentation, grpcClient, original, args);
				const { service, method } = require_utils._extractMethodAndService(original.path);
				const span = instrumentation.tracer.startSpan(name, { kind: _opentelemetry_api.SpanKind.CLIENT }).setAttributes({
					[require_semconv.ATTR_RPC_SYSTEM]: "grpc",
					[require_semconv.ATTR_RPC_METHOD]: method,
					[require_semconv.ATTR_RPC_SERVICE]: service
				});
				instrumentation.extractNetMetadata(this, span);
				instrumentation._metadataCapture.client.captureRequestMetadata(span, metadata);
				return _opentelemetry_api.context.with(_opentelemetry_api.trace.setSpan(_opentelemetry_api.context.active(), span), () => require_clientUtils.makeGrpcClientRemoteCall(instrumentation._metadataCapture, original, args, metadata, this)(span));
			}
			Object.assign(clientMethodTrace, original);
			return clientMethodTrace;
		};
	}
	_splitMethodString(method) {
		if (method == null) return {
			name: "",
			service: "",
			methodAttributeValue: ""
		};
		const name = `grpc.${method.replace("/", "")}`;
		const { service, method: methodAttributeValue } = require_utils._extractMethodAndService(method);
		return {
			name,
			service,
			methodAttributeValue
		};
	}
	createClientSpan(name, methodAttributeValue, service, metadata) {
		const span = this.tracer.startSpan(name, { kind: _opentelemetry_api.SpanKind.CLIENT }).setAttributes({
			[require_semconv.ATTR_RPC_SYSTEM]: "grpc",
			[require_semconv.ATTR_RPC_METHOD]: methodAttributeValue,
			[require_semconv.ATTR_RPC_SERVICE]: service
		});
		if (metadata != null) this._metadataCapture.client.captureRequestMetadata(span, metadata);
		return span;
	}
	extractNetMetadata(client, span) {
		const parsedUri = require_utils.URI_REGEX.exec(client.getChannel().getTarget());
		if (parsedUri === null) return;
		const attributes = {};
		const hostname = parsedUri.groups?.name;
		if (hostname !== void 0) attributes[_opentelemetry_semantic_conventions.ATTR_SERVER_ADDRESS] = hostname;
		const port = require_utils.parsePort(parsedUri.groups?.port);
		if (port !== void 0) attributes[_opentelemetry_semantic_conventions.ATTR_SERVER_PORT] = port;
		if (Object.keys(attributes).length > 0) span.setAttributes(attributes);
	}
	/**
	* Utility function to patch *all* functions loaded through a proto file.
	* Recursively searches for Client classes and patches all methods, reversing the
	* parsing done by grpc.loadPackageDefinition
	* https://github.com/grpc/grpc-node/blob/1d14203c382509c3f36132bd0244c99792cb6601/packages/grpc-js/src/make-client.ts#L200-L217
	*/
	_patchLoadedPackage(grpcClient, result) {
		Object.values(result).forEach((service) => {
			if (typeof service === "function") this._massWrap(service.prototype, require_clientUtils.getMethodsToWrap.call(this, service, service.service), this._getPatchedClientMethods.call(this, grpcClient));
			else if (typeof service.format !== "string") this._patchLoadedPackage.call(this, grpcClient, service);
		});
	}
	_createMetadataCapture() {
		const config = this.getConfig();
		return {
			client: {
				captureRequestMetadata: require_utils.metadataCapture("request", config.metadataToSpanAttributes?.client?.requestMetadata ?? []),
				captureResponseMetadata: require_utils.metadataCapture("response", config.metadataToSpanAttributes?.client?.responseMetadata ?? [])
			},
			server: {
				captureRequestMetadata: require_utils.metadataCapture("request", config.metadataToSpanAttributes?.server?.requestMetadata ?? []),
				captureResponseMetadata: require_utils.metadataCapture("response", config.metadataToSpanAttributes?.server?.responseMetadata ?? [])
			}
		};
	}
};
exports.GrpcInstrumentation = GrpcInstrumentation;

//# sourceMappingURL=instrumentation.cjs.map