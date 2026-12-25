const require_runtime = require("../../_virtual/_rolldown/runtime.cjs");
let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_core = require("@opentelemetry/core");
let http = require("http");
let https = require("https");
http = require_runtime.__toESM(http);
https = require_runtime.__toESM(https);
// src/platform/node/util.ts
/**
* Prepares send function that will send spans to the remote Zipkin service.
* @param urlStr - url to send spans
* @param headers - headers
* send
*/
function prepareSend(urlStr, headers) {
	const url = new URL(urlStr);
	const reqOpts = Object.assign({
		method: "POST",
		headers: {
			"Content-Type": "application/json",
			...headers
		}
	});
	/**
	* Send spans to the remote Zipkin service.
	*/
	return function send(zipkinSpans, done) {
		if (zipkinSpans.length === 0) {
			_opentelemetry_api.diag.debug("Zipkin send with empty spans");
			return done({ code: _opentelemetry_core.ExportResultCode.SUCCESS });
		}
		const { request } = url.protocol === "http:" ? http : https;
		const req = request(url, reqOpts, (res) => {
			let rawData = "";
			res.on("data", (chunk) => {
				rawData += chunk;
			});
			res.on("end", () => {
				const statusCode = res.statusCode || 0;
				_opentelemetry_api.diag.debug(`Zipkin response status code: ${statusCode}, body: ${rawData}`);
				if (statusCode < 400) return done({ code: _opentelemetry_core.ExportResultCode.SUCCESS });
				else return done({
					code: _opentelemetry_core.ExportResultCode.FAILED,
					error: /* @__PURE__ */ new Error(`Got unexpected status code from zipkin: ${statusCode}`)
				});
			});
		});
		req.on("error", (error) => {
			return done({
				code: _opentelemetry_core.ExportResultCode.FAILED,
				error
			});
		});
		const payload = JSON.stringify(zipkinSpans);
		_opentelemetry_api.diag.debug(`Zipkin request payload: ${payload}`);
		req.write(payload, "utf8");
		req.end();
	};
}
exports.prepareSend = prepareSend;

//# sourceMappingURL=util.cjs.map