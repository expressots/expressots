import { context } from "@opentelemetry/api";
import { suppressTracing } from "../trace/suppress-tracing.mjs";
// src/internal/exporter.ts
/**
* @internal
* Shared functionality used by Exporters while exporting data, including suppression of Traces.
*/
function _export(exporter, arg) {
	return new Promise((resolve) => {
		context.with(suppressTracing(context.active()), () => {
			exporter.export(arg, resolve);
		});
	});
}
export { _export };

//# sourceMappingURL=exporter.mjs.map