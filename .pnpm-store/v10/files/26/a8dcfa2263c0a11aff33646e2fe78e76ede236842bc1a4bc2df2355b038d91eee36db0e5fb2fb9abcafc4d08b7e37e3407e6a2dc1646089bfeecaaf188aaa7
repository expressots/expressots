import { loggingErrorHandler } from "./logging-error-handler.mjs";
// src/common/global-error-handler.ts
/** The global error handler delegate */
let delegateHandler = loggingErrorHandler();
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
export { globalErrorHandler, setGlobalErrorHandler };

//# sourceMappingURL=global-error-handler.mjs.map