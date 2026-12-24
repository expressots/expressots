// src/propagator.ts
const bufferTextMapGetter = {
	get(carrier, key) {
		if (!carrier) return;
		const keys = Object.keys(carrier);
		for (const carrierKey of keys) if (carrierKey === key || carrierKey.toLowerCase() === key) return carrier[carrierKey]?.toString();
	},
	keys(carrier) {
		return carrier ? Object.keys(carrier) : [];
	}
};
export { bufferTextMapGetter };

//# sourceMappingURL=propagator.mjs.map