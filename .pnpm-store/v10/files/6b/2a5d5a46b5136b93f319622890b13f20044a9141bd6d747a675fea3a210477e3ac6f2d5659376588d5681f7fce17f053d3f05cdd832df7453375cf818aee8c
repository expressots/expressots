let _opentelemetry_core = require("@opentelemetry/core");
// src/internal/settleAll.ts
/**
* Calls every function and waits until all returned promises have settled, so
* that one failure, synchronous or asynchronous, does not cut the others short.
*
* Rejects with the first failure in call order. Any further failures are
* passed to the global error handler.
*/
async function settleAll(fns) {
	const results = await Promise.allSettled(fns.map(callSafely));
	let failure;
	for (const result of results) {
		if (result.status === "fulfilled") continue;
		if (failure === void 0) failure = result;
		else (0, _opentelemetry_core.globalErrorHandler)(result.reason);
	}
	if (failure !== void 0) throw failure.reason;
}
function callSafely(fn) {
	try {
		return fn();
	} catch (err) {
		return Promise.reject(err);
	}
}
exports.settleAll = settleAll;

//# sourceMappingURL=settleAll.cjs.map