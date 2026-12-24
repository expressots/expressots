"use strict";
require("./enums/AttributeNames.cjs");
const require_version = require("./version.cjs");
const require_utils = require("./utils.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_core = require("@opentelemetry/core");
let _opentelemetry_instrumentation = require("@opentelemetry/instrumentation");
let _opentelemetry_semantic_conventions = require("@opentelemetry/semantic-conventions");
// src/instrumentation.ts
/** @knipignore */
const ANONYMOUS_NAME = "anonymous";
/** Connect instrumentation for OpenTelemetry */
var ConnectInstrumentation = class extends _opentelemetry_instrumentation.InstrumentationBase {
	constructor(config = {}) {
		super(require_version.PACKAGE_NAME, require_version.PACKAGE_VERSION, config);
	}
	init() {
		return [new _opentelemetry_instrumentation.InstrumentationNodeModuleDefinition("connect", [">=3.0.0 <4"], (moduleExports) => {
			return this._patchConstructor(moduleExports);
		})];
	}
	_patchApp(patchedApp) {
		if (!(0, _opentelemetry_instrumentation.isWrapped)(patchedApp.use)) this._wrap(patchedApp, "use", this._patchUse.bind(this));
		if (!(0, _opentelemetry_instrumentation.isWrapped)(patchedApp.handle)) this._wrap(patchedApp, "handle", this._patchHandle.bind(this));
	}
	_patchConstructor(original) {
		const instrumentation = this;
		return function(...args) {
			const app = original.apply(this, args);
			instrumentation._patchApp(app);
			return app;
		};
	}
	_patchNext(next, finishSpan) {
		return function nextFunction(err) {
			const result = next.apply(this, [err]);
			finishSpan();
			return result;
		};
	}
	_startSpan(routeName, middleWare) {
		let connectType;
		let connectName;
		let connectTypeName;
		if (routeName) {
			connectType = "request_handler";
			connectTypeName = "request handler";
			connectName = routeName;
		} else {
			connectType = "middleware";
			connectTypeName = "middleware";
			connectName = middleWare.name || "anonymous";
		}
		const spanName = `${connectTypeName} - ${connectName}`;
		const options = { attributes: {
			[_opentelemetry_semantic_conventions.ATTR_HTTP_ROUTE]: routeName.length > 0 ? routeName : "/",
			["connect.type"]: connectType,
			["connect.name"]: connectName
		} };
		return this.tracer.startSpan(spanName, options);
	}
	_patchMiddleware(routeName, middleWare) {
		const instrumentation = this;
		const isErrorMiddleware = middleWare.length === 4;
		function patchedMiddleware() {
			if (!instrumentation.isEnabled()) return middleWare.apply(this, arguments);
			const [reqArgIdx, resArgIdx, nextArgIdx] = isErrorMiddleware ? [
				1,
				2,
				3
			] : [
				0,
				1,
				2
			];
			const req = arguments[reqArgIdx];
			const res = arguments[resArgIdx];
			const next = arguments[nextArgIdx];
			require_utils.replaceCurrentStackRoute(req, routeName);
			const rpcMetadata = (0, _opentelemetry_core.getRPCMetadata)(_opentelemetry_api.context.active());
			if (routeName && rpcMetadata?.type === _opentelemetry_core.RPCType.HTTP) rpcMetadata.route = require_utils.generateRoute(req);
			let spanName = "";
			if (routeName) spanName = `request handler - ${routeName}`;
			else spanName = `middleware - ${middleWare.name || "anonymous"}`;
			const span = instrumentation._startSpan(routeName, middleWare);
			instrumentation._diag.debug("start span", spanName);
			let spanFinished = false;
			let listenerAttached = false;
			function finishSpan() {
				if (!spanFinished) {
					spanFinished = true;
					instrumentation._diag.debug(`finishing span ${span.name}`);
					span.end();
				} else instrumentation._diag.debug(`span ${span.name} - already finished`);
				if (listenerAttached) res.removeListener("close", finishSpan);
			}
			arguments[nextArgIdx] = instrumentation._patchNext(next, finishSpan);
			try {
				return middleWare.apply(this, arguments);
			} finally {
				if (!spanFinished && !listenerAttached) {
					listenerAttached = true;
					res.once("close", finishSpan);
				}
			}
		}
		Object.defineProperty(patchedMiddleware, "length", {
			value: middleWare.length,
			writable: false,
			configurable: true
		});
		return patchedMiddleware;
	}
	_patchUse(original) {
		const instrumentation = this;
		return function(...args) {
			const middleWare = args[args.length - 1];
			const routeName = args[args.length - 2] || "";
			args[args.length - 1] = instrumentation._patchMiddleware(routeName, middleWare);
			return original.apply(this, args);
		};
	}
	_patchHandle(original) {
		const instrumentation = this;
		return function() {
			const [reqIdx, outIdx] = [0, 2];
			const req = arguments[reqIdx];
			const out = arguments[outIdx];
			const completeStack = require_utils.addNewStackLayer(req);
			if (typeof out === "function") arguments[outIdx] = instrumentation._patchOut(out, completeStack);
			return original.apply(this, arguments);
		};
	}
	_patchOut(out, completeStack) {
		return function nextFunction(...args) {
			completeStack();
			return Reflect.apply(out, this, args);
		};
	}
};
exports.ANONYMOUS_NAME = ANONYMOUS_NAME;
exports.ConnectInstrumentation = ConnectInstrumentation;

//# sourceMappingURL=instrumentation.cjs.map