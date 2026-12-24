"use strict";
const require_semconv = require("./semconv.cjs");
const require_semconv_obsolete = require("./semconv-obsolete.cjs");
const require_AttributeNames = require("./AttributeNames.cjs");
const require_version = require("./version.cjs");
const require_utils = require("./utils.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
// src/socket.io.ts
/** @knipignore */
const reservedEvents = [
	"connect",
	"connect_error",
	"disconnect",
	"disconnecting",
	"newListener",
	"removeListener"
];
var SocketIoInstrumentation = class extends _opentelemetry_instrumentation.InstrumentationBase {
	constructor(config = {}) {
		super(require_version.PACKAGE_NAME, require_version.PACKAGE_VERSION, require_utils.normalizeConfig(config));
	}
	init() {
		const socketInstrumentation = new _opentelemetry_instrumentation.InstrumentationNodeModuleFile("socket.io/dist/socket.js", [">=3 <5"], (moduleExports, moduleVersion) => {
			if (moduleExports === void 0 || moduleExports === null) return moduleExports;
			if (moduleVersion === void 0) return moduleExports;
			if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports?.Socket?.prototype?.on)) this._unwrap(moduleExports.Socket.prototype, "on");
			this._wrap(moduleExports.Socket.prototype, "on", this._patchOn(moduleVersion));
			if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports?.Socket?.prototype?.emit)) this._unwrap(moduleExports.Socket.prototype, "emit");
			this._wrap(moduleExports.Socket.prototype, "emit", this._patchEmit(moduleVersion));
			return moduleExports;
		}, (moduleExports) => {
			if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports?.Socket?.prototype?.on)) this._unwrap(moduleExports.Socket.prototype, "on");
			if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports?.Socket?.prototype?.emit)) this._unwrap(moduleExports.Socket.prototype, "emit");
			return moduleExports;
		});
		const broadcastOperatorInstrumentation = new _opentelemetry_instrumentation.InstrumentationNodeModuleFile("socket.io/dist/broadcast-operator.js", [">=4 <5"], (moduleExports, moduleVersion) => {
			if (moduleExports === void 0 || moduleExports === null) return moduleExports;
			if (moduleVersion === void 0) return moduleExports;
			if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports?.BroadcastOperator?.prototype?.emit)) this._unwrap(moduleExports.BroadcastOperator.prototype, "emit");
			this._wrap(moduleExports.BroadcastOperator.prototype, "emit", this._patchEmit(moduleVersion));
			return moduleExports;
		}, (moduleExports) => {
			if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports?.BroadcastOperator?.prototype?.emit)) this._unwrap(moduleExports.BroadcastOperator.prototype, "emit");
			return moduleExports;
		});
		const namespaceInstrumentation = new _opentelemetry_instrumentation.InstrumentationNodeModuleFile("socket.io/dist/namespace.js", ["<4"], (moduleExports, moduleVersion) => {
			if (moduleExports === void 0 || moduleExports === null) return moduleExports;
			if (moduleVersion === void 0) return moduleExports;
			if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports?.Namespace?.prototype?.emit)) this._unwrap(moduleExports.Namespace.prototype, "emit");
			this._wrap(moduleExports.Namespace.prototype, "emit", this._patchEmit(moduleVersion));
			return moduleExports;
		}, (moduleExports) => {
			if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports?.Namespace?.prototype?.emit)) this._unwrap(moduleExports.Namespace.prototype, "emit");
		});
		const socketInstrumentationLegacy = new _opentelemetry_instrumentation.InstrumentationNodeModuleFile("socket.io/lib/socket.js", ["2"], (moduleExports, moduleVersion) => {
			if (moduleExports === void 0 || moduleExports === null) return moduleExports;
			if (moduleVersion === void 0) return moduleExports;
			if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports.prototype?.on)) this._unwrap(moduleExports.prototype, "on");
			this._wrap(moduleExports.prototype, "on", this._patchOn(moduleVersion));
			if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports.prototype?.emit)) this._unwrap(moduleExports.prototype, "emit");
			this._wrap(moduleExports.prototype, "emit", this._patchEmit(moduleVersion));
			return moduleExports;
		}, (moduleExports) => {
			if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports.prototype?.on)) this._unwrap(moduleExports.prototype, "on");
			if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports.prototype?.emit)) this._unwrap(moduleExports.prototype, "emit");
			return moduleExports;
		});
		const namespaceInstrumentationLegacy = new _opentelemetry_instrumentation.InstrumentationNodeModuleFile("socket.io/lib/namespace.js", ["2"], (moduleExports, moduleVersion) => {
			if (moduleExports === void 0 || moduleExports === null) return moduleExports;
			if (moduleVersion === void 0) return moduleExports;
			if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports?.prototype?.emit)) this._unwrap(moduleExports.prototype, "emit");
			this._wrap(moduleExports.prototype, "emit", this._patchEmit(moduleVersion));
			return moduleExports;
		}, (moduleExports) => {
			if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports?.prototype?.emit)) this._unwrap(moduleExports.prototype, "emit");
		});
		return [new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition("socket.io", [">=3 <5"], (moduleExports, moduleVersion) => {
			if (moduleExports === void 0 || moduleExports === null) return moduleExports;
			if (moduleVersion === void 0) return moduleExports;
			if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports?.Server?.prototype?.on)) this._unwrap(moduleExports.Server.prototype, "on");
			this._wrap(moduleExports.Server.prototype, "on", this._patchOn(moduleVersion));
			return moduleExports;
		}, (moduleExports) => {
			if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports?.Server?.prototype?.on)) this._unwrap(moduleExports.Server.prototype, "on");
			return moduleExports;
		}, [
			broadcastOperatorInstrumentation,
			namespaceInstrumentation,
			socketInstrumentation
		]), new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition("socket.io", ["2"], (moduleExports, moduleVersion) => {
			if (moduleExports === void 0 || moduleExports === null) return moduleExports;
			if (moduleVersion === void 0) return moduleExports;
			if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports?.prototype?.on)) this._unwrap(moduleExports.prototype, "on");
			this._wrap(moduleExports.prototype, "on", this._patchOn(moduleVersion));
			return moduleExports;
		}, (moduleExports, moduleVersion) => {
			if ((0, _opentelemetry_instrumentation.isWrapped)(moduleExports?.prototype?.on)) this._unwrap(moduleExports.prototype, "on");
			return moduleExports;
		}, [namespaceInstrumentationLegacy, socketInstrumentationLegacy])];
	}
	setConfig(config = {}) {
		return super.setConfig(require_utils.normalizeConfig(config));
	}
	_patchOn(moduleVersion) {
		const self = this;
		return (original) => {
			return function(ev, originalListener) {
				if (!self.getConfig().traceReserved && reservedEvents.includes(ev)) return original.apply(this, arguments);
				if (self.getConfig().onIgnoreEventList?.includes(ev)) return original.apply(this, arguments);
				const wrappedListener = function(...args) {
					const eventName = ev;
					const namespace = this.name || this.adapter?.nsp?.name;
					const span = self.tracer.startSpan(`${require_semconv_obsolete.MESSAGING_OPERATION_VALUE_RECEIVE} ${namespace}`, {
						kind: _opentelemetry_api.SpanKind.CONSUMER,
						attributes: {
							[require_semconv.ATTR_MESSAGING_SYSTEM]: "socket.io",
							[require_semconv_obsolete.ATTR_MESSAGING_DESTINATION]: namespace,
							[require_semconv.ATTR_MESSAGING_OPERATION]: require_semconv_obsolete.MESSAGING_OPERATION_VALUE_RECEIVE,
							[require_AttributeNames.SocketIoInstrumentationAttributes.SOCKET_IO_EVENT_NAME]: eventName
						}
					});
					const { onHook } = self.getConfig();
					if (onHook) (0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => onHook(span, {
						moduleVersion,
						payload: args
					}), (e) => {
						if (e) self._diag.error("onHook error", e);
					}, true);
					return _opentelemetry_api.context.with(_opentelemetry_api.trace.setSpan(_opentelemetry_api.context.active(), span), () => self.endSpan(() => originalListener.apply(this, arguments), span));
				};
				return original.apply(this, [ev, wrappedListener]);
			};
		};
	}
	endSpan(traced, span) {
		try {
			const result = traced();
			if (require_utils.isPromise(result)) return result.then((value) => {
				span.end();
				return value;
			}, (err) => {
				span.recordException(err);
				span.setStatus({
					code: _opentelemetry_api.SpanStatusCode.ERROR,
					message: err?.message
				});
				span.end();
				throw err;
			});
			else {
				span.end();
				return result;
			}
		} catch (error) {
			span.recordException(error);
			span.setStatus({
				code: _opentelemetry_api.SpanStatusCode.ERROR,
				message: error?.message
			});
			span.end();
			throw error;
		}
	}
	_patchEmit(moduleVersion) {
		const self = this;
		return (original) => {
			return function(ev, ...args) {
				if (!self.getConfig().traceReserved && reservedEvents.includes(ev)) return original.apply(this, arguments);
				if (self.getConfig().emitIgnoreEventList?.includes(ev)) return original.apply(this, arguments);
				const messagingSystem = "socket.io";
				const eventName = ev;
				const attributes = {
					[require_semconv.ATTR_MESSAGING_SYSTEM]: messagingSystem,
					[require_semconv_obsolete.ATTR_MESSAGING_DESTINATION_KIND]: require_semconv_obsolete.MESSAGING_DESTINATION_KIND_VALUE_TOPIC,
					[require_AttributeNames.SocketIoInstrumentationAttributes.SOCKET_IO_EVENT_NAME]: eventName
				};
				const rooms = require_utils.extractRoomsAttributeValue(this);
				if (rooms.length) attributes[require_AttributeNames.SocketIoInstrumentationAttributes.SOCKET_IO_ROOMS] = rooms;
				const namespace = this.name || this.adapter?.nsp?.name || this.sockets?.name;
				if (namespace) {
					attributes[require_AttributeNames.SocketIoInstrumentationAttributes.SOCKET_IO_NAMESPACE] = namespace;
					attributes[require_semconv_obsolete.ATTR_MESSAGING_DESTINATION] = namespace;
				}
				const span = self.tracer.startSpan(`send ${namespace}`, {
					kind: _opentelemetry_api.SpanKind.PRODUCER,
					attributes
				});
				const { emitHook } = self.getConfig();
				if (emitHook) (0, _opentelemetry_instrumentation.safeExecuteInTheMiddle)(() => emitHook(span, {
					moduleVersion,
					payload: args
				}), (e) => {
					if (e) self._diag.error("emitHook error", e);
				}, true);
				try {
					return _opentelemetry_api.context.with(_opentelemetry_api.trace.setSpan(_opentelemetry_api.context.active(), span), () => original.apply(this, arguments));
				} catch (error) {
					span.setStatus({
						code: _opentelemetry_api.SpanStatusCode.ERROR,
						message: error.message
					});
					throw error;
				} finally {
					span.end();
				}
			};
		};
	}
};
exports.SocketIoInstrumentation = SocketIoInstrumentation;

//# sourceMappingURL=socket.io.cjs.map