// src/common/global-error-handler.ts
/** The global error handler delegate */
let delegateHandler = require("./logging-error-handler.cjs").loggingErrorHandler();
/**
* Set the global error handler
* @param {ErrorHandler} handler
*/
function setGlobalErrorHandler(handler) {
	delegateHandler = handler;
}
/**
* Return the global error handler
* @param {Exception} ex
*/
function globalErrorHandler(ex) {
	try {
		delegateHandler(ex);
	} catch {}
}
exports.globalErrorHandler = globalErrorHandler;
exports.setGlobalErrorHandler = setGlobalErrorHandler;

//# sourceMappingURL=global-error-handler.cjs.map