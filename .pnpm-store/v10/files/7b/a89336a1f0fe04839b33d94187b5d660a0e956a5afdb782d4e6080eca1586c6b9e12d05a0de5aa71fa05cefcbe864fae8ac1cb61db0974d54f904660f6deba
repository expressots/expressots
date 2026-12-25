// src/component-provider.ts
/**
* Merge multiple `ComponentProviderRegistry`'s into one.
*
* Generally a collision (two registries providing for the same component type
* and name) is an *error*. The same is true for collisions with the built-in registry.
*
* @throws {Error} if multiple registries provided in `regs` attempt to provide
*   for the same component type and name.
*/
function mergeComponentProviderRegistries(builtinReg, regs) {
	const mergedReg = {};
	const componentTypes = [
		"ExperimentalResourceDetector",
		"TextMapPropagator",
		"SpanExporter",
		"SpanProcessor",
		"Sampler",
		"IdGenerator",
		"PushMetricExporter",
		"MetricProducer",
		"LogRecordExporter",
		"LogRecordProcessor"
	];
	for (const reg of [builtinReg, ...regs ?? []]) for (const componentType of componentTypes) {
		const providerFromName = reg[componentType];
		if (providerFromName !== void 0) for (const name of Object.keys(providerFromName)) if (mergedReg[componentType]?.[name]) throw new Error(`a ComponentProvider of type "${componentType}" and name="${name}" is already registered: ${mergedReg[componentType]?.[name]}`);
		else {
			mergedReg[componentType] ??= {};
			mergedReg[componentType][name] = providerFromName[name];
		}
	}
	return mergedReg;
}
exports.mergeComponentProviderRegistries = mergeComponentProviderRegistries;

//# sourceMappingURL=component-provider.cjs.map