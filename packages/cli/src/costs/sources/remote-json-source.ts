/**
 * Remote JSON pricing source - fetches from GitHub-hosted pricing file
 */

import https from "https";
import type { PricingData, PricingSource } from "../types";

const DEFAULT_URL =
	"https://raw.githubusercontent.com/expressots/pricing/main/pricing.json";
const FETCH_TIMEOUT = 10000;

export class RemoteJSONPricingSource implements PricingSource {
	name = "remote";
	failure?: string;
	private url: string;

	constructor(url?: string) {
		this.url = url || DEFAULT_URL;
	}

	async fetch(): Promise<PricingData | null> {
		this.failure = undefined;
		return new Promise((resolve) => {
			const fail = (what: string): void => {
				// Only the first reason counts: ending the request adds its own.
				this.failure ??= `${this.url} ${what}`;
				resolve(null);
			};
			const unreachable = (error: NodeJS.ErrnoException): void =>
				fail(`could not be reached: ${error.message || error.code}`);

			const request = https.get(
				this.url,
				{ timeout: FETCH_TIMEOUT },
				(response) => {
					if (response.statusCode !== 200) {
						fail(`answered ${response.statusCode}`);
						request.destroy();
						return;
					}

					let data = "";
					response.on("data", (chunk) => {
						data += chunk;
					});
					response.on("error", unreachable);
					response.on("end", () => {
						try {
							resolve(JSON.parse(data) as PricingData);
						} catch {
							fail("answered with something that is not JSON");
						}
					});
				},
			);

			request.on("error", unreachable);

			request.on("timeout", () => {
				fail(`did not answer within ${FETCH_TIMEOUT / 1000} s`);
				request.destroy();
			});
		});
	}
}

export function createRemoteJSONPricingSource(url?: string): PricingSource {
	return new RemoteJSONPricingSource(url);
}
