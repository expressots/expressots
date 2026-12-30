/**
 * API pricing source - a placeholder: ExpressoTS has no pricing API, so no
 * address is asked, and the next source is read.
 */

import type { PricingData, PricingSource } from "../types";

export class APIPricingSource implements PricingSource {
	name = "api";

	async fetch(): Promise<PricingData | null> {
		return null;
	}
}

export function createAPIPricingSource(): PricingSource {
	return new APIPricingSource();
}
