let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_core = require("@opentelemetry/core");
// src/platform/browser/util.ts
/**
* Prepares send function that will send spans to the remote Zipkin service.
* @param urlStr - url to send spans
* @param headers - headers
* send
*/
function prepareSend(urlStr, headers) {
	let xhrHeaders;
	const useBeacon = typeof navigator.sendBeacon === "function" && !headers;
	if (headers) xhrHeaders = {
		Accept: "application/json",
		"Content-Type": "application/json",
		...headers
	};
	/**
	* Send spans to the remote Zipkin service.
	*/
	return function send(zipkinSpans, done) {
		if (zipkinSpans.length === 0) {
			_opentelemetry_api.diag.debug("Zipkin send with empty spans");
			return done({ code: _opentelemetry_core.ExportResultCode.SUCCESS });
		}
		const payload = JSON.stringify(zipkinSpans);
		if (useBeacon) sendWithBeacon(payload, done, urlStr);
		else sendWithXhr(payload, done, urlStr, xhrHeaders);
	};
}
/**
* Sends data using beacon
* @param data
* @param done
* @param urlStr
*/
function sendWithBeacon(data, done, urlStr) {
	if (navigator.sendBeacon(urlStr, data)) {
		_opentelemetry_api.diag.debug("sendBeacon - can send", data);
		done({ code: _opentelemetry_core.ExportResultCode.SUCCESS });
	} else done({
		code: _opentelemetry_core.ExportResultCode.FAILED,
		error: /* @__PURE__ */ new Error(`sendBeacon - cannot send ${data}`)
	});
}
/**
* Sends data using XMLHttpRequest
* @param data
* @param done
* @param urlStr
* @param xhrHeaders
*/
function sendWithXhr(data, done, urlStr, xhrHeaders = {}) {
	const xhr = new XMLHttpRequest();
	xhr.open("POST", urlStr);
	Object.entries(xhrHeaders).forEach(([k, v]) => {
		xhr.setRequestHeader(k, v);
	});
	xhr.onreadystatechange = () => {
		if (xhr.readyState === XMLHttpRequest.DONE) {
			const statusCode = xhr.status || 0;
			_opentelemetry_api.diag.debug(`Zipkin response status code: ${statusCode}, body: ${data}`);
			if (xhr.status >= 200 && xhr.status < 400) return done({ code: _opentelemetry_core.ExportResultCode.SUCCESS });
			else return done({
				code: _opentelemetry_core.ExportResultCode.FAILED,
				error: /* @__PURE__ */ new Error(`Got unexpected status code from zipkin: ${xhr.status}`)
			});
		}
	};
	xhr.onerror = (msg) => {
		(0, _opentelemetry_core.globalErrorHandler)(/* @__PURE__ */ new Error(`Zipkin request error: ${msg}`));
		return done({ code: _opentelemetry_core.ExportResultCode.FAILED });
	};
	_opentelemetry_api.diag.debug(`Zipkin request payload: ${data}`);
	xhr.send(data);
}
exports.prepareSend = prepareSend;

//# sourceMappingURL=util.cjs.map