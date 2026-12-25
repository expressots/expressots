import "./enums/AttributeNames.mjs";
import { PACKAGE_NAME, PACKAGE_VERSION } from "./version.mjs";
import { addNewStackLayer, generateRoute, replaceCurrentStackRoute } from "./utils.mjs";
import { context } from "@opentelemetry/api";
import { RPCType, getRPCMetadata } from "@opentelemetry/core";
import { InstrumentationBase, InstrumentationNodeModuleDefinition, isWrapped } from "@opentelemetry/instrumentation";
import { ATTR_HTTP_ROUTE } from "@opentelemetry/semantic-conventions";
// src/instrumentation.ts
/** @knipignore */
const ANONYMOUS_NAME = "anonymous";
/** Connect instrumentation for OpenTelemetry */
var ConnectInstrumentation = class extends InstrumentationBase {
	constructor(config = {}) {
		super(PACKAGE_NAME, PACKAGE_VERSION, config);
	}
	init() {
		return [new InstrumentationNodeModuleDefinition("connect", [">=3.0.0 <4"], (moduleExports) => {
			return this._patchConstructor(moduleExports);
		})];
	}
	_patchApp(patchedApp) {
		if (!isWrapped(patchedApp.use)) this._wrap(patchedApp, "use", this._patchUse.bind(this));
		if (!isWrapped(patchedApp.handle)) this._wrap(patchedApp, "handle", this._patchHandle.bind(this));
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
			[ATTR_HTTP_ROUTE]: routeName.length > 0 ? routeName : "/",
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
			replaceCurrentStackRoute(req, routeName);
			const rpcMetadata = getRPCMetadata(context.active());
			if (routeName && rpcMetadata?.type === RPCType.HTTP) rpcMetadata.route = generateRoute(req);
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
			const completeStack = addNewStackLayer(req);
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
export { ANONYMOUS_NAME, ConnectInstrumentation };

//# sourceMappingURL=instrumentation.mjs.map