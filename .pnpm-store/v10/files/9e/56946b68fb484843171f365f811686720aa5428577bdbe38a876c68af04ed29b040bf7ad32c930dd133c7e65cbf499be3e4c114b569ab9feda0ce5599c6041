let _opentelemetry_api = require("@opentelemetry/api");
let _opentelemetry_core = require("@opentelemetry/core");
const require_is_export_retryable = require("../../../is-export-retryable.cjs");
// src/platform/browser/transport/fetch-transport.ts
/**
* Maximum total body size for concurrent keepalive requests.
* Browsers enforce a 64KiB cumulative limit across all pending keepalive requests.
* We use 60KB to leave headroom for headers.
* @see https://github.com/whatwg/fetch/issues/679
* @see https://blog.huli.tw/2025/01/06/en/navigator-sendbeacon-64kib-and-source-code/
*/
const MAX_KEEPALIVE_BODY_SIZE = 61440;
/**
* Maximum concurrent keepalive requests.
* Chrome enforces 9 concurrent keepalive fetch requests per renderer process.
* @see https://github.com/whatwg/fetch/issues/679
* Quote: "If the renderer process is processing more than 9 requests with keepalive set, we reject a new request"
*/
const MAX_KEEPALIVE_REQUESTS = 9;
/**
* Track cumulative body size charged against the keepalive budget.
* This is necessary because the 64KiB limit is cumulative, not per-request.
* Charged from request start until the response body drains, which is later
* than the request completing: that is when the browser gives the quota back.
*/
let pendingBodySize = 0;
/**
* Track number of requests holding keepalive budget, on the same terms as
* {@link pendingBodySize}.
*/
let pendingKeepaliveCount = 0;
var FetchTransport = class {
	_parameters;
	constructor(parameters) {
		this._parameters = parameters;
	}
	async send(data, timeoutMillis) {
		const abortController = new AbortController();
		const timeout = setTimeout(() => abortController.abort(), timeoutMillis);
		let fetchApi = globalThis.fetch;
		if (typeof fetchApi.__original === "function") fetchApi = fetchApi.__original;
		const requestSize = data.byteLength;
		const wouldExceedSize = pendingBodySize + requestSize > MAX_KEEPALIVE_BODY_SIZE;
		const useKeepalive = !wouldExceedSize && !(pendingKeepaliveCount >= MAX_KEEPALIVE_REQUESTS);
		if (useKeepalive) {
			pendingBodySize += requestSize;
			pendingKeepaliveCount++;
		} else {
			const reason = wouldExceedSize ? "size limit" : "count limit";
			_opentelemetry_api.diag.debug(`keepalive disabled: ${(requestSize / 1024).toFixed(1)}KB payload, ${pendingKeepaliveCount} pending (${reason})`);
		}
		const suppressedContext = (0, _opentelemetry_core.suppressTracing)(_opentelemetry_api.context.active());
		let released = false;
		const release = () => {
			if (released) return;
			released = true;
			if (useKeepalive) {
				pendingBodySize -= requestSize;
				pendingKeepaliveCount--;
			}
			clearTimeout(timeout);
		};
		let drainOwnsCleanup = false;
		try {
			const url = new URL(this._parameters.url);
			const headers = await this._parameters.headers();
			const response = await _opentelemetry_api.context.with(suppressedContext, () => fetchApi(url.href, {
				method: "POST",
				headers,
				body: data,
				signal: abortController.signal,
				keepalive: useKeepalive,
				mode: globalThis.location ? globalThis.origin === url.origin ? "same-origin" : "cors" : "no-cors"
			}));
			drainResponseBody(response).then(release, release);
			drainOwnsCleanup = true;
			if (response.status >= 200 && response.status <= 299) {
				_opentelemetry_api.diag.debug(`export response success (status: ${response.status})`);
				return { status: "success" };
			} else if (require_is_export_retryable.isExportHTTPErrorRetryable(response.status)) {
				_opentelemetry_api.diag.warn(`export response retryable (status: ${response.status})`);
				const retryAfter = response.headers.get("Retry-After");
				return {
					status: "retryable",
					retryInMillis: require_is_export_retryable.parseRetryAfterToMills(retryAfter)
				};
			}
			_opentelemetry_api.diag.error(`export response failure (status: ${response.status})`);
			return {
				status: "failure",
				error: /* @__PURE__ */ new Error(`Fetch request failed with non-retryable status ${response.status}`)
			};
		} catch (error) {
			if (isFetchNetworkErrorRetryable(error)) {
				_opentelemetry_api.diag.warn(`export request retryable (network error: ${error})`);
				return {
					status: "retryable",
					error: new Error("Fetch request encountered a network error", { cause: error })
				};
			}
			_opentelemetry_api.diag.error(`export request failure (error: ${error})`);
			return {
				status: "failure",
				error: new Error("Fetch request errored", { cause: error })
			};
		} finally {
			if (!drainOwnsCleanup) release();
		}
	}
	shutdown() {}
};
/**
* Creates an exporter transport that uses `fetch` to send the data
* @param parameters applied to each request made by transport
*/
function createFetchTransport(parameters) {
	return new FetchTransport(parameters);
}
function isFetchNetworkErrorRetryable(error) {
	return error instanceof TypeError && !error.cause;
}
/**
* Reads the response body to its end and discards it.
*
* Chromium gives the request's share of the keepalive quota back only once the
* response body has been read to the end, and it skips the buffering consumer
* that would otherwise drain the body on its own when the response carries a
* `Cache-Control: no-store` header, which collectors commonly send. Leaving the
* body unread then leaks the quota until the document goes away and every
* following keepalive export stays pending forever. Cancelling the body is the
* client-abort path and releases the quota far more slowly than reading it to
* the end, so the body is read rather than cancelled.
*
* Never rejects. Its settlement, not its outcome, is what releases the
* request's keepalive budget, so a caller that ignores it leaks that budget
* for the life of the document.
*
* @see https://fetch.spec.whatwg.org/#fetch-processresponseendofbody
* @see https://issues.chromium.org/issues/546438373
*/
async function drainResponseBody(response) {
	try {
		const body = response.body;
		if (body == null) return;
		const reader = body.getReader();
		try {
			let chunk = await reader.read();
			while (!chunk.done) chunk = await reader.read();
		} finally {
			reader.releaseLock();
		}
	} catch (error) {
		_opentelemetry_api.diag.debug(`error reading export response body: ${error}`);
	}
}
exports.createFetchTransport = createFetchTransport;

//# sourceMappingURL=fetch-transport.cjs.map