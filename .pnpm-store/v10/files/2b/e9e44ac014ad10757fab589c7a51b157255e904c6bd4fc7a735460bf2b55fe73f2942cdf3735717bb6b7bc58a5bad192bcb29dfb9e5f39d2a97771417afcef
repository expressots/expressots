import { diag } from "@opentelemetry/api";
import { ExportResultCode } from "@opentelemetry/core";
import * as http from "http";
import * as https from "https";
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
			diag.debug("Zipkin send with empty spans");
			return done({ code: ExportResultCode.SUCCESS });
		}
		const { request } = url.protocol === "http:" ? http : https;
		const req = request(url, reqOpts, (res) => {
			let rawData = "";
			res.on("data", (chunk) => {
				rawData += chunk;
			});
			res.on("end", () => {
				const statusCode = res.statusCode || 0;
				diag.debug(`Zipkin response status code: ${statusCode}, body: ${rawData}`);
				if (statusCode < 400) return done({ code: ExportResultCode.SUCCESS });
				else return done({
					code: ExportResultCode.FAILED,
					error: /* @__PURE__ */ new Error(`Got unexpected status code from zipkin: ${statusCode}`)
				});
			});
		});
		req.on("error", (error) => {
			return done({
				code: ExportResultCode.FAILED,
				error
			});
		});
		const payload = JSON.stringify(zipkinSpans);
		diag.debug(`Zipkin request payload: ${payload}`);
		req.write(payload, "utf8");
		req.end();
	};
}
export { prepareSend };

//# sourceMappingURL=util.mjs.map